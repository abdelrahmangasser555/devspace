#!/usr/bin/env node
/**
 * Unstyled stand-in for G3 Code / Devsist. Used by the launcher in tests and
 * local/dev when the real binaries are not on PATH. Do not print tokens.
 */
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";

const port = Number(process.env.PORT ?? 0);
const host = process.env.HOST ?? "127.0.0.1";
const appId = process.env.DEVSPACE_APP_ID ?? "fixture";
const ancestors = [
  "http://127.0.0.1:1421",
  "http://localhost:1421",
  "http://127.0.0.1:1420",
  "http://localhost:1420",
  ...(process.env.DEVELOPER_ORIGIN ? [process.env.DEVELOPER_ORIGIN] : []),
  ...(process.env.ADMIN_ORIGIN ? [process.env.ADMIN_ORIGIN] : []),
];
const csp = `default-src 'self'; frame-ancestors 'self' ${ancestors.join(" ")}`;

let lastOpen = null;
let readyAt = Date.now();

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

const html = `<!doctype html>
<html lang="en-GB">
<meta charset="utf-8">
<title>${appId} fixture</title>
<body>
<main>
  <h1>${appId}</h1>
  <p>unstyled launcher fixture</p>
  <p id="open"></p>
</main>
</body>
</html>`;

const server = createServer((req, res) => {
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
  if (req.method === "GET" && url.pathname === "/open") {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ open: lastOpen }));
    return;
  }
  if (req.method === "POST" && url.pathname === "/open") {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 16_384) req.destroy();
    });
    req.on("end", () => {
      try {
        lastOpen = JSON.parse(raw || "{}");
      } catch {
        lastOpen = { raw: redact(raw) };
      }
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ accepted: true }));
    });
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
    res.end(html);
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
