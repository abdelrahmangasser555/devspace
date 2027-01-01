import { hashToken, mintDevspaceToken, newId } from "@devspace/db";
import {
  normalizeLauncherAppId,
  type LauncherAppId,
  type LauncherOpenRequest,
  type LauncherStartRequest,
} from "@devspace/contracts";
import type { AppContext } from "../context.js";
import { requireUser } from "../session.js";
import { env } from "../env.js";
import { aiProxyUrl, assertWorkspaceVirtualPath, brainDirVirtual, mcpGatewayUrl, skillsDirVirtual } from "../launcher/paths.js";
import { admitLauncher, releaseLauncherStart } from "../launcher/rate-limit.js";
import { consumeHandoff } from "../launcher/store.js";
import { subscribeLauncherEvents } from "../launcher/events.js";
import { LauncherError } from "../launcher/error.js";
import {
  listApps,
  metricsApp,
  openApp,
  reconcileLauncherFromCluster,
  resolveG3McpTargetByToken,
  runtimeLogs,
  setLauncherPool,
  startApp,
  statusApp,
  stopApp,
  stopLauncherSupervisor,
  touchRuntime,
} from "../launcher/supervisor.js";
import { issueHandoff } from "../launcher/handoff.js";
import { frameAncestors } from "../launcher/apps.js";
import { tryRegisterLauncherK8sApplicator } from "../launcher/k8s-applicator.js";
import { registerLauncherProxy } from "../launcher/proxy.js";

const USER_OPTS = { requireDevbox: true, allowBearer: true } as const;

function launcherError(reply: { code: (n: number) => { send: (b: unknown) => unknown } }, err: unknown) {
  if (err instanceof LauncherError) {
    return reply.code(err.status).send({ error: err.message, code: err.code });
  }
  throw err;
}

function parseAppId(raw: string): LauncherAppId {
  const id = normalizeLauncherAppId(raw);
  if (!id) throw new LauncherError("not_found", "Unknown launcher app.", 404);
  return id;
}

function parseOpen(body: unknown): LauncherOpenRequest | undefined {
  if (!body || typeof body !== "object" || Array.isArray(body)) return undefined;
  const rec = body as Record<string, unknown>;
  const open = (rec.open as Record<string, unknown> | undefined) ?? rec;
  const kind = open.kind;
  if (kind === "chat") {
    const chatId = String(open.chatId ?? "").trim();
    if (!chatId) throw new LauncherError("invalid_path", "chatId is required.", 400);
    return { kind: "chat", chatId };
  }
  if (kind === "folder" || kind === "file" || kind === "project") {
    const pathName = String(open.path ?? "").trim();
    if (!pathName) throw new LauncherError("invalid_path", "path is required.", 400);
    return { kind, path: pathName };
  }
  return undefined;
}

