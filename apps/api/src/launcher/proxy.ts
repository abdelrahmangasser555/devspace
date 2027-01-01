import http from "node:http";
import https from "node:https";
import type { Duplex } from "node:stream";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { normalizeLauncherAppId } from "@devspace/contracts";
import { rewriteLauncherVhostUrl } from "./apps.js";
import type { AppContext } from "../context.js";
import { loadBearerSessionUser, loadSessionUser, requireUser } from "../session.js";
import { admitLauncher } from "./rate-limit.js";
import { getLauncherRuntime, touchRuntime } from "./supervisor.js";

const USER_OPTS = { requireDevbox: true, allowBearer: true } as const;
const HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
]);
const WS_KEEP = new Set([
  "upgrade",
  "connection",
  "sec-websocket-key",
  "sec-websocket-version",
  "sec-websocket-protocol",
  "sec-websocket-extensions",
  "sec-websocket-accept",
]);

function targetPath(appId: string, url: string): { pathname: string; search: string } {
  const prefix = `/v1/launcher/apps/${appId}/proxy`;
  const parsed = new URL(url, "http://127.0.0.1");
  let rest = parsed.pathname.slice(prefix.length);
  if (!rest.startsWith("/")) rest = `/${rest}`;
  return { pathname: rest || "/", search: parsed.search };
}

function filterCookies(cookie: string): string {
  return cookie
    .split(";")
    .map((part) => part.trim())
    .filter((part) => {
      const name = part.split("=")[0]?.trim() ?? "";
      return name && !name.startsWith("better-auth.");
    })
    .join("; ");
}

function copyReqHeaders(request: FastifyRequest, opts: { websocket?: boolean } = {}): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(request.headers)) {
    if (!value) continue;
    const lower = key.toLowerCase();
    if (lower === "host" || lower === "content-length") continue;
    if (!opts.websocket && HOP.has(lower) && !WS_KEEP.has(lower)) continue;
    if (opts.websocket && HOP.has(lower) && !WS_KEEP.has(lower)) continue;
    if (!opts.websocket && lower === "upgrade") continue;
    if (!opts.websocket && lower === "connection") continue;
    if (lower === "cookie") {
      const filtered = filterCookies(Array.isArray(value) ? value.join("; ") : String(value));
      if (filtered) headers.cookie = filtered;
      continue;
    }
    headers[key] = Array.isArray(value) ? value.join(",") : String(value);
  }
  if (opts.websocket) {
    headers.connection = "Upgrade";
    headers.upgrade = "websocket";
  }
  return headers;
}

function isWebSocketUpgrade(request: FastifyRequest): boolean {
  const upgrade = String(request.headers.upgrade ?? "").toLowerCase();
  const connection = String(request.headers.connection ?? "").toLowerCase();
  return upgrade === "websocket" && connection.includes("upgrade");
}

const handlingSockets = new WeakSet<Duplex>();

function writeSocketHttp(socket: Duplex, status: number, body: unknown): void {
  if (socket.destroyed) return;
  const payload = JSON.stringify(body);
  socket.write(
    `HTTP/1.1 ${status} ${status === 401 ? "Unauthorized" : status === 503 ? "Service Unavailable" : "Error"}\r\n` +
      "content-type: application/json\r\n" +
      `content-length: ${Buffer.byteLength(payload)}\r\n` +
      "connection: close\r\n\r\n" +
      payload,
  );
  socket.end();
}

