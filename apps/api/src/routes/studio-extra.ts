import path from "node:path";
import { promises as fs } from "node:fs";
import {
  StudioError,
  assertLocalFileSrc,
  assertSafeDuckSql,
  exampleMermaidFromData,
  resolveInside,
  sanitiseTitle,
  slugify,
  validateMermaid,
  virtualStudioPath,
  flagEnabled,
} from "@devspace/studio-kit";
import type { AppContext } from "../context.js";
import { requirePermission, requireUser } from "../session.js";
import { scheduleStudioDrain } from "../studio/jobs.js";
import { admitStudio, resetStudioRateLimits } from "../studio/rate-limit.js";
import {
  getArtifact,
  insertArtifact,
  insertAudit,
  insertJob,
  listArtifacts,
  publicArtifact,
  publicJob,
} from "../studio/store.js";
import { artifactDir, writeJsonFile } from "../studio/workspace.js";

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

async function resolveUserFile(userId: string, virtualPath: string): Promise<string> {
  const { userWorkspaceRoot } = await import("../skills/workspace.js");
  const root = userWorkspaceRoot(userId);
  const src = assertLocalFileSrc(virtualPath);
  return resolveInside(root, src.startsWith("/workspaces/") ? src : `/workspaces/${src}`, { mustExist: true });
}

