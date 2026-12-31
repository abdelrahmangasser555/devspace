import { createHash, randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { promises as fs } from "node:fs";
import path from "node:path";
import { hashToken } from "@devspace/db";
import {
  StudioError,
  STUDIO_LIMITS,
  applySlideOps,
  applyVideoOps,
  compareScenarios,
  emptyTimeline,
  importMarkdown,
  inspectOfficeZip,
  invoiceTotals,
  parseAssumptions,
  parseCsv,
  parseDeck,
  parseTimeline,
  parseXlsx,
  resolveInside,
  runFfprobe,
  runProjection,
  sampleDeck,
  sanitiseTitle,
  slugify,
  summariseProbe,
  virtualStudioPath,
  type VideoEditOp,
} from "@devspace/studio-kit";
import type { AppContext } from "../context.js";
import { gatewaySecret, readGatewaySecret, secretsEqual } from "../connections-crypto.js";
import { requireUser } from "../session.js";
import { dispatchStudioJobs, scheduleStudioDrain, cancelRunningJob } from "../studio/jobs.js";
import { parseByteRange, studioFileKind } from "../studio/mime.js";
import { admitStudio } from "../studio/rate-limit.js";
import {
  cancelJob,
  getArtifact,
  getJob,
  getTicket,
  insertArtifact,
  insertAudit,
  insertJob,
  insertTicket,
  listArtifacts,
  listJobs,
  moneyActuals,
  nextInvoiceNumber,
  publicArtifact,
  publicJob,
  reapJobs,
  updateArtifact,
} from "../studio/store.js";
import { artifactDir, rotateHistory, seedSyntheticClips, writeJsonFile } from "../studio/workspace.js";
import { userWorkspaceRoot } from "../skills/workspace.js";

const USER_OPTS = { requireDevbox: true, allowBearer: true } as const;

function studioError(reply: { code: (n: number) => { send: (b: unknown) => unknown } }, err: unknown) {
  if (err instanceof StudioError) {
    return reply.code(err.status).send({ error: err.message, code: err.code });
  }
  if (err && typeof err === "object" && "status" in err && "code" in err) {
    const typed = err as { status: number; code: string; message: string };
    return reply.code(typed.status).send({ error: typed.message, code: typed.code });
  }
  throw err;
}

function rate(reply: { code: (n: number) => { send: (b: unknown) => unknown } }) {
  return reply.code(429).send({ error: "Studio rate limit exceeded.", code: "rate_limited" });
}

function queryOf(request: { query?: unknown }) {
  const raw = (request.query ?? {}) as Record<string, string | undefined>;
  const limit = raw.limit ? Number(raw.limit) : undefined;
  return {
    q: raw.q,
    project: raw.project,
    kind: raw.kind,
    state: raw.state,
    from: raw.from,
    to: raw.to,
    cursor: raw.cursor,
    limit: Number.isFinite(limit) ? limit : undefined,
    path: raw.path,
    sheet: raw.sheet,
  };
}

async function uniqueSlug(pool: AppContext["pool"], userId: string, kind: string, title: string): Promise<string> {
  const base = slugify(title);
  for (let i = 0; i < 30; i++) {
    const slug = i === 0 ? base : `${base.slice(0, 50)}-${i + 1}`;
    const exists = await pool.query(`SELECT 1 FROM studio_artifacts WHERE user_id = $1 AND kind = $2 AND slug = $3`, [
      userId,
      kind,
      slug,
    ]);
    if (!exists.rows[0]) return slug;
  }
  throw new StudioError("invalid_slug", "Could not allocate a unique slug.");
}

function videoPublic(row: Awaited<ReturnType<typeof getArtifact>> & object, timeline: unknown) {
  return { project: { ...publicArtifact(row!), timeline }, timeline };
}

function deckPublic(row: NonNullable<Awaited<ReturnType<typeof getArtifact>>>, deck: unknown) {
  const parsed = deck as { slides?: unknown[] };
  return { deck: { ...publicArtifact(row), deck, slides: parsed.slides } };
}

function modelPublic(row: NonNullable<Awaited<ReturnType<typeof getArtifact>>>, model: unknown, results: unknown) {
  return { model: { ...publicArtifact(row), model, results }, results };
}

export function registerStudioRoutes({ app, pool, auth }: AppContext) {
  app.get("/v1/studio/jobs", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const q = queryOf(request);
    const listed = await listJobs(pool, user.id, q.cursor, q.limit, q.state, typeof q.kind === "string" ? q.kind : undefined);
    return { jobs: listed.jobs.map(publicJob), nextCursor: listed.nextCursor, total: listed.total };
  });

  app.get("/v1/studio/jobs/:jobId", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const { jobId } = request.params as { jobId: string };
    const job = await getJob(pool, user.id, jobId);
    if (!job) return reply.code(404).send({ error: "Job not found." });
    return { job: publicJob(job) };
  });

  app.post("/v1/studio/jobs/:jobId/cancel", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "edit") !== "ok") return rate(reply);
    const { jobId } = request.params as { jobId: string };
    const job = await cancelJob(pool, user.id, jobId);
    if (!job) return reply.code(404).send({ error: "Job not found." });
    await cancelRunningJob(jobId);
    await insertAudit(pool, user.id, user.id, "job.cancel", job.artifact_id, { jobId });
    return { job: publicJob(job) };
  });

  app.post("/v1/studio/stream-ticket", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const body = (request.body ?? {}) as { path?: string };
    try {
      const root = userWorkspaceRoot(user.id);
      const abs = await resolveInside(root, String(body.path ?? ""), { mustExist: true });
      const stat = await fs.stat(abs);
      if (!stat.isFile()) return reply.code(400).send({ error: "Not a file.", code: "not_a_file" });
      const ticket = randomBytes(24).toString("base64url");
      const expiresAt = new Date(Date.now() + STUDIO_LIMITS.streamTicketTtlMs);
      await insertTicket(pool, user.id, hashToken(ticket), String(body.path), expiresAt);
      const { mime } = studioFileKind(abs);
      return {
        ticket,
        url: `/v1/studio/stream/${ticket}`,
        expiresAt: expiresAt.toISOString(),
        mime,
        size: stat.size,
      };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.route({
    method: ["GET", "HEAD"],
    url: "/v1/studio/stream/:ticket",
    handler: async (request, reply) => {
      const { ticket } = request.params as { ticket: string };
      const hashed = hashToken(ticket);
      const row = await getTicket(pool, hashed);
      if (!row || row.expires_at.getTime() < Date.now()) {
        return reply.code(404).send({ error: "Stream ticket not found." });
      }
      try {
        const root = userWorkspaceRoot(row.user_id);
        const abs = await resolveInside(root, row.path, { mustExist: true });
        const stat = await fs.stat(abs);
        const { mime } = studioFileKind(abs);
        const rangeHeader = request.headers.range;
        const range = parseByteRange(typeof rangeHeader === "string" ? rangeHeader : undefined, stat.size);
        reply.header("Accept-Ranges", "bytes");
        reply.header("Content-Type", mime);
        reply.header("ETag", `"${createHash("sha1").update(`${stat.size}:${stat.mtimeMs}`).digest("hex")}"`);
        reply.header("Last-Modified", stat.mtime.toUTCString());
        if (range === "unsatisfiable") {
          reply.header("Content-Range", `bytes */${stat.size}`);
          return reply.code(416).send();
        }
        const start = range?.start ?? 0;
        const end = range?.end ?? stat.size - 1;
        const length = Math.max(0, end - start + 1);
        reply.header("Content-Length", String(length));
        if (range) {
          reply.header("Content-Range", `bytes ${start}-${end}/${stat.size}`);
          reply.code(206);
        }
        if (request.method === "HEAD") return reply.send();
        return reply.send(createReadStream(abs, { start, end }));
      } catch (err) {
        return studioError(reply, err);
      }
    },
  });

  app.get("/v1/studio/file-meta", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const q = queryOf(request);
    try {
      const abs = await resolveInside(userWorkspaceRoot(user.id), String(q.path ?? ""), { mustExist: true });
      const stat = await fs.stat(abs);
      const kind = studioFileKind(abs);
      return { path: q.path, mime: kind.mime, size: stat.size, kind: kind.kind };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.get("/v1/studio/probe", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const q = queryOf(request);
    try {
      const abs = await resolveInside(userWorkspaceRoot(user.id), String(q.path ?? ""), { mustExist: true });
      const probe = summariseProbe(await runFfprobe(abs));
      return { probe };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.get("/v1/studio/spreadsheet", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const q = queryOf(request);
    try {
      const abs = await resolveInside(userWorkspaceRoot(user.id), String(q.path ?? ""), { mustExist: true });
      const buf = await fs.readFile(abs);
      if (abs.endsWith(".csv") || abs.endsWith(".tsv")) {
        const parsed = parseCsv(buf.toString("utf8"));
        const take = Math.min(q.limit ?? 50, 100);
        return {
          sheets: ["Sheet1"],
          sheet: "Sheet1",
          columns: parsed.headers,
          rows: parsed.rows.slice(0, take),
          nextCursor: parsed.rows.length > take ? String(take) : null,
          totalCells: parsed.rows.reduce((n, r) => n + r.length, parsed.headers.length),
        };
      }
      inspectOfficeZip(buf, { kind: "xlsx" });
      const sheets = await parseXlsx(buf);
      const sheet = sheets.find((s) => s.name === q.sheet) ?? sheets[0];
      if (!sheet) return reply.code(404).send({ error: "Sheet not found." });
      const take = Math.min(q.limit ?? 50, 100);
      const columns = sheet.rows[0]?.map((_, i) => String.fromCharCode(65 + i)) ?? [];
      return {
        sheets: sheets.map((s) => s.name),
        sheet: sheet.name,
        columns,
        rows: sheet.rows.slice(0, take),
        nextCursor: sheet.rows.length > take ? String(take) : null,
        totalCells: sheets.reduce((n, s) => n + s.rows.reduce((m, r) => m + r.length, 0), 0),
      };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.get("/v1/studio/report", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const q = queryOf(request);
    try {
      const abs = await resolveInside(userWorkspaceRoot(user.id), String(q.path ?? ""), { mustExist: true });
      const html = (await fs.readFile(abs, "utf8")).replace(/<script[\s\S]*?<\/script>/gi, "");
      return { html, path: q.path };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.get("/v1/studio/video", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const q = queryOf(request);
    const listed = await listArtifacts(pool, user.id, "video", q.cursor, q.limit);
    const items = listed.items.map(publicArtifact);
    return { items, projects: items, nextCursor: listed.nextCursor, total: listed.total };
  });

  app.post("/v1/studio/video", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "edit") !== "ok") return rate(reply);
    const body = (request.body ?? {}) as {
      title?: string;
      project?: string;
      aspect?: "16:9" | "9:16" | "1:1";
      clips?: unknown[];
    };
    try {
      const title = sanitiseTitle(String(body.title ?? ""));
      const slug = await uniqueSlug(pool, user.id, "video", title);
      const { dir, virtual } = await artifactDir(user.id, "video", slug, body.project);
      let timeline = emptyTimeline(body.aspect ?? "16:9");
      if (Array.isArray(body.clips) && body.clips.length) {
        timeline = parseTimeline({ ...timeline, video: body.clips });
      } else {
        try {
          const clips = await seedSyntheticClips(dir);
          timeline = parseTimeline({
            ...timeline,
            video: clips.map((c) => ({
              id: c.id,
              src: c.src,
              inMs: 0,
              outMs: 2000,
              fit: "contain",
              speed: 1,
              volume: 1,
            })),
            overlays: [{ id: "t1", type: "title", text: title, startMs: 0, endMs: 1500, position: "center" }],
          });
        } catch {
          // FFmpeg may be missing in some environments; create still succeeds.
        }
      }
      await writeJsonFile(path.join(dir, "timeline.json"), timeline);
      const row = await insertArtifact(pool, {
        userId: user.id,
        kind: "video",
        slug,
        title,
        project: body.project ?? null,
        path: virtual,
        payload: timeline,
      });
      await writeJsonFile(path.join(dir, "artifact.json"), publicArtifact(row));
      await insertAudit(pool, user.id, user.id, "video.create", row.id, { slug });
      return videoPublic(row, timeline);
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.get("/v1/studio/video/:id", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const row = await getArtifact(pool, user.id, id);
    if (!row || row.kind !== "video") return reply.code(404).send({ error: "Not found." });
    return videoPublic(row, row.payload);
  });

  app.patch("/v1/studio/video/:id", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "edit") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { expectedRevision?: number; operations?: unknown[] };
    try {
      const row = await getArtifact(pool, user.id, id);
      if (!row || row.kind !== "video") return reply.code(404).send({ error: "Not found." });
      const next = applyVideoOps(parseTimeline(row.payload), (body.operations ?? []) as VideoEditOp[]);
      const updated = await updateArtifact(pool, user.id, id, Number(body.expectedRevision), next);
      if (updated === "conflict") return reply.code(409).send({ error: "Revision conflict.", code: "conflict" });
      const { dir } = await artifactDir(user.id, "video", updated.slug, updated.project);
      await rotateHistory(dir, "timeline.json", row.revision);
      await writeJsonFile(path.join(dir, "timeline.json"), next);
      return videoPublic(updated, next);
    } catch (err) {
      return studioError(reply, err);
    }
  });

  async function enqueueVideoJob(
    userId: string,
    id: string,
    kind: "video_render" | "video_preview",
    format: "mp4" | "webm" | "gif",
    idempotencyKey?: string,
  ) {
    const row = await getArtifact(pool, userId, id);
    if (!row || row.kind !== "video") throw new StudioError("not_found", "Not found.", 404);
    const timeline = parseTimeline(row.payload);
    const { root, dir, virtual } = await artifactDir(userId, "video", row.slug, row.project);
    const inputs: Array<{ id: string; absPath: string }> = [];
    for (const clip of timeline.video) {
      const abs = await resolveInside(root, clip.src.startsWith("/workspaces/") ? clip.src : `${virtual}/${clip.src}`);
      inputs.push({ id: clip.id, absPath: abs });
    }
    const exportRel = `exports/${row.revision}`;
    const publishTo = path.join(dir, exportRel);
    await fs.mkdir(publishTo, { recursive: true });
    const job = await insertJob(pool, {
      userId,
      kind,
      artifactId: row.id,
      inputRevision: row.revision,
      idempotencyKey: idempotencyKey ?? null,
      payload: {
        timeline,
        inputs,
        format,
        publishTo,
        outputVirtual: `${virtual}/${exportRel}/render.${format === "gif" ? "gif" : format}`,
        brainLog: `Rendered video ${row.slug} (${kind}).`,
        project: row.project,
      },
    });
    scheduleStudioDrain();
    return job;
  }

  app.post("/v1/studio/video/:id/render", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "heavy") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { format?: "mp4" | "webm" | "gif"; idempotencyKey?: string };
    try {
      const job = await enqueueVideoJob(user.id, id, "video_render", body.format ?? "mp4", body.idempotencyKey);
      return { job: publicJob(job) };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.post("/v1/studio/video/:id/overlay", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "edit") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { expectedRevision?: number; overlay?: Record<string, unknown>; removeId?: string };
    try {
      const row = await getArtifact(pool, user.id, id);
      if (!row || row.kind !== "video") return reply.code(404).send({ error: "Not found." });
      const timeline = parseTimeline(row.payload);
      if (body.removeId) timeline.overlays = timeline.overlays.filter((o) => o.id !== body.removeId);
      else if (body.overlay) timeline.overlays = [...timeline.overlays, body.overlay as (typeof timeline.overlays)[number]];
      const next = parseTimeline(timeline);
      const updated = await updateArtifact(pool, user.id, id, Number(body.expectedRevision ?? row.revision), next);
      if (updated === "conflict") return reply.code(409).send({ error: "Revision conflict.", code: "conflict" });
      const { dir } = await artifactDir(user.id, "video", updated.slug, updated.project);
      await rotateHistory(dir, "timeline.json", row.revision);
      await writeJsonFile(path.join(dir, "timeline.json"), next);
      return videoPublic(updated, next);
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.post("/v1/studio/video/:id/audio", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "edit") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { expectedRevision?: number; tracks?: unknown[] };
    try {
      const row = await getArtifact(pool, user.id, id);
      if (!row || row.kind !== "video") return reply.code(404).send({ error: "Not found." });
      const next = parseTimeline({ ...parseTimeline(row.payload), audio: body.tracks ?? [] });
      const updated = await updateArtifact(pool, user.id, id, Number(body.expectedRevision ?? row.revision), next);
      if (updated === "conflict") return reply.code(409).send({ error: "Revision conflict.", code: "conflict" });
      return videoPublic(updated, next);
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.post("/v1/studio/video/:id/captions", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "edit") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { expectedRevision?: number; lang?: string; src?: string; burnIn?: boolean };
    try {
      const row = await getArtifact(pool, user.id, id);
      if (!row || row.kind !== "video") return reply.code(404).send({ error: "Not found." });
      const timeline = parseTimeline(row.payload);
      timeline.captions = [{ lang: body.lang ?? "en", src: String(body.src ?? "captions/en.srt"), burnIn: Boolean(body.burnIn) }];
      const next = parseTimeline(timeline);
      const updated = await updateArtifact(pool, user.id, id, Number(body.expectedRevision ?? row.revision), next);
      if (updated === "conflict") return reply.code(409).send({ error: "Revision conflict.", code: "conflict" });
      return videoPublic(updated, next);
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.post("/v1/studio/video/:id/preview", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "heavy") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { idempotencyKey?: string };
    try {
      const job = await enqueueVideoJob(user.id, id, "video_preview", "mp4", body.idempotencyKey);
      return { job: publicJob(job) };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.get("/v1/studio/video/:id/revisions", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const row = await getArtifact(pool, user.id, id);
    if (!row || row.kind !== "video") return reply.code(404).send({ error: "Not found." });
    const { dir } = await artifactDir(user.id, "video", row.slug, row.project);
    let revisions: number[] = [];
    try {
      const files = await fs.readdir(path.join(dir, "history"));
      revisions = files
        .map((f) => /^(\d+)-timeline\.json$/.exec(f))
        .filter((m): m is RegExpExecArray => Boolean(m))
        .map((m) => Number(m[1]))
        .sort((a, b) => b - a);
    } catch {
      revisions = [];
    }
    return { currentRevision: row.revision, revisions };
  });

  app.post("/v1/studio/video/:id/restore", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "edit") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { revision?: number; expectedRevision?: number };
    const targetRev = Number(body.revision);
    if (!Number.isInteger(targetRev) || targetRev < 1) {
      return reply.code(400).send({ error: "Valid revision number is required." });
    }
    try {
      const row = await getArtifact(pool, user.id, id);
      if (!row || row.kind !== "video") return reply.code(404).send({ error: "Not found." });
      const { dir } = await artifactDir(user.id, "video", row.slug, row.project);
      let raw: string;
      try {
        raw = await fs.readFile(path.join(dir, "history", `${targetRev}-timeline.json`), "utf8");
      } catch {
        return reply.code(404).send({ error: `Revision ${targetRev} is not available in history.` });
      }
      const restored = parseTimeline(JSON.parse(raw));
      const expected = body.expectedRevision !== undefined ? Number(body.expectedRevision) : row.revision;
      const updated = await updateArtifact(pool, user.id, id, expected, restored);
      if (updated === "conflict") return reply.code(409).send({ error: "Revision conflict.", code: "conflict" });
      await rotateHistory(dir, "timeline.json", row.revision);
      await writeJsonFile(path.join(dir, "timeline.json"), restored);
      return videoPublic(updated, restored);
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.get("/v1/studio/presentations", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const q = queryOf(request);
    const listed = await listArtifacts(pool, user.id, "presentations", q.cursor, q.limit);
    const items = listed.items.map(publicArtifact);
    return { items, decks: items, nextCursor: listed.nextCursor, total: listed.total };
  });

  app.post("/v1/studio/presentations", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "edit") !== "ok") return rate(reply);
    const body = (request.body ?? {}) as {
      title?: string;
      project?: string;
      theme?: string;
      aspect?: "16:9" | "4:3";
      language?: string;
      slides?: unknown[];
      markdown?: string;
      template?: string;
    };
    try {
      const title = sanitiseTitle(String(body.title ?? "Deck"));
      const slug = await uniqueSlug(pool, user.id, "presentations", title);
      let deck = body.markdown
        ? importMarkdown(body.markdown, title)
        : body.slides
          ? parseDeck({
              schemaVersion: 1,
              title,
              language: body.language ?? "en-GB",
              direction: "ltr",
              aspect: body.aspect ?? "16:9",
              theme: body.theme ?? "studio",
              slides: body.slides,
            })
          : sampleDeck();
      deck = parseDeck({
        ...deck,
        title,
        theme: body.theme ?? deck.theme,
        aspect: body.aspect ?? deck.aspect,
        language: body.language ?? deck.language,
      });
      const { dir, virtual } = await artifactDir(user.id, "presentations", slug, body.project);
      await writeJsonFile(path.join(dir, "deck.json"), deck);
      const row = await insertArtifact(pool, {
        userId: user.id,
        kind: "presentations",
        slug,
        title: deck.title,
        project: body.project ?? null,
        path: virtual,
        payload: deck,
      });
      await writeJsonFile(path.join(dir, "artifact.json"), publicArtifact(row));
      await insertAudit(pool, user.id, user.id, "presentations.create", row.id, { slug });
      return deckPublic(row, deck);
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.get("/v1/studio/presentations/:id", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const row = await getArtifact(pool, user.id, id);
    if (!row || row.kind !== "presentations") return reply.code(404).send({ error: "Not found." });
    return deckPublic(row, row.payload);
  });

  app.patch("/v1/studio/presentations/:id", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "edit") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { expectedRevision?: number; operations?: unknown[] };
    try {
      const row = await getArtifact(pool, user.id, id);
      if (!row || row.kind !== "presentations") return reply.code(404).send({ error: "Not found." });
      const next = applySlideOps(parseDeck(row.payload), (body.operations ?? []) as Parameters<typeof applySlideOps>[1]);
      const updated = await updateArtifact(pool, user.id, id, Number(body.expectedRevision), next);
      if (updated === "conflict") return reply.code(409).send({ error: "Revision conflict.", code: "conflict" });
      const { dir } = await artifactDir(user.id, "presentations", updated.slug, updated.project);
      await rotateHistory(dir, "deck.json", row.revision);
      await writeJsonFile(path.join(dir, "deck.json"), next);
      return deckPublic(updated, next);
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.post("/v1/studio/presentations/:id/theme", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "edit") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { theme?: string; aspect?: "16:9" | "4:3"; language?: string };
    try {
      const row = await getArtifact(pool, user.id, id);
      if (!row || row.kind !== "presentations") return reply.code(404).send({ error: "Not found." });
      const next = parseDeck({ ...parseDeck(row.payload), ...body });
      const updated = await updateArtifact(pool, user.id, id, row.revision, next);
      if (updated === "conflict") return reply.code(409).send({ error: "Revision conflict.", code: "conflict" });
      return deckPublic(updated, next);
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.get("/v1/studio/presentations/:id/manifest", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const row = await getArtifact(pool, user.id, id);
    if (!row || row.kind !== "presentations") return reply.code(404).send({ error: "Not found." });
    const deck = parseDeck(row.payload);
    return {
      title: deck.title,
      theme: deck.theme,
      aspect: deck.aspect,
      slides: deck.slides.map((s) => ({ id: s.id, title: s.title })),
    };
  });

  app.post("/v1/studio/presentations/:id/export", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "heavy") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { formats?: Array<"html" | "pdf" | "pptx">; idempotencyKey?: string };
    try {
      const row = await getArtifact(pool, user.id, id);
      if (!row || row.kind !== "presentations") return reply.code(404).send({ error: "Not found." });
      const { dir, virtual } = await artifactDir(user.id, "presentations", row.slug, row.project);
      const formats = body.formats?.length ? body.formats : ["html", "pdf", "pptx"];
      const publishTo = path.join(dir, `exports/${row.revision}`);
      await fs.mkdir(publishTo, { recursive: true });
      const job = await insertJob(pool, {
        userId: user.id,
        kind: "slides_export",
        artifactId: row.id,
        inputRevision: row.revision,
        idempotencyKey: body.idempotencyKey ?? null,
        payload: {
          deck: row.payload,
          formats,
          publishTo,
          outputVirtual: `${virtual}/exports/${row.revision}`,
          brainLog: `Exported deck ${row.slug} (${formats.join(",")}).`,
          project: row.project,
        },
      });
      scheduleStudioDrain();
      return { job: publicJob(job) };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.post("/v1/studio/presentations/import", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "edit") !== "ok") return rate(reply);
    const body = (request.body ?? {}) as { path?: string; markdown?: string; idempotencyKey?: string };
    try {
      if (body.markdown) {
        const deck = importMarkdown(body.markdown);
        const slug = await uniqueSlug(pool, user.id, "presentations", deck.title);
        const { dir, virtual } = await artifactDir(user.id, "presentations", slug, null);
        await writeJsonFile(path.join(dir, "deck.json"), deck);
        const row = await insertArtifact(pool, {
          userId: user.id,
          kind: "presentations",
          slug,
          title: deck.title,
          project: null,
          path: virtual,
          payload: deck,
        });
        return deckPublic(row, deck);
      }
      const abs = await resolveInside(userWorkspaceRoot(user.id), String(body.path ?? ""), { mustExist: true });
      if (abs.endsWith(".md")) {
        const deck = importMarkdown(await fs.readFile(abs, "utf8"));
        const slug = await uniqueSlug(pool, user.id, "presentations", deck.title);
        const { dir, virtual } = await artifactDir(user.id, "presentations", slug, null);
        await writeJsonFile(path.join(dir, "deck.json"), deck);
        const row = await insertArtifact(pool, {
          userId: user.id,
          kind: "presentations",
          slug,
          title: deck.title,
          project: null,
          path: virtual,
          payload: deck,
        });
        return deckPublic(row, deck);
      }
      if (admitStudio(user.id, "heavy") !== "ok") return rate(reply);
      const job = await insertJob(pool, {
        userId: user.id,
        kind: "slides_import_pptx",
        idempotencyKey: body.idempotencyKey ?? null,
        payload: { file: abs },
      });
      scheduleStudioDrain();
      return { job: publicJob(job) };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.get("/v1/studio/finance/models", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const q = queryOf(request);
    const listed = await listArtifacts(pool, user.id, "finance", q.cursor, q.limit);
    const items = listed.items.map(publicArtifact);
    return { items, models: items, nextCursor: listed.nextCursor, total: listed.total };
  });

  app.get("/v1/studio/finance/actuals", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const q = queryOf(request);
    const raw = await moneyActuals(pool, user.id, q.from, q.to, q.project);
    return {
      months: raw.months.map((m: Record<string, unknown>) => ({
        month: m.month,
        project: m.project,
        currency: m.currency,
        category: m.category,
        direction: m.direction,
        totalMinor: Number(m.total_minor),
      })),
      totals: raw.totals.map((t: Record<string, unknown>) => ({
        currency: t.currency,
        inMinor: Number(t.in_minor),
        outMinor: Number(t.out_minor),
      })),
      warnings: [],
      sources: [{ path: "/workspaces/.devspace/brain" }],
    };
  });

  app.post("/v1/studio/finance/models", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "edit") !== "ok") return rate(reply);
    const body = (request.body ?? {}) as { title?: string; project?: string; assumptions?: unknown };
    try {
      const title = sanitiseTitle(String(body.title ?? "Model"));
      const assumptions = parseAssumptions(body.assumptions);
      if (assumptions.openingCashMinor === null) {
        return reply.code(400).send({ error: "Opening cash is required.", code: "opening_cash_required" });
      }
      const results = runProjection(assumptions);
      const slug = await uniqueSlug(pool, user.id, "finance", title);
      const { dir, virtual } = await artifactDir(user.id, "finance", slug, body.project);
      await writeJsonFile(path.join(dir, "model.json"), assumptions);
      await writeJsonFile(path.join(dir, "results.json"), results);
      const row = await insertArtifact(pool, {
        userId: user.id,
        kind: "finance",
        slug,
        title,
        project: body.project ?? null,
        path: virtual,
        payload: { assumptions, results },
      });
      await insertAudit(pool, user.id, user.id, "finance.create", row.id, { slug });
      return modelPublic(row, assumptions, results);
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.get("/v1/studio/finance/models/:id", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const row = await getArtifact(pool, user.id, id);
    if (!row || row.kind !== "finance") return reply.code(404).send({ error: "Not found." });
    const payload = row.payload as { assumptions?: unknown; results?: unknown };
    return modelPublic(row, payload.assumptions, payload.results);
  });

  app.patch("/v1/studio/finance/models/:id", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "edit") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { expectedRevision?: number; assumptions?: unknown };
    try {
      const row = await getArtifact(pool, user.id, id);
      if (!row || row.kind !== "finance") return reply.code(404).send({ error: "Not found." });
      const assumptions = parseAssumptions(body.assumptions);
      const results = runProjection(assumptions);
      const updated = await updateArtifact(pool, user.id, id, Number(body.expectedRevision), { assumptions, results });
      if (updated === "conflict") return reply.code(409).send({ error: "Revision conflict.", code: "conflict" });
      const { dir } = await artifactDir(user.id, "finance", updated.slug, updated.project);
      await rotateHistory(dir, "model.json", row.revision);
      await writeJsonFile(path.join(dir, "model.json"), assumptions);
      await writeJsonFile(path.join(dir, "results.json"), results);
      return modelPublic(updated, assumptions, results);
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.post("/v1/studio/finance/models/:id/compare", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { scenarios?: Array<{ name: string; churnBps?: number; priceMinor?: number }> };
    const row = await getArtifact(pool, user.id, id);
    if (!row || row.kind !== "finance") return reply.code(404).send({ error: "Not found." });
    try {
      const payload = row.payload as { assumptions: unknown };
      const comparison = compareScenarios(parseAssumptions(payload.assumptions), body.scenarios ?? []);
      return { comparison };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.post("/v1/studio/finance/models/:id/export", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "heavy") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { formats?: Array<"xlsx" | "md" | "html" | "csv" | "pdf">; idempotencyKey?: string };
    try {
      const row = await getArtifact(pool, user.id, id);
      if (!row || row.kind !== "finance") return reply.code(404).send({ error: "Not found." });
      const payload = row.payload as { assumptions: unknown };
      const { dir, virtual } = await artifactDir(user.id, "finance", row.slug, row.project);
      const formats = body.formats?.length ? body.formats.filter((f) => f !== "pdf") : ["xlsx", "md", "html"];
      const publishTo = path.join(dir, `exports/${row.revision}`);
      await fs.mkdir(publishTo, { recursive: true });
      const job = await insertJob(pool, {
        userId: user.id,
        kind: "finance_export",
        artifactId: row.id,
        inputRevision: row.revision,
        idempotencyKey: body.idempotencyKey ?? null,
        payload: {
          assumptions: payload.assumptions,
          formats,
          publishTo,
          outputVirtual: `${virtual}/exports/${row.revision}`,
          brainLog: `Exported finance model ${row.slug}.`,
          project: row.project,
        },
      });
      scheduleStudioDrain();
      return { job: publicJob(job) };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.post("/v1/studio/finance/import/preview", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const body = (request.body ?? {}) as { path?: string };
    try {
      const abs = await resolveInside(userWorkspaceRoot(user.id), String(body.path ?? ""), { mustExist: true });
      const buf = await fs.readFile(abs);
      if (abs.endsWith(".csv") || abs.endsWith(".tsv")) {
        const parsed = parseCsv(buf.toString("utf8"));
        return { rows: parsed.rows.slice(0, 50), duplicates: [], errors: [] };
      }
      inspectOfficeZip(buf, { kind: "xlsx" });
      const sheets = await parseXlsx(buf);
      return { rows: sheets[0]?.rows.slice(0, 50) ?? [], duplicates: [], errors: [] };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.post("/v1/studio/finance/commit", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "edit") !== "ok") return rate(reply);
    const body = (request.body ?? {}) as { confirm?: boolean; previewId?: string };
    if (!body.confirm) return { pending_confirmation: true as const };
    return { record: { previewId: body.previewId ?? null, committed: 0 } };
  });

  app.get("/v1/studio/finance/invoices", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const res = await pool.query(
      `SELECT id, number, state, customer, currency, total_minor, created_at, updated_at
       FROM studio_invoices WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [user.id],
    );
    return {
      invoices: res.rows.map((inv: Record<string, unknown>) => ({
        id: String(inv.id),
        number: inv.number ? String(inv.number) : null,
        state: String(inv.state),
        customer: String(inv.customer),
        currency: String(inv.currency),
        totalMinor: Number(inv.total_minor),
        createdAt: inv.created_at ? new Date(String(inv.created_at)).toISOString() : undefined,
      })),
    };
  });

  app.post("/v1/studio/finance/invoices", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "edit") !== "ok") return rate(reply);
    const body = (request.body ?? {}) as {
      customer?: string;
      currency?: string;
      lines?: Array<{ description: string; quantity: number; unitMinor: number }>;
      confirm?: boolean;
    };
    try {
      const totals = invoiceTotals({
        customer: String(body.customer ?? ""),
        currency: body.currency ?? "EGP",
        lines: body.lines ?? [],
        discountBps: 0,
        taxBps: 0,
      });
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const id = `sinv_${randomBytes(8).toString("hex")}`;
        await client.query(
          `INSERT INTO studio_invoices (id, user_id, state, customer, currency, payload, total_minor)
           VALUES ($1,$2,'draft',$3,$4,$5::jsonb,$6)`,
          [id, user.id, sanitiseTitle(String(body.customer ?? "Customer")), body.currency ?? "EGP", JSON.stringify({ lines: body.lines ?? [] }), totals.totalMinor],
        );
        await client.query("COMMIT");
        return { invoice: { id, number: null, state: "draft", customer: body.customer, currency: body.currency ?? "EGP", totalMinor: totals.totalMinor } };
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.post("/v1/studio/finance/invoices/:id/transition", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "edit") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { action?: "issue" | "paid" | "void"; confirm?: boolean };
    if (!body.confirm) return { pending_confirmation: true as const };
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const current = await client.query(`SELECT * FROM studio_invoices WHERE id = $1 AND user_id = $2 FOR UPDATE`, [id, user.id]);
      const row = current.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "Invoice not found." });
      }
      let number = row.number;
      let state = body.action === "issue" ? "issued" : body.action === "paid" ? "paid" : "void";
      if (body.action === "issue" && !number) number = await nextInvoiceNumber(client, user.id);
      const updated = await client.query(
        `UPDATE studio_invoices SET state = $3, number = $4, updated_at = now() WHERE id = $1 AND user_id = $2 RETURNING *`,
        [id, user.id, state, number],
      );
      await client.query("COMMIT");
      const inv = updated.rows[0];
      return {
        invoice: {
          id: inv.id,
          number: inv.number ? String(inv.number) : null,
          state: inv.state,
          customer: inv.customer,
          currency: inv.currency,
          totalMinor: Number(inv.total_minor),
        },
      };
    } catch (err) {
      await client.query("ROLLBACK");
      return studioError(reply, err);
    } finally {
      client.release();
    }
  });

  app.post("/internal/studio/jobs/dispatch", async (request, reply) => {
    const provided = readGatewaySecret(request.headers["x-devspace-gateway-secret"]);
    if (!provided || !secretsEqual(provided, gatewaySecret())) {
      return reply.code(401).send({ error: "Gateway authentication is required." });
    }
    return dispatchStudioJobs(pool);
  });

  app.post("/internal/studio/jobs/reap", async (request, reply) => {
    const provided = readGatewaySecret(request.headers["x-devspace-gateway-secret"]);
    if (!provided || !secretsEqual(provided, gatewaySecret())) {
      return reply.code(401).send({ error: "Gateway authentication is required." });
    }
    const result = await reapJobs(pool);
    return result;
  });

}