function proxyWebSocketSocket(
  clientSocket: Duplex,
  headersIn: http.IncomingHttpHeaders,
  upstream: URL,
  head?: Buffer,
): void {
  if (typeof clientSocket.pause === "function") clientSocket.pause();
  const lib = upstream.protocol === "https:" ? https : http;
  const fakeReq = { headers: headersIn } as FastifyRequest;
  const headers = copyReqHeaders(fakeReq, { websocket: true });
  headers.host = upstream.host;
  const upReq = lib.request({
    protocol: upstream.protocol,
    hostname: upstream.hostname,
    port: upstream.port,
    path: `${upstream.pathname}${upstream.search}`,
    method: "GET",
    headers,
    timeout: 15_000,
  });
  const fail = (status: number, body: unknown) => writeSocketHttp(clientSocket, status, body);
  upReq.on("upgrade", (upRes, upSocket, upHead) => {
    upReq.setTimeout(0);
    const close = () => {
      upSocket.destroy();
      clientSocket.destroy();
    };
    upSocket.on("data", (buf) => {
      if (!clientSocket.destroyed) clientSocket.write(buf);
    });
    clientSocket.on("data", (buf) => {
      if (!upSocket.destroyed) upSocket.write(buf);
    });
    upSocket.on("error", close);
    clientSocket.on("error", close);
    upSocket.on("end", close);
    clientSocket.on("end", close);
    upSocket.on("close", () => clientSocket.destroy());
    clientSocket.on("close", () => upSocket.destroy());
    const lines = ["HTTP/1.1 101 Switching Protocols"];
    for (const [key, value] of Object.entries(upRes.headers)) {
      if (!value) continue;
      const lower = key.toLowerCase();
      if (lower === "content-length" || lower === "transfer-encoding") continue;
      if (Array.isArray(value)) {
        for (const item of value) lines.push(`${key}: ${item}`);
      } else {
        lines.push(`${key}: ${value}`);
      }
    }
    clientSocket.write(`${lines.join("\r\n")}\r\n\r\n`);
    if (head?.length) upSocket.write(head);
    if (upHead?.length) clientSocket.write(upHead);
    if (typeof upSocket.resume === "function") upSocket.resume();
    if (typeof clientSocket.resume === "function") clientSocket.resume();
  });
  upReq.on("timeout", () => {
    upReq.destroy();
    fail(504, { error: "Upstream timed out.", code: "unready" });
  });
  upReq.on("error", () => {
    fail(502, { error: "Upstream unreachable.", code: "unready" });
  });
  upReq.on("response", (upRes) => {
    fail(upRes.statusCode && upRes.statusCode !== 101 ? upRes.statusCode : 502, {
      error: "WebSocket upgrade failed.",
      code: "unready",
    });
    upRes.resume();
  });
  upReq.end();
}

function proxyWebSocket(request: FastifyRequest, reply: FastifyReply, upstream: URL): void {
  reply.hijack();
  const clientSocket = request.raw.socket;
  if (handlingSockets.has(clientSocket)) return;
  handlingSockets.add(clientSocket);
  proxyWebSocketSocket(clientSocket, request.headers, upstream);
}

