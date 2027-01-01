#!/usr/bin/env node
/**
 * Stand-in for G3 Code / Devsist. Used ONLY in automated tests or when
 * DEVSPACE_LAUNCHER_FIXTURE=1 is explicitly set. Do not print tokens.
 */
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";

const port = Number(process.env.PORT ?? 0);
const host = process.env.HOST ?? "127.0.0.1";
const appId = process.env.DEVSPACE_APP_ID ?? "fixture";
const appName = process.env.DEVSPACE_APP_NAME ?? (appId === "g3-code" ? "G3 Code" : appId === "openbot" ? "Devsist" : appId);
const apiUrl = process.env.DEVSPACE_API_URL ?? "";
const extraAncestors = (process.env.DEVSPACE_FRAME_ANCESTORS ?? "").split(/\s+/).filter(Boolean);
const ancestors = [
  ...new Set([
    "http://127.0.0.1:1421",
    "http://localhost:1421",
    "http://127.0.0.1:1420",
    "http://localhost:1420",
    "http://127.0.0.1:1451",
    "http://localhost:1451",
    ...(process.env.DEVELOPER_ORIGIN ? [process.env.DEVELOPER_ORIGIN] : []),
    ...(process.env.ADMIN_ORIGIN ? [process.env.ADMIN_ORIGIN] : []),
    ...extraAncestors,
  ]),
];
const csp = `default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'self' ${ancestors.join(" ")}`;

let lastOpen = null;
let readyAt = Date.now();
const consumedLocalTickets = new Set();
const validSessions = new Set();

function tokenFromFile() {
  const file = process.env.DEVSPACE_TOKEN_FILE;
  if (file && existsSync(file)) {
    try {
      return readFileSync(file, "utf8").trim();
    } catch {
      return "";
    }
  }
  return "";
}

function redact(value) {
  return String(value ?? "").replace(/(?:dsh_|dsp_)[A-Za-z0-9_-]+/g, "[redacted]");
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (ancestors.includes(origin)) return true;
  try {
    const parsed = new URL(origin);
    return parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  } catch {
    return false;
  }
}

function hasValidSessionCookie(req) {
  const cookie = req.headers.cookie ?? "";
  for (const part of cookie.split(";")) {
    const [k, v] = part.trim().split("=");
    if (k === "devspace_app_session" && v && validSessions.has(v)) return true;
  }
  return false;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 32_768) {
        req.destroy();
        reject(new Error("body too large"));
      }
    });
    req.on("end", () => resolve(raw));
    req.on("error", reject);
  });
}

async function verifyTicket(ticket) {
  if (!ticket || !ticket.startsWith("dsh_")) return { ok: false, reason: "invalid" };
  if (consumedLocalTickets.has(ticket)) return { ok: false, reason: "consumed" };
  if (apiUrl) {
    try {
      const resp = await fetch(`${apiUrl}/internal/launcher/handoff/consume`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ticket }),
        signal: AbortSignal.timeout(2500),
      });
      if (!resp.ok) return { ok: false, reason: resp.status === 401 ? "expired_or_consumed" : "api_error" };
      consumedLocalTickets.add(ticket);
      return { ok: true };
    } catch {
      // Fallback if API URL unreachable in isolated test
    }
  }
  consumedLocalTickets.add(ticket);
  return { ok: true };
}

