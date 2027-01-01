import {
  assertAmountMinor,
  assertBrainRelativePath,
  assertCurrency,
  assertDay,
  assertEventKind,
  assertMoneyCategory,
  assertMoneyDirection,
  BrainError,
  CANONICAL_BRAIN_DIR,
  sanitiseName,
  sanitiseStatus,
  sanitiseText,
  BRAIN_LIMITS,
  utcDay,
  virtualBrainPath,
} from "@devspace/brain-kit";
import type {
  BrainAppendLogRequest,
  BrainCreateProjectRequest,
  BrainDigestRunRequest,
  BrainListQuery,
  BrainRecordMoneyRequest,
  BrainUpdateProjectRequest,
} from "@devspace/contracts";
import type { AppContext } from "../context.js";
import { gatewaySecret, readGatewaySecret, secretsEqual } from "../connections-crypto.js";
import { requireUser } from "../session.js";
import { runDigestJob, publicRun } from "../brain/digest-job.js";
import { admitBrainMutation, releaseBrainMutation } from "../brain/rate-limit.js";
import {
  countProjects,
  getDigest,
  getProject,
  latestDigestDay,
  listDigests,
  listLogs,
  listMoney,
  listProjects,
  searchBrain,
  toProjectDetail,
} from "../brain/store.js";
import {
  appendBrainLog,
  createBrainProject,
  ensureUserBrain,
  readBrainFile,
  recordMoney,
  reindexFromDisk,
  treeFor,
  updateProjectDocuments,
} from "../brain/workspace.js";

const USER_OPTS = { requireDevbox: true, allowBearer: true } as const;

function queryOf(request: { query?: unknown }): BrainListQuery {
  const raw = (request.query ?? {}) as Record<string, string | undefined>;
  const limit = raw.limit ? Number(raw.limit) : undefined;
  return {
    q: raw.q,
    project: raw.project,
    day: raw.day,
    kind: raw.kind,
    cursor: raw.cursor,
    limit: Number.isFinite(limit) ? limit : undefined,
  };
}

function brainError(reply: { code: (n: number) => { send: (b: unknown) => unknown } }, err: unknown) {
  if (err instanceof BrainError) {
    return reply.code(err.status).send({ error: err.message, code: err.code });
  }
  throw err;
}