export function registerStudioExtraRoutes({ app, pool, auth }: AppContext) {
  async function enqueue(
    userId: string,
    kind: string,
    payload: Record<string, unknown>,
    options: { artifactId?: string | null; idempotencyKey?: string | null } = {},
  ) {
    const job = await insertJob(pool, {
      userId,
      kind,
      artifactId: options.artifactId ?? null,
      idempotencyKey: options.idempotencyKey ?? null,
      payload,
    });
    scheduleStudioDrain();
    return job;
  }

  app.get("/v1/studio/documents", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const q = (request.query ?? {}) as { cursor?: string; limit?: string };
    const listed = await listArtifacts(pool, user.id, "documents", q.cursor, q.limit ? Number(q.limit) : undefined);
    return { items: listed.items.map(publicArtifact), nextCursor: listed.nextCursor, total: listed.total };
  });

  app.post("/v1/studio/documents", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "edit") !== "ok") return rate(reply);
    const body = (request.body ?? {}) as { title?: string; project?: string; markdown?: string; document?: unknown; idempotencyKey?: string };
    try {
      const title = sanitiseTitle(body.title ?? "Document");
      const slug = await uniqueSlug(pool, user.id, "documents", title);
      const { dir, virtual } = await artifactDir(user.id, "documents", slug, body.project);
      const markdown = typeof body.markdown === "string" ? body.markdown : "";
      const payload = { title, markdown, document: body.document ?? null };
      await writeJsonFile(path.join(dir, "artifact.json"), { schemaVersion: 1, kind: "documents", title, slug });
      if (markdown) {
        const { writeAtomic } = await import("@devspace/studio-kit");
        await writeAtomic(path.join(dir, "source.md"), markdown);
      }
      const row = await insertArtifact(pool, {
        userId: user.id,
        kind: "documents",
        slug,
        title,
        project: body.project ?? null,
        path: virtual,
        payload,
      });
      await insertAudit(pool, user.id, user.id, "documents.create", row.id, { slug });
      return { document: { ...publicArtifact(row), document: payload.document, markdown } };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.get("/v1/studio/documents/:id", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const row = await getArtifact(pool, user.id, id);
    if (!row || row.kind !== "documents") return reply.code(404).send({ error: "Not found." });
    return { document: { ...publicArtifact(row), ...(row.payload as object) } };
  });

  app.post("/v1/studio/documents/:id/export", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "heavy") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { formats?: string[]; idempotencyKey?: string };
    try {
      const row = await getArtifact(pool, user.id, id);
      if (!row || row.kind !== "documents") return reply.code(404).send({ error: "Not found." });
      const { dir, virtual } = await artifactDir(user.id, "documents", row.slug, row.project);
      const payload = row.payload as { title?: string; markdown?: string; document?: unknown };
      const job = await enqueue(
        user.id,
        "docs_export",
        {
          title: payload.title ?? row.title,
          markdown: payload.markdown ?? "",
          document: payload.document,
          formats: body.formats?.length ? body.formats : ["html", "pdf", "docx"],
          publishTo: path.join(dir, "exports", String(row.revision)),
          outputVirtual: `${virtual}/exports/${row.revision}`,
          brainLog: `Exported document ${row.slug}.`,
          project: row.project,
        },
        { artifactId: row.id, idempotencyKey: body.idempotencyKey },
      );
      return { job: publicJob(job) };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  async function pdfOp(userId: string, op: string, body: Record<string, unknown>) {
    const files: string[] = [];
    if (Array.isArray(body.paths)) {
      for (const p of body.paths) files.push(await resolveUserFile(userId, String(p)));
    } else if (typeof body.path === "string") {
      files.push(await resolveUserFile(userId, body.path));
    }
    const staged = await stage(userId, "documents", `Pdf ${op}`);
    return enqueue(
      userId,
      "docs_pdf",
      {
        op,
        file: files[0],
        files,
        pages: body.pages,
        width: body.width,
        publishTo: staged.publishTo,
        outputVirtual: staged.outputVirtual,
        brainLog: `Document ${op}.`,
      },
      { idempotencyKey: typeof body.idempotencyKey === "string" ? body.idempotencyKey : null },
    );
  }

  app.post("/v1/studio/documents/merge", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "heavy") !== "ok") return rate(reply);
    try {
      const job = await pdfOp(user.id, "merge", (request.body ?? {}) as Record<string, unknown>);
      return { job: publicJob(job) };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  for (const [route, op] of [
    ["/v1/studio/documents/split", "split"],
    ["/v1/studio/documents/extract-text", "extract-text"],
    ["/v1/studio/documents/extract-pages", "extract-pages"],
    ["/v1/studio/documents/thumbnails", "thumbnails"],
  ] as const) {
    app.post(route, async (request, reply) => {
      const user = await requireUser(auth, pool, request, reply, USER_OPTS);
      if (!user) return;
      if (admitStudio(user.id, "heavy") !== "ok") return rate(reply);
      try {
        const job = await pdfOp(user.id, op, (request.body ?? {}) as Record<string, unknown>);
        return { job: publicJob(job) };
      } catch (err) {
        return studioError(reply, err);
      }
    });
  }

  app.post("/v1/studio/documents/ocr", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (!flagEnabled("DEVSPACE_STUDIO_OCR")) {
      return reply.code(400).send({ error: "OCR is disabled.", code: "unsupported_conversion" });
    }
    if (admitStudio(user.id, "heavy") !== "ok") return rate(reply);
    const body = (request.body ?? {}) as { path?: string; lang?: string; idempotencyKey?: string };
    try {
      const file = await resolveUserFile(user.id, String(body.path ?? ""));
      const job = await enqueue(
        user.id,
        "docs_ocr",
        { file, lang: body.lang ?? "eng", brainLog: "Document OCR." },
        { idempotencyKey: body.idempotencyKey },
      );
      return { job: publicJob(job) };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.get("/v1/studio/diagrams", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const q = (request.query ?? {}) as { cursor?: string; limit?: string };
    const listed = await listArtifacts(pool, user.id, "diagrams", q.cursor, q.limit ? Number(q.limit) : undefined);
    return { items: listed.items.map(publicArtifact), nextCursor: listed.nextCursor, total: listed.total };
  });

  app.post("/v1/studio/diagrams", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "edit") !== "ok") return rate(reply);
    const body = (request.body ?? {}) as {
      title?: string;
      project?: string;
      source?: string;
      engine?: "mermaid" | "d2";
      from?: { kind?: "brain" | "project" };
    };
    try {
      const title = sanitiseTitle(body.title ?? "Diagram");
      const source =
        typeof body.source === "string" && body.source.trim()
          ? body.source
          : exampleMermaidFromData(body.from?.kind === "project" ? "project" : "brain", title);
      if (body.engine !== "d2") {
        const parsed = await validateMermaid(source);
        if (!parsed.ok) throw new StudioError("invalid_diagram", parsed.error);
      }
      const slug = await uniqueSlug(pool, user.id, "diagrams", title);
      const { dir, virtual } = await artifactDir(user.id, "diagrams", slug, body.project);
      const engine = body.engine === "d2" ? "d2" : "mermaid";
      const { writeAtomic } = await import("@devspace/studio-kit");
      await writeAtomic(path.join(dir, engine === "d2" ? "source.d2" : "source.mmd"), source);
      await writeJsonFile(path.join(dir, "artifact.json"), { schemaVersion: 1, kind: "diagrams", title, slug, engine });
      const row = await insertArtifact(pool, {
        userId: user.id,
        kind: "diagrams",
        slug,
        title,
        project: body.project ?? null,
        path: virtual,
        payload: { source, engine },
      });
      return { diagram: { ...publicArtifact(row), source, engine } };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.get("/v1/studio/diagrams/:id", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const row = await getArtifact(pool, user.id, id);
    if (!row || row.kind !== "diagrams") return reply.code(404).send({ error: "Not found." });
    const payload = row.payload as { source?: string; engine?: string };
    return { diagram: { ...publicArtifact(row), source: payload.source ?? "", engine: payload.engine ?? "mermaid" } };
  });

  app.post("/v1/studio/diagrams/validate", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const body = (request.body ?? {}) as { source?: string };
    try {
      return await validateMermaid(String(body.source ?? ""));
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.post("/v1/studio/diagrams/:id/render", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "heavy") !== "ok") return rate(reply);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { formats?: Array<"svg" | "png">; idempotencyKey?: string };
    try {
      const row = await getArtifact(pool, user.id, id);
      if (!row || row.kind !== "diagrams") return reply.code(404).send({ error: "Not found." });
      const payload = row.payload as { source?: string; engine?: string };
      const { dir, virtual } = await artifactDir(user.id, "diagrams", row.slug, row.project);
      const job = await enqueue(
        user.id,
        "diagrams_render",
        {
          source: payload.source,
          engine: payload.engine ?? "mermaid",
          formats: body.formats ?? ["svg", "png"],
          publishTo: path.join(dir, "exports", String(row.revision)),
          outputVirtual: `${virtual}/exports/${row.revision}`,
          brainLog: `Rendered diagram ${row.slug}.`,
        },
        { artifactId: row.id, idempotencyKey: body.idempotencyKey },
      );
      return { job: publicJob(job) };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.post("/v1/studio/diagrams/from-data", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "edit") !== "ok") return rate(reply);
    const body = (request.body ?? {}) as { title?: string; kind?: "brain" | "project"; project?: string };
    try {
      const title = sanitiseTitle(body.title ?? "From data");
      const source = exampleMermaidFromData(body.kind === "project" ? "project" : "brain", body.project ?? title);
      const slug = await uniqueSlug(pool, user.id, "diagrams", title);
      const { dir, virtual } = await artifactDir(user.id, "diagrams", slug, body.project);
      const { writeAtomic } = await import("@devspace/studio-kit");
      await writeAtomic(path.join(dir, "source.mmd"), source);
      const row = await insertArtifact(pool, {
        userId: user.id,
        kind: "diagrams",
        slug,
        title,
        project: body.project ?? null,
        path: virtual,
        payload: { source, engine: "mermaid", from: body.kind ?? "brain" },
      });
      return { diagram: { ...publicArtifact(row), source, engine: "mermaid" } };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  async function stage(userId: string, kind: "documents" | "diagrams" | "data" | "images" | "audio", title: string) {
    const slug = await uniqueSlug(pool, userId, kind, title);
    const { dir, virtual } = await artifactDir(userId, kind, slug);
    return {
      slug,
      dir,
      virtual,
      publishTo: path.join(dir, "exports", "1"),
      outputVirtual: `${virtual}/exports/1`,
    };
  }

  async function dataJob(userId: string, op: string, body: Record<string, unknown>, kind: "data_query" | "data_export") {
    const file = await resolveUserFile(userId, String(body.path ?? ""));
    if (typeof body.sql === "string") assertSafeDuckSql(body.sql);
    const staged = await stage(userId, "data", typeof body.title === "string" ? body.title : `Query ${op}`);
    return enqueue(
      userId,
      kind,
      {
        op,
        file,
        sql: body.sql ?? "SELECT * FROM input",
        limit: body.limit,
        format: body.format ?? "csv",
        chart: op === "chart",
        x: body.x,
        y: body.y,
        mark: body.mark,
        brainLog: `Data ${op}.`,
        publishTo: staged.publishTo,
        outputVirtual: staged.outputVirtual,
      },
      { idempotencyKey: typeof body.idempotencyKey === "string" ? body.idempotencyKey : null },
    );
  }

  app.post("/v1/studio/data/inspect", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "heavy") !== "ok") return rate(reply);
    try {
      const job = await dataJob(user.id, "inspect", (request.body ?? {}) as Record<string, unknown>, "data_query");
      return { job: publicJob(job) };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.post("/v1/studio/data/query", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "heavy") !== "ok") return rate(reply);
    try {
      const job = await dataJob(user.id, "query", (request.body ?? {}) as Record<string, unknown>, "data_query");
      return { job: publicJob(job) };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.post("/v1/studio/data/summarise", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "heavy") !== "ok") return rate(reply);
    try {
      const job = await dataJob(user.id, "summarise", (request.body ?? {}) as Record<string, unknown>, "data_query");
      return { job: publicJob(job) };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.post("/v1/studio/data/chart-spec", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "heavy") !== "ok") return rate(reply);
    try {
      const job = await dataJob(user.id, "chart", (request.body ?? {}) as Record<string, unknown>, "data_query");
      return { job: publicJob(job) };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.post("/v1/studio/data/export", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "heavy") !== "ok") return rate(reply);
    try {
      const job = await dataJob(user.id, "export", (request.body ?? {}) as Record<string, unknown>, "data_export");
      return { job: publicJob(job) };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.get("/v1/studio/images/info", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const q = (request.query ?? {}) as { path?: string };
    try {
      const file = await resolveUserFile(user.id, String(q.path ?? ""));
      const { inspectImage } = await import("@devspace/studio-kit");
      const { stat } = await import("node:fs/promises");
      return await inspectImage(file, (await stat(file)).size);
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.post("/v1/studio/images/transform", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "heavy") !== "ok") return rate(reply);
    const body = (request.body ?? {}) as Record<string, unknown>;
    try {
      const file = await resolveUserFile(user.id, String(body.path ?? ""));
      const staged = await stage(user.id, "images", "Transform");
      const job = await enqueue(
        user.id,
        "images_transform",
        {
          op: "transform",
          file,
          width: body.width,
          height: body.height,
          crop: body.crop,
          format: body.format,
          quality: body.quality,
          thumbnail: body.thumbnail,
          watermark: body.watermark,
          stripMeta: body.stripMeta,
          brainLog: "Image transform.",
          publishTo: staged.publishTo,
          outputVirtual: staged.outputVirtual,
        },
        { idempotencyKey: body.idempotencyKey as string },
      );
      return { job: publicJob(job) };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.post("/v1/studio/images/strip-meta", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "heavy") !== "ok") return rate(reply);
    const body = (request.body ?? {}) as { path?: string; idempotencyKey?: string };
    try {
      const file = await resolveUserFile(user.id, String(body.path ?? ""));
      const staged = await stage(user.id, "images", "Strip");
      const job = await enqueue(
        user.id,
        "images_transform",
        { op: "strip", file, brainLog: "Image strip.", publishTo: staged.publishTo, outputVirtual: staged.outputVirtual },
        { idempotencyKey: body.idempotencyKey },
      );
      return { job: publicJob(job) };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.post("/v1/studio/images/remove-bg", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    // A disabled feature answers "disabled" without spending the user's heavy-job quota.
    if (!flagEnabled("DEVSPACE_STUDIO_BG_REMOVE")) {
      return reply.code(400).send({ error: "Background removal is disabled.", code: "unsupported_conversion" });
    }
    if (admitStudio(user.id, "heavy") !== "ok") return rate(reply);
    const body = (request.body ?? {}) as { path?: string; idempotencyKey?: string };
    try {
      const file = await resolveUserFile(user.id, String(body.path ?? ""));
      const staged = await stage(user.id, "images", "Cutout");
      const job = await enqueue(
        user.id,
        "images_transform",
        { op: "remove-bg", file, brainLog: "Image background removal.", publishTo: staged.publishTo, outputVirtual: staged.outputVirtual },
        { idempotencyKey: body.idempotencyKey },
      );
      return { job: publicJob(job) };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  app.get("/v1/studio/audio/probe", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitStudio(user.id, "read") !== "ok") return rate(reply);
    const q = (request.query ?? {}) as { path?: string };
    try {
      const file = await resolveUserFile(user.id, String(q.path ?? ""));
      const { runFfprobe, summariseProbe } = await import("@devspace/studio-kit");
      return { probe: summariseProbe(await runFfprobe(file)) };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  async function audioOp(userId: string, op: string, body: Record<string, unknown>, kind: "audio_process" | "audio_transcribe" = "audio_process") {
    const files = Array.isArray(body.paths)
      ? await Promise.all((body.paths as unknown[]).map((p) => resolveUserFile(userId, String(p))))
      : typeof body.path === "string"
        ? [await resolveUserFile(userId, body.path)]
        : [];
    const staged = await stage(userId, "audio", `Audio ${op}`);
    return enqueue(
      userId,
      kind,
      {
        op,
        file: files[0],
        files,
        startMs: body.startMs,
        endMs: body.endMs,
        format: body.format,
        points: body.points,
        lang: body.lang,
        srt: body.srt,
        brainLog: `Audio ${op}.`,
        publishTo: staged.publishTo,
        outputVirtual: staged.outputVirtual,
      },
      { idempotencyKey: typeof body.idempotencyKey === "string" ? body.idempotencyKey : null },
    );
  }

  for (const [route, op] of [
    ["/v1/studio/audio/trim", "trim"],
    ["/v1/studio/audio/concat", "concat"],
    ["/v1/studio/audio/normalise", "normalise"],
    ["/v1/studio/audio/convert", "convert"],
    ["/v1/studio/audio/waveform", "waveform"],
    ["/v1/studio/audio/captions", "captions"],
  ] as const) {
    app.post(route, async (request, reply) => {
      const user = await requireUser(auth, pool, request, reply, USER_OPTS);
      if (!user) return;
      if (admitStudio(user.id, "heavy") !== "ok") return rate(reply);
      try {
        const job = await audioOp(user.id, op, (request.body ?? {}) as Record<string, unknown>);
        return { job: publicJob(job) };
      } catch (err) {
        return studioError(reply, err);
      }
    });
  }

  app.post("/v1/studio/audio/transcribe", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    // A disabled feature answers "disabled" without spending the user's heavy-job quota.
    if (!flagEnabled("DEVSPACE_STUDIO_WHISPER")) {
      return reply.code(400).send({ error: "Transcription is disabled.", code: "unsupported_conversion" });
    }
    if (admitStudio(user.id, "heavy") !== "ok") return rate(reply);
    try {
      const job = await audioOp(user.id, "transcribe", (request.body ?? {}) as Record<string, unknown>, "audio_transcribe");
      return { job: publicJob(job) };
    } catch (err) {
      return studioError(reply, err);
    }
  });

  // Lets an admin (for example the UI gate scripts) clear the in-memory studio rate-limit windows
  // so repeated gate runs on one server do not inherit the previous run's heavy-job quota.
  app.post("/v1/admin/studio/rate-limits/reset", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "devbox.manage");
    if (!admin) return;
    resetStudioRateLimits();
    return { ok: true };
  });

  void fs;
  void virtualStudioPath;
}