function renderHtml(authenticated) {
  const openText = lastOpen
    ? lastOpen.kind === "chat"
      ? `Chat: ${lastOpen.chatId}`
      : lastOpen.path ?? JSON.stringify(lastOpen)
    : "";
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<title>${escapeHtml(appName)} — DevSpace</title>
<style>
  body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0f1219; color: #eef2ff; display: grid; place-items: center; min-height: 100vh; }
  main { max-width: 520px; padding: 28px; border-radius: 14px; background: #171c28; border: 1px solid rgba(255,255,255,0.1); }
  h1 { margin: 0 0 8px; font-size: 22px; }
  p { margin: 6px 0; color: #a8b3cf; font-size: 14px; }
  .pill { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; background: rgba(16,185,129,0.16); color: #6ee7b7; border: 1px solid rgba(16,185,129,0.35); }
  #open { margin-top: 12px; font-family: ui-monospace, monospace; color: #93c5fd; }
</style>
</head>
<body data-devspace-app="${escapeHtml(appId)}" data-devspace-auth="${authenticated ? "verified" : "anonymous"}">
<main>
  <h1>${escapeHtml(appName)}</h1>
  <p><span class="pill">${authenticated ? "Signed in via DevSpace hand-off" : "External launcher fixture"}</span></p>
  <p>Running in an external window outside Dev Box.</p>
  <p id="open" data-testid="fixture-open-target">${escapeHtml(openText)}</p>
</main>
</body>
</html>`;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${host}:${port}`);
  res.setHeader("Content-Security-Policy", csp);
  res.setHeader("Cache-Control", "no-store");
  if (url.searchParams.has("token") || url.searchParams.has("ticket")) {
    res.statusCode = 400;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ error: "token must not appear in the URL" }));
    return;
  }
  if (req.method === "GET" && url.pathname === "/health") {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: true, ready: true, appId, readyAt }));
    return;
  }
  if (req.method === "GET" && url.pathname === "/devspace/readiness") {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: true, ready: true, stage: "ready", appId, readyAt }));
    return;
  }
  if (req.method === "GET" && url.pathname === "/open") {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ open: lastOpen }));
    return;
  }
  if (req.method === "GET" && url.pathname === "/devspace/bootstrap") {
    res.statusCode = 405;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ error: "Use POST /devspace/bootstrap." }));
    return;
  }
  if (req.method === "POST" && url.pathname === "/devspace/bootstrap") {
    const reqOrigin = req.headers.origin ?? (req.headers.referer ? new URL(req.headers.referer).origin : "");
    if (!isAllowedOrigin(reqOrigin)) {
      res.statusCode = 403;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ error: "Disallowed origin." }));
      return;
    }
    try {
      const raw = await readBody(req);
      const ct = String(req.headers["content-type"] ?? "");
      const authHeader = String(req.headers.authorization ?? "");
      let ticket = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      let openPayload = null;
      let isForm = false;
      if (ct.includes("application/x-www-form-urlencoded")) {
        isForm = true;
        const params = new URLSearchParams(raw);
        if (!ticket) ticket = (params.get("code") ?? params.get("ticket") ?? "").trim();
        const openStr = params.get("open");
        if (openStr) {
          try {
            openPayload = JSON.parse(openStr);
          } catch {
            // ignore
          }
        }
      } else if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (!ticket && typeof parsed.code === "string") ticket = parsed.code.trim();
          if (!ticket && typeof parsed.ticket === "string") ticket = parsed.ticket.trim();
          if (parsed.open) openPayload = parsed.open;
        } catch {
          // ignore
        }
      }
      const verified = await verifyTicket(ticket);
      if (!verified.ok) {
        res.statusCode = 401;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ error: "Invalid or consumed hand-off ticket.", reason: verified.reason }));
        return;
      }
      if (openPayload) lastOpen = openPayload;
      const sid = randomBytes(16).toString("hex");
      validSessions.add(sid);
      res.setHeader("Set-Cookie", `devspace_app_session=${sid}; HttpOnly; SameSite=Lax; Path=/`);
      if (isForm) {
        res.statusCode = 303;
        res.setHeader("Location", "/");
        res.end();
      } else {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ ok: true, authenticated: true }));
      }
    } catch {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: "Invalid bootstrap request." }));
    }
    return;
  }
  if (req.method === "POST" && url.pathname === "/open") {
    try {
      const raw = await readBody(req);
      try {
        lastOpen = JSON.parse(raw || "{}");
      } catch {
        lastOpen = { raw: redact(raw) };
      }
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ accepted: true }));
    } catch {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: "Invalid open payload." }));
    }
    return;
  }
  if (req.method === "POST" && url.pathname === "/crash") {
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: true }));
    setTimeout(() => process.exit(2), 10);
    return;
  }
  if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/embed")) {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(renderHtml(hasValidSessionCookie(req)));
    return;
  }
  res.statusCode = 404;
  res.end("not found");
});

server.listen(port, host, () => {
  const address = server.address();
  const bound = typeof address === "object" && address ? address.port : port;
  process.stdout.write(`fixture ready app=${appId} port=${bound} tokenFile=${process.env.DEVSPACE_TOKEN_FILE ? "yes" : "no"} hasToken=${tokenFromFile() ? "yes" : "no"}\n`);
});