export function registerBrainRoutes({ app, pool, auth }: AppContext) {
  app.post("/v1/brain/ensure", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const { adapters } = await ensureUserBrain(pool, user);
    const projectCount = await countProjects(pool, user.id);
    const latest = await latestDigestDay(pool, user.id);
    return {
      brain: {
        userId: user.id,
        name: user.name,
        path: virtualBrainPath(),
        projectCount,
        latestDigestDay: latest,
        adapters,
      },
      adapters,
    };
  });

  app.get("/v1/brain", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const { adapters } = await ensureUserBrain(pool, user);
    const projectCount = await countProjects(pool, user.id);
    const latest = await latestDigestDay(pool, user.id);
    return {
      brain: {
        userId: user.id,
        name: user.name,
        path: virtualBrainPath(),
        projectCount,
        latestDigestDay: latest,
        adapters,
      },
    };
  });

  app.get("/v1/brain/tree", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    await ensureUserBrain(pool, user);
    return { tree: await treeFor(user.id) };
  });

  app.get("/v1/brain/file", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const raw = (request.query as { path?: string }).path ?? "";
    try {
      const relative = assertBrainRelativePath(raw);
      const content = await readBrainFile(user.id, relative);
      return { path: `${CANONICAL_BRAIN_DIR}/${relative}`, content };
    } catch (err) {
      return brainError(reply, err);
    }
  });

  app.get("/v1/brain/projects", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    return listProjects(pool, user.id, queryOf(request));
  });

  app.post("/v1/brain/projects", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const body = (request.body ?? {}) as BrainCreateProjectRequest;
    try {
      const row = await createBrainProject(pool, user, {
        name: body.name,
        slug: body.slug,
        origin: body.origin === "auto" ? "auto" : "manual",
      });
      return reply.code(201).send({ project: toProjectDetail(row) });
    } catch (err) {
      return brainError(reply, err);
    }
  });

  app.get("/v1/brain/projects/:slug", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const { slug } = request.params as { slug: string };
    const row = await getProject(pool, user.id, slug);
    if (!row) return reply.code(404).send({ error: "Project not found." });
    let timeline = "";
    let decisions = "";
    try {
      timeline = await readBrainFile(user.id, `${slug}/timeline.md`);
      decisions = await readBrainFile(user.id, `${slug}/decisions.md`);
    } catch {
      // unmounted
    }
    return { project: toProjectDetail(row, { timeline, decisions }) };
  });

  app.patch("/v1/brain/projects/:slug", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const { slug } = request.params as { slug: string };
    const body = (request.body ?? {}) as BrainUpdateProjectRequest;
    try {
      const row = await updateProjectDocuments(pool, user, slug, {
        name: body.name ? sanitiseName(body.name) : undefined,
        status: body.status ? sanitiseStatus(body.status) : undefined,
        overview: body.overview !== undefined ? sanitiseText(body.overview, BRAIN_LIMITS.maxDocumentBytes, "overview") : undefined,
        timeline: body.timeline !== undefined ? sanitiseText(body.timeline, BRAIN_LIMITS.maxDocumentBytes, "timeline") : undefined,
        decisions: body.decisions !== undefined ? sanitiseText(body.decisions, BRAIN_LIMITS.maxDocumentBytes, "decisions") : undefined,
      });
      if (!row) return reply.code(404).send({ error: "Project not found." });
      return { project: toProjectDetail(row, { timeline: body.timeline, decisions: body.decisions }) };
    } catch (err) {
      return brainError(reply, err);
    }
  });

  app.get("/v1/brain/logs", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    return listLogs(pool, user.id, queryOf(request));
  });

  app.post("/v1/brain/logs", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const admitted = admitBrainMutation(user.id, "append");
    if (admitted !== "ok") {
      return reply.code(429).send({
        error: admitted === "busy" ? "Too many brain operations in flight." : "Append rate limit exceeded.",
        code: "rate_limited",
      });
    }
    try {
      const body = (request.body ?? {}) as BrainAppendLogRequest;
      const { toLog } = await import("../brain/store.js");
      const result = await appendBrainLog(pool, user, {
        projectSlug: body.project ?? null,
        day: body.day ? assertDay(body.day) : utcDay(),
        kind: assertEventKind(String(body.kind)),
        source: body.source ?? "user",
        body: body.body,
        metadata: body.metadata,
        idempotencyKey: body.idempotencyKey,
      });
      return { entry: toLog(result.row), path: result.path };
    } catch (err) {
      return brainError(reply, err);
    } finally {
      releaseBrainMutation(user.id);
    }
  });

  app.put("/v1/brain/logs/:day", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    return reply.code(409).send({ error: "Daily logs are append-only; rewriting existing bytes is not allowed.", code: "append_only" });
  });

  app.get("/v1/brain/search", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const query = queryOf(request);
    if (query.q && Buffer.byteLength(query.q, "utf8") > BRAIN_LIMITS.maxQueryBytes) {
      return reply.code(400).send({ error: "Search query is too large.", code: "too_large" });
    }
    return searchBrain(pool, user.id, query);
  });

  app.get("/v1/brain/money", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    return listMoney(pool, user.id, queryOf(request));
  });

  app.post("/v1/brain/money", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const admitted = admitBrainMutation(user.id, "money");
    if (admitted !== "ok") {
      return reply.code(429).send({
        error: admitted === "busy" ? "Too many brain operations in flight." : "Money rate limit exceeded.",
        code: "rate_limited",
      });
    }
    try {
      const body = (request.body ?? {}) as BrainRecordMoneyRequest;
      const { toMoney } = await import("../brain/store.js");
      const row = await recordMoney(pool, user, {
        projectSlug: body.project ?? null,
        day: body.day ? assertDay(body.day) : utcDay(),
        direction: assertMoneyDirection(body.direction),
        amountMinor: assertAmountMinor(body.amountMinor),
        currency: assertCurrency(body.currency ?? "USD"),
        category: String(assertMoneyCategory(body.category)),
        note: sanitiseText(body.note ?? "", 512, "note"),
      });
      return { record: toMoney(row) };
    } catch (err) {
      return brainError(reply, err);
    } finally {
      releaseBrainMutation(user.id);
    }
  });

  app.get("/v1/brain/journal/:day", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const { day } = request.params as { day: string };
    try {
      const safe = assertDay(day);
      const content = await readBrainFile(user.id, `journal/${safe}.md`);
      return { day: safe, markdown: content, path: virtualBrainPath(`journal/${safe}.md`) };
    } catch (err) {
      return brainError(reply, err);
    }
  });

  app.get("/v1/brain/digests", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    return listDigests(pool, user.id, queryOf(request));
  });

  app.get("/v1/brain/digests/:day", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const { day } = request.params as { day: string };
    try {
      const safe = assertDay(day);
      const row = await getDigest(pool, user.id, safe);
      if (!row) return reply.code(404).send({ error: "Digest not found." });
      const { toDigest } = await import("../brain/store.js");
      return { digest: toDigest(row) };
    } catch (err) {
      return brainError(reply, err);
    }
  });

  app.post("/v1/brain/events", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const admitted = admitBrainMutation(user.id, "append");
    if (admitted !== "ok") {
      return reply.code(429).send({ error: "Append rate limit exceeded.", code: "rate_limited" });
    }
    try {
      const body = (request.body ?? {}) as BrainAppendLogRequest;
      const { toLog } = await import("../brain/store.js");
      const result = await appendBrainLog(pool, user, {
        projectSlug: body.project ?? null,
        day: body.day ? assertDay(body.day) : utcDay(),
        kind: assertEventKind(String(body.kind)),
        source: "system",
        body: body.body,
        metadata: body.metadata,
        idempotencyKey: body.idempotencyKey,
      });
      return { entry: toLog(result.row), path: result.path };
    } catch (err) {
      return brainError(reply, err);
    } finally {
      releaseBrainMutation(user.id);
    }
  });

  app.post("/v1/brain/reindex", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    try {
      await ensureUserBrain(pool, user);
      return await reindexFromDisk(pool, user);
    } catch (err) {
      return brainError(reply, err);
    }
  });

  app.post("/internal/brain/digest/run", async (request, reply) => {
    const provided = readGatewaySecret(request.headers["x-devspace-gateway-secret"]);
    if (!provided || !secretsEqual(provided, gatewaySecret())) {
      return reply.code(401).send({ error: "Gateway authentication is required." });
    }
    const body = (request.body ?? {}) as BrainDigestRunRequest;
    try {
      const run = await runDigestJob(pool, { day: body.day, writeDisk: true });
      return { run: publicRun(run) };
    } catch (err) {
      return brainError(reply, err);
    }
  });
}
