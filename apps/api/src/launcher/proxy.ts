import http from "node:http";
import https from "node:https";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { normalizeLauncherAppId } from "@devspace/contracts";
import type { AppContext } from "../context.js";
import { requireUser } from "../session.js";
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

function targetPath(appId: string, url: string): { pathname: string; search: string } {
  const prefix = `/v1/launcher/apps/${appId}/proxy`;
  const parsed = new URL(url, "http://127.0.0.1");
  let rest = parsed.pathname.slice(prefix.length);
  if (!rest.startsWith("/")) rest = `/${rest}`;
  if (rest === "/") {
    // keep as /
  }
  return { pathname: rest || "/", search: parsed.search };
}

function copyReqHeaders(request: FastifyRequest): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(request.headers)) {
    if (!value || HOP.has(key.toLowerCase())) continue;
    if (key.toLowerCase() === "cookie") continue;
    headers[key] = Array.isArray(value) ? value.join(",") : String(value);
  }
  return headers;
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

    reply.hijack();
    const lib = upstream.protocol === "https:" ? https : http;
    const headers = copyReqHeaders(request);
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
      (upRes) => {
        const outHeaders: Record<string, string | number | string[]> = {};
        for (const [key, value] of Object.entries(upRes.headers)) {
          if (!value || HOP.has(key.toLowerCase())) continue;
          outHeaders[key] = value;
        }
        reply.raw.writeHead(upRes.statusCode ?? 502, outHeaders);
        upRes.pipe(reply.raw);
      },
    );
    upReq.on("timeout", () => {
      upReq.destroy();
      if (!reply.raw.headersSent) {
        reply.raw.writeHead(504, { "content-type": "application/json" });
        reply.raw.end(JSON.stringify({ error: "Upstream timed out.", code: "unready" }));
      } else {
        reply.raw.destroy();
      }
    });
    upReq.on("error", () => {
      if (!reply.raw.headersSent) {
        reply.raw.writeHead(502, { "content-type": "application/json" });
        reply.raw.end(JSON.stringify({ error: "Upstream unreachable.", code: "unready" }));
      } else {
        reply.raw.destroy();
      }
    });
    if (request.method === "GET" || request.method === "HEAD") {
      upReq.end();
      return;
    }
    const body = request.body;
    if (Buffer.isBuffer(body)) {
      upReq.end(body);
      return;
    }
    if (typeof body === "string") {
      upReq.end(body);
      return;
    }
    if (body) {
      upReq.end(JSON.stringify(body));
      return;
    }
    upReq.end();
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
}