export function registerLauncherRoutes({ app, pool, auth }: AppContext) {
  setLauncherPool(pool);
  tryRegisterLauncherK8sApplicator();
  registerLauncherProxy({ app, pool, auth });
  app.addHook("onReady", async () => {
    await reconcileLauncherFromCluster();
  });
  app.addHook("onClose", async () => {
    stopLauncherSupervisor();
  });

  app.get("/v1/launcher/apps", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitLauncher(user.id, "read") !== "ok") {
      return reply.code(429).send({ error: "Rate limit exceeded.", code: "rate_limited" });
    }
    return { apps: await listApps(user.id) };
  });

  app.get("/v1/launcher/apps/:appId", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitLauncher(user.id, "read") !== "ok") {
      return reply.code(429).send({ error: "Rate limit exceeded.", code: "rate_limited" });
    }
    try {
      const appId = parseAppId((request.params as { appId: string }).appId);
      const touch = (request.query as { touch?: string }).touch === "1";
      if (touch) touchRuntime(user.id, appId);
      return { app: await statusApp(user.id, appId) };
    } catch (err) {
      return launcherError(reply, err);
    }
  });

  app.post("/v1/launcher/apps/:appId/start", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const admitted = admitLauncher(user.id, "start");
    if (admitted !== "ok") {
      return reply.code(429).send({ error: "Rate limit exceeded.", code: "rate_limited" });
    }
    try {
      const appId = parseAppId((request.params as { appId: string }).appId);
      const body = (request.body ?? {}) as LauncherStartRequest;
      let open = parseOpen(body);
      if (open && open.kind !== "chat") {
        open = { ...open, path: assertWorkspaceVirtualPath(user.id, open.path).virtual };
      }
      const result = await startApp(user.id, user.name, appId, { open, retry: Boolean(body.retry) });
      return result;
    } catch (err) {
      return launcherError(reply, err);
    } finally {
      releaseLauncherStart();
    }
  });

  app.post("/v1/launcher/apps/:appId/stop", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const admitted = admitLauncher(user.id, "start");
    if (admitted !== "ok") {
      return reply.code(429).send({ error: "Rate limit exceeded.", code: "rate_limited" });
    }
    try {
      const appId = parseAppId((request.params as { appId: string }).appId);
      return { app: await stopApp(user.id, appId) };
    } catch (err) {
      return launcherError(reply, err);
    } finally {
      releaseLauncherStart();
    }
  });

  app.post("/v1/launcher/apps/:appId/touch", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitLauncher(user.id, "read") !== "ok") {
      return reply.code(429).send({ error: "Rate limit exceeded.", code: "rate_limited" });
    }
    try {
      const appId = parseAppId((request.params as { appId: string }).appId);
      touchRuntime(user.id, appId);
      return { app: await statusApp(user.id, appId) };
    } catch (err) {
      return launcherError(reply, err);
    }
  });

  app.post("/v1/launcher/apps/:appId/open", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const admitted = admitLauncher(user.id, "start");
    if (admitted !== "ok") {
      return reply.code(429).send({ error: "Rate limit exceeded.", code: "rate_limited" });
    }
    try {
      const appId = parseAppId((request.params as { appId: string }).appId);
      const open = parseOpen(request.body);
      if (!open) throw new LauncherError("invalid_path", "open payload is required.", 400);
      if (open.kind !== "chat") {
        open.path = assertWorkspaceVirtualPath(user.id, open.path).virtual;
      } else if (appId !== "openbot") {
        throw new LauncherError("invalid_path", "Chat deep links are for Devsist.", 400);
      }
      if (open.kind !== "chat" && appId !== "g3-code") {
        throw new LauncherError("invalid_path", "Folder/file deep links are for G3 Code.", 400);
      }
      const appStatus = await openApp(user.id, appId, open);
      return { app: appStatus, accepted: true as const };
    } catch (err) {
      return launcherError(reply, err);
    } finally {
      releaseLauncherStart();
    }
  });

  app.post("/v1/launcher/apps/:appId/handoff", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    const admitted = admitLauncher(user.id, "start");
    if (admitted !== "ok") {
      return reply.code(429).send({ error: "Rate limit exceeded.", code: "rate_limited" });
    }
    try {
      const appId = parseAppId((request.params as { appId: string }).appId);
      const status = await statusApp(user.id, appId);
      if (!status.ready || !status.sessionId || !status.origin) {
        throw new LauncherError("unready", "App is not running.", 503);
      }
      const handoff = await issueHandoff(pool, {
        sessionId: status.sessionId,
        userId: user.id,
        appId,
        origin: status.origin,
        embedUrl: status.embedUrl ?? `${status.origin}/`,
      });
      return { handoff };
    } catch (err) {
      return launcherError(reply, err);
    } finally {
      releaseLauncherStart();
    }
  });

  app.get("/v1/launcher/apps/:appId/health", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitLauncher(user.id, "read") !== "ok") {
      return reply.code(429).send({ error: "Rate limit exceeded.", code: "rate_limited" });
    }
    try {
      const appId = parseAppId((request.params as { appId: string }).appId);
      const status = await statusApp(user.id, appId);
      return { ok: status.ready, ready: status.ready, origin: status.origin };
    } catch (err) {
      return launcherError(reply, err);
    }
  });

  app.get("/v1/launcher/apps/:appId/logs", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitLauncher(user.id, "read") !== "ok") {
      return reply.code(429).send({ error: "Rate limit exceeded.", code: "rate_limited" });
    }
    try {
      const appId = parseAppId((request.params as { appId: string }).appId);
      const lines = Number((request.query as { lines?: string }).lines ?? 100);
      return { lines: runtimeLogs(user.id, appId, Number.isFinite(lines) ? lines : 100) };
    } catch (err) {
      return launcherError(reply, err);
    }
  });

  app.get("/v1/launcher/apps/:appId/metrics", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitLauncher(user.id, "read") !== "ok") {
      return reply.code(429).send({ error: "Rate limit exceeded.", code: "rate_limited" });
    }
    try {
      const appId = parseAppId((request.params as { appId: string }).appId);
      return await metricsApp(user.id, appId);
    } catch (err) {
      return launcherError(reply, err);
    }
  });

  app.get("/v1/launcher/apps/:appId/events", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitLauncher(user.id, "read") !== "ok") {
      return reply.code(429).send({ error: "Rate limit exceeded.", code: "rate_limited" });
    }
    let appId: LauncherAppId;
    try {
      appId = parseAppId((request.params as { appId: string }).appId);
    } catch (err) {
      return launcherError(reply, err);
    }
    reply.hijack();
    const origin = request.headers.origin;
    const allowed = origin && frameAncestors().includes(origin);
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      ...(allowed ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Credentials": "true" } : {}),
    });
    const send = (data: unknown) => {
      reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
    };
    const first = await statusApp(user.id, appId);
    send(first);
    const unsub = subscribeLauncherEvents(user.id, appId, (status) => send(status));
    const heartbeat = setInterval(() => {
      reply.raw.write(": ping\n\n");
    }, 15_000);
    const close = () => {
      clearInterval(heartbeat);
      unsub();
      if (!reply.raw.destroyed) reply.raw.end();
    };
    request.raw.on("close", close);
    request.raw.on("aborted", close);
  });

  app.post("/internal/launcher/handoff/consume", async (request, reply) => {
    const body = (request.body ?? {}) as { ticket?: string };
    const header = request.headers.authorization;
    const bearer = typeof header === "string" && header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    const ticket = (body.ticket ?? bearer).trim();
    if (!ticket) return reply.code(401).send({ error: "Handoff ticket required.", code: "handoff_expired" });
    if (!ticket.startsWith("dsh_")) {
      return reply.code(401).send({ error: "Invalid handoff ticket.", code: "handoff_expired" });
    }
    const result = await consumeHandoff(pool, hashToken(ticket));
    if (result.status === "missing" || result.status === "expired") {
      return reply.code(401).send({ error: "Handoff ticket expired.", code: "handoff_expired" });
    }
    if (result.status === "consumed") {
      return reply.code(401).send({ error: "Handoff ticket already used.", code: "handoff_consumed" });
    }
    const row = result.row;
    let appToken: string | undefined;
    if (row.app_id === "g3-code" || row.app_id === "openbot") {
      try {
        await pool.query(
          `UPDATE devspace_tokens SET revoked_at = now() WHERE user_id = $1 AND app_id = $2 AND revoked_at IS NULL`,
          [row.user_id, row.app_id],
        );
        const minted = mintDevspaceToken();
        await pool.query(
          `INSERT INTO devspace_tokens (id, user_id, name, token_prefix, token_hash, app_id)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [newId("tok"), row.user_id, `${row.app_id}-launcher`, minted.prefix, minted.hash, row.app_id],
        );
        appToken = minted.token;
      } catch {
        // Non-fatal in minimal test schemas without devspace_tokens.app_id
      }
    }
    return {
      userId: row.user_id,
      appId: row.app_id,
      sessionId: row.session_id,
      origin: row.origin,
      env: {
        ...(appToken ? { DEVSPACE_TOKEN: appToken } : {}),
        ...(await handoffUserEnv(pool, row.user_id)),
        DEVSPACE_WORKSPACE_ROOT: "/workspaces",
        DEVSPACE_SKILLS_DIR: skillsDirVirtual(),
        DEVSPACE_BRAIN_DIR: brainDirVirtual(),
        DEVSPACE_MCP_GATEWAY_URL: mcpGatewayUrl(),
        DEVSPACE_AI_PROXY_URL: aiProxyUrl(),
        DEVSPACE_BETTER_AUTH_URL: env.authUrl,
      },
    };
  });

  const extractBearer = (header: string | undefined): string => {
    const match = /^Bearer\s+(.+)$/i.exec(header?.trim() ?? "");
    return match?.[1]?.trim() ?? "";
  };

  app.post("/v1/devbox/apps/g3-code/wake", async (request, reply) => {
    const target = resolveG3McpTargetByToken(extractBearer(request.headers.authorization));
    if (!target) return reply.code(401).send({ error: "Unauthorized.", code: "unauthorized" });
    try {
      const started = await startApp(target.userId, target.userName, "g3-code");
      return { ok: true, ready: started.app.ready, state: started.app.state };
    } catch (err) {
      return launcherError(reply, err);
    }
  });

  app.route({
    method: ["POST", "DELETE"],
    url: "/v1/devbox/apps/g3-code/mcp",
    handler: async (request, reply) => {
      const target = resolveG3McpTargetByToken(extractBearer(request.headers.authorization));
      if (!target) return reply.code(401).send({ error: "Unauthorized.", code: "unauthorized" });
      if (!target.mcpOrigin) {
        return reply.code(503).send({ error: "G3 Code is not running.", code: "g3_not_running" });
      }
      touchRuntime(target.userId, "g3-code");
      const headers: Record<string, string> = {
        authorization: `Bearer ${target.mcpToken}`,
        accept: String(request.headers.accept ?? "application/json, text/event-stream"),
      };
      if (request.headers["content-type"]) headers["content-type"] = String(request.headers["content-type"]);
      if (request.headers["mcp-session-id"]) headers["mcp-session-id"] = String(request.headers["mcp-session-id"]);
      if (request.headers["mcp-protocol-version"]) {
        headers["mcp-protocol-version"] = String(request.headers["mcp-protocol-version"]);
      }
      const upstream = await fetch(`${target.mcpOrigin}/mcp`, {
        method: request.method,
        headers,
        ...(request.method === "POST" ? { body: JSON.stringify(request.body ?? {}) } : {}),
        signal: AbortSignal.timeout(30_000),
      });
      const text = await upstream.text();
      const sessionId = upstream.headers.get("mcp-session-id");
      if (sessionId) reply.header("mcp-session-id", sessionId);
      const contentType = upstream.headers.get("content-type");
      if (contentType && text.length > 0) reply.header("content-type", contentType);
      return reply.code(upstream.status).send(text.length > 0 ? text : undefined);
    },
  });

}

/** Display name and email handed to the launched app so it shows the person, not the raw user id. */
async function handoffUserEnv(pool: AppContext["pool"], userId: string): Promise<Record<string, string>> {
  try {
    const result = await pool.query<{ name: string | null; email: string | null }>(
      `SELECT name, email FROM "user" WHERE id = $1`,
      [userId],
    );
    const name = result.rows[0]?.name?.trim() ?? "";
    const email = result.rows[0]?.email?.trim() ?? "";
    const display = name || email;
    return {
      ...(display ? { DEVSPACE_USER_NAME: display } : {}),
      ...(email ? { DEVSPACE_USER_EMAIL: email } : {}),
    };
  } catch {
    return {};
  }
}
