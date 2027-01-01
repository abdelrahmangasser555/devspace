import { doctor, simulateWake, WorkspaceError } from "@devspace/workspace";
import { secretsEqual, gatewaySecret, readGatewaySecret } from "../connections-crypto.js";
import { recordWake } from "../observability.js";
import { requirePermission, requireUser } from "../session.js";
import { getWorkspace, upsertWorkspace } from "../workspace/store.js";
import type { AppContext } from "../context.js";

function requireInternalSecret(header: string | string[] | undefined): boolean {
  const provided = readGatewaySecret(header);
  if (!provided) return false;
  return secretsEqual(provided, gatewaySecret());
}

export function registerWorkspaceRoutes({ app, pool, auth }: AppContext) {
  app.post("/internal/workspace/doctor", async (request, reply) => {
    if (!requireInternalSecret(request.headers["x-devspace-gateway-secret"])) {
      return reply.code(401).send({ error: "Internal authentication is required." });
    }
    const body = (request.body ?? {}) as { userId?: string; repair?: boolean };
    if (!body.userId) return reply.code(400).send({ error: "userId is required." });
    try {
      const report = await doctor(body.userId, { repair: Boolean(body.repair) });
      return report;
    } catch (err) {
      if (err instanceof WorkspaceError) return reply.code(err.status).send({ error: err.message, code: err.code });
      throw err;
    }
  });

  app.post("/internal/workspace/wake", async (request, reply) => {
    if (!requireInternalSecret(request.headers["x-devspace-gateway-secret"])) {
      return reply.code(401).send({ error: "Internal authentication is required." });
    }
    const body = (request.body ?? {}) as { userId?: string };
    if (!body.userId) return reply.code(400).send({ error: "userId is required." });
    try {
      const result = await simulateWake(body.userId);
      recordWake(result.wakeMs);
      await upsertWorkspace(pool, { userId: body.userId, sleepState: "awake", lastWakeMs: Math.round(result.wakeMs) });
      return result;
    } catch (err) {
      if (err instanceof WorkspaceError) return reply.code(err.status).send({ error: err.message, code: err.code });
      throw err;
    }
  });

  app.post("/v1/admin/users/:id/workspace/doctor", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "devbox.manage");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { repair?: boolean };
    try {
      const report = await doctor(id, { repair: body.repair !== false });
      return { ok: report.ok, repaired: report.repaired, issues: report.issues.map((issue) => issue.detail), projects: report.projects };
    } catch (err) {
      if (err instanceof WorkspaceError) return reply.code(err.status).send({ error: err.message, code: err.code });
      throw err;
    }
  });

  // Signed-in user wakes their own workspace (scale from zero). The UI shows wake progress while this runs.
  app.post("/v1/workspace/wake", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
    if (!user) return;
    try {
      const result = await simulateWake(user.id);
      recordWake(result.wakeMs);
      await upsertWorkspace(pool, { userId: user.id, sleepState: "awake", lastWakeMs: Math.round(result.wakeMs) });
      return { sleepState: "awake", wakeMs: Math.round(result.wakeMs) };
    } catch (err) {
      if (err instanceof WorkspaceError) return reply.code(err.status).send({ error: err.message, code: err.code });
      throw err;
    }
  });

  app.get("/v1/workspace", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
    if (!user) return;
    const report = await doctor(user.id, { repair: false });
    const row = await getWorkspace(pool, user.id);
    return {
      sleepState: row?.sleep_state ?? "sleeping",
      lastWakeMs: row?.last_wake_ms ?? null,
      quotaBytes: row ? Number(row.quota_bytes) : null,
      layout: report,
    };
  });
}