export function registerLauncherProxy({ app, pool, auth }: AppContext) {
  const handler = async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await requireUser(auth, pool, request, reply, USER_OPTS);
    if (!user) return;
    if (admitLauncher(user.id, "read") !== "ok") {
      return reply.code(429).send({ error: "Rate limit exceeded.", code: "rate_limited" });
    }
    const appIdRaw = (request.params as { appId: string }).appId;
    const appId = normalizeLauncherAppId(appIdRaw);
    if (!appId) {
      return reply.code(404).send({ error: "Unknown launcher app.", code: "not_found" });
    }
    const rt = getLauncherRuntime(user.id, appId);
    if (!rt?.probeOrigin || (rt.state !== "ready" && rt.state !== "starting")) {
      return reply.code(503).send({ error: "App is not running.", code: "unready" });
    }
    touchRuntime(user.id, appId);
    const { pathname, search } = targetPath(appId, request.url);
    let upstream: URL;
    try {
      upstream = new URL(pathname + search, rt.probeOrigin.endsWith("/") ? rt.probeOrigin : `${rt.probeOrigin}/`);
    } catch {
      return reply.code(502).send({ error: "Invalid upstream origin.", code: "unready" });
    }
    if (upstream.protocol !== "http:" && upstream.protocol !== "https:") {
      return reply.code(502).send({ error: "Invalid upstream origin.", code: "unready" });
    }

    if (isWebSocketUpgrade(request)) {
      if (handlingSockets.has(request.raw.socket)) {
        reply.hijack();
        return;
      }
      proxyWebSocket(request, reply, upstream);
      return;
    }

    const lib = upstream.protocol === "https:" ? https : http;
    const headers = copyReqHeaders(request);
    headers.host = upstream.host;
    const payload = (() => {
      if (request.method === "GET" || request.method === "HEAD") return undefined;
      const body = request.body;
      if (Buffer.isBuffer(body) || typeof body === "string") return body;
      if (body) return JSON.stringify(body);
      return undefined;
    })();

    const upRes = await new Promise<http.IncomingMessage>((resolve, reject) => {
      const upReq = lib.request(
        {
          protocol: upstream.protocol,
          hostname: upstream.hostname,
          port: upstream.port,
          path: `${upstream.pathname}${upstream.search}`,
          method: request.method,
          headers,
          timeout: 15_000,
        },
        resolve,
      );
      upReq.on("timeout", () => {
        upReq.destroy();
        reject(Object.assign(new Error("Upstream timed out."), { statusCode: 504 }));
      });
      upReq.on("error", () => {
        reject(Object.assign(new Error("Upstream unreachable."), { statusCode: 502 }));
      });
      upReq.end(payload);
    }).catch((err: Error & { statusCode?: number }) => {
      const status = err.statusCode === 504 ? 504 : 502;
      const code = status === 504 ? "Upstream timed out." : "Upstream unreachable.";
      return reply.code(status).send({ error: code, code: "unready" });
    });
    if (!upRes || reply.sent) return;
    const chunks: Buffer[] = [];
    for await (const chunk of upRes) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    for (const [key, value] of Object.entries(upRes.headers)) {
      const lower = key.toLowerCase();
      if (!value || HOP.has(lower) || lower === "content-length") continue;
      reply.header(key, value);
    }
    const status = upRes.statusCode && upRes.statusCode !== 101 ? upRes.statusCode : 502;
    return reply.code(status).send(Buffer.concat(chunks));
  };

  const plugin = async (scope: FastifyInstance) => {
    scope.addContentTypeParser("*", { parseAs: "buffer" }, (_req, body, done) => {
      done(null, body);
    });
    const methods = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
    scope.route({ method: [...methods], url: "/v1/launcher/apps/:appId/proxy", handler });
    scope.route({ method: [...methods], url: "/v1/launcher/apps/:appId/proxy/*", handler });
  };

  void app.register(plugin);

  const attachedServers = new WeakSet<object>();
  const attachUpgrade = () => {
    const server = app.server;
    if (!server || attachedServers.has(server)) return;
    attachedServers.add(server);
    server.on("upgrade", (req, socket, head) => {
      const url = rewriteLauncherVhostUrl(req.headers.host, req.url ?? "/");
      const match = url.match(/^\/v1\/launcher\/apps\/([^/?]+)\/proxy/);
      if (!match) return;
      if (handlingSockets.has(socket)) return;
      handlingSockets.add(socket);
      if (typeof socket.resume === "function") socket.resume();
      void (async () => {
        const fakeReq = { headers: req.headers } as FastifyRequest;
        const user =
          (await loadSessionUser(auth, pool, fakeReq)) ?? (await loadBearerSessionUser(pool, fakeReq));
        if (!user || user.disabled || !user.devboxEnabled) {
          writeSocketHttp(socket, 401, { error: "Sign in required." });
          return;
        }
        if (admitLauncher(user.id, "read") !== "ok") {
          writeSocketHttp(socket, 429, { error: "Rate limit exceeded.", code: "rate_limited" });
          return;
        }
        const appId = normalizeLauncherAppId(decodeURIComponent(match[1] ?? ""));
        if (!appId) {
          writeSocketHttp(socket, 404, { error: "Unknown launcher app.", code: "not_found" });
          return;
        }
        const rt = getLauncherRuntime(user.id, appId);
        if (!rt?.probeOrigin || (rt.state !== "ready" && rt.state !== "starting")) {
          writeSocketHttp(socket, 503, { error: "App is not running.", code: "unready" });
          return;
        }
        touchRuntime(user.id, appId);
        const { pathname, search } = targetPath(appId, url);
        let upstream: URL;
        try {
          upstream = new URL(
            pathname + search,
            rt.probeOrigin.endsWith("/") ? rt.probeOrigin : `${rt.probeOrigin}/`,
          );
        } catch {
          writeSocketHttp(socket, 502, { error: "Invalid upstream origin.", code: "unready" });
          return;
        }
        proxyWebSocketSocket(socket, req.headers, upstream, head);
      })().catch(() => {
        writeSocketHttp(socket, 502, { error: "Upstream unreachable.", code: "unready" });
      });
    });
  };
  attachUpgrade();
  app.addHook("onReady", attachUpgrade);
  app.addHook("onListen", attachUpgrade);
}
