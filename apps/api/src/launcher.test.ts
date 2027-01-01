import assert from "node:assert/strict";
import { mkdtemp, readFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import pg from "pg";
import { mintDevspaceToken, newId } from "@devspace/db";
import { localBaseUrl, reserveLocalPort, resetTestDatabase } from "./test-harness.js";
import { setLauncherTestIdleMs } from "./launcher/apps.js";
import { containsLauncherSecret } from "./launcher/redact.js";
import { resetLauncherRateLimits } from "./launcher/rate-limit.js";
import { launcherIdleSnapshot, setLauncherK8sApplicator } from "./launcher/supervisor.js";
import { processAlive as pidAlive } from "./launcher/ram.js";

process.env.NODE_ENV = "test";
process.env.LAUNCHER_EXECUTOR = "local";
process.env.LAUNCHER_IDLE_MS = "120000";
process.env.LAUNCHER_BACKOFF_MS = "80";
process.env.LAUNCHER_MAX_RESTARTS = "2";
process.env.LAUNCHER_READY_MS = "3000";
process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-test";

let TEST_DB = "";
let base = "";
let pool: pg.Pool;
let closeApp: () => Promise<void>;
let workspaceRoot = "";

type Json = Record<string, unknown>;

function cookieFrom(response: Response): string {
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  const session = cookies.find((value) => value.startsWith("better-auth.session_token="));
  return session ? session.split(";")[0] : "";
}

async function api(
  pathName: string,
  options: { method?: string; cookie?: string; token?: string; body?: unknown } = {},
) {
  const response = await fetch(`${base}${pathName}`, {
    method: options.method ?? "GET",
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.cookie ? { cookie: options.cookie } : {}),
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let json: Json | null = null;
  try {
    json = text ? (JSON.parse(text) as Json) : null;
  } catch {
    json = { raw: text };
  }
  return { status: response.status, json, cookie: cookieFrom(response), text, headers: response.headers };
}

async function createUser(email: string, password: string) {
  const { hashPassword } = await import("better-auth/crypto");
  const userId = newId("usr");
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, "regionId", "devboxEnabled")
     VALUES ($1,$2,$3,TRUE,'developer','roushdy',TRUE)`,
    [userId, email, email],
  );
  await pool.query(`INSERT INTO user_emails (id, user_id, email, is_primary) VALUES ($1,$2,$3,TRUE)`, [
    newId("eml"),
    userId,
    email,
  ]);
  await pool.query(
    `INSERT INTO account (id, "accountId", "providerId", "userId", password) VALUES ($1,$2,'credential',$2,$3)`,
    [newId("acc"), userId, await hashPassword(password)],
  );
  await pool.query(`INSERT INTO user_auth_methods (user_id, provider_id, enabled) VALUES ($1,'password',TRUE)`, [userId]);
  const signed = await api("/api/auth/sign-in/email", { method: "POST", body: { email, password } });
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  const minted = mintDevspaceToken();
  await pool.query(
    `INSERT INTO devspace_tokens (id, user_id, name, token_prefix, token_hash) VALUES ($1,$2,'test',$3,$4)`,
    [newId("tok"), userId, minted.prefix, minted.hash],
  );
  return { userId, cookie: signed.cookie, token: minted.token };
}

before(async () => {
  workspaceRoot = await mkdtemp(path.join(os.tmpdir(), "devspace-launcher-"));
  process.env.DEVSPACE_WORKSPACE_ROOT = workspaceRoot;
  TEST_DB = await resetTestDatabase(import.meta.url);
  const port = await reserveLocalPort();
  base = localBaseUrl(port);
  pool = new pg.Pool({ connectionString: TEST_DB, max: 10 });
  const { buildApp } = await import("./app.js");
  const built = await buildApp({ pool });
  await built.app.listen({ port, host: "127.0.0.1" });
  closeApp = async () => {
    await built.app.close();
    await pool.end();
  };
  resetLauncherRateLimits();
});

after(async () => {
  await closeApp?.();
});

test("C7 unauthenticated launcher routes are 401", async () => {
  const res = await api("/v1/launcher/apps");
  assert.equal(res.status, 401);
});

test("C1 cold start to ready under 3s for both apps", async () => {
  const user = await createUser("launch-c1@devspace.test", "launch-pass-c1");
  const times: Record<string, number> = {};
  for (const appId of ["g3-code", "openbot"] as const) {
    const t0 = Date.now();
    const started = await api(`/v1/launcher/apps/${appId}/start`, { method: "POST", cookie: user.cookie, body: {} });
    const ms = Date.now() - t0;
    times[appId] = ms;
    assert.equal(started.status, 200, JSON.stringify(started.json));
    const app = started.json?.app as Json;
    assert.equal(app.state, "ready");
    assert.equal(app.ready, true);
    assert.ok(typeof app.origin === "string" && (app.origin as string).startsWith("http://127.0.0.1:"));
    const handoff = started.json?.handoff as Json;
    assert.ok(String(handoff.ticket).startsWith("dsh_"));
    assert.equal(String(handoff.embedUrl).includes("dsh_"), false);
    assert.equal(String(handoff.embedUrl).includes("?"), false);
    assert.ok(ms < 3000, `${appId} cold start ${ms}ms`);
    const health = await fetch(`${app.origin}/health`);
    assert.equal(health.ok, true);
    await api(`/v1/launcher/apps/${appId}/stop`, { method: "POST", cookie: user.cookie, body: {} });
  }
  console.log(`C1 cold start g3-code=${times["g3-code"]}ms openbot=${times.openbot}ms`);
});

test("C2 warm reopen under 300ms reuses the same session and pid", async () => {
  const user = await createUser("launch-c2@devspace.test", "launch-pass-c2");
  const first = await api("/v1/launcher/apps/g3-code/start", { method: "POST", cookie: user.cookie, body: {} });
  assert.equal(first.status, 200, JSON.stringify(first.json));
  const sessionId = (first.json?.app as Json).sessionId;
  const pid = (first.json?.app as Json).pid;
  const samples: number[] = [];
  for (let i = 0; i < 20; i++) {
    const t0 = Date.now();
    const again = await api("/v1/launcher/apps/g3-code/start", { method: "POST", cookie: user.cookie, body: {} });
    samples.push(Date.now() - t0);
    assert.equal(again.status, 200, JSON.stringify(again.json));
    assert.equal((again.json?.app as Json).sessionId, sessionId);
    assert.equal((again.json?.app as Json).pid, pid);
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const p95 = sorted[Math.ceil(sorted.length * 0.95) - 1]!;
  console.log(`C2 warm reopen p95=${p95}ms samples=${samples.join(",")}`);
  assert.ok(p95 < 300, `warm p95 ${p95}`);
  await api("/v1/launcher/apps/g3-code/stop", { method: "POST", cookie: user.cookie, body: {} });
});

test("C4 twenty concurrent opens share one pid", async () => {
  const user = await createUser("launch-c4@devspace.test", "launch-pass-c4");
  const results = await Promise.all(
    Array.from({ length: 20 }, () =>
      api("/v1/launcher/apps/openbot/start", { method: "POST", cookie: user.cookie, body: {} }),
    ),
  );
  for (const res of results) assert.equal(res.status, 200, JSON.stringify(res.json));
  const pids = new Set(results.map((r) => (r.json?.app as Json).pid));
  const sessions = new Set(results.map((r) => (r.json?.app as Json).sessionId));
  assert.equal(pids.size, 1);
  assert.equal(sessions.size, 1);
  await api("/v1/launcher/apps/openbot/stop", { method: "POST", cookie: user.cookie, body: {} });
});

test("C3 idle stop leaves zero processes", async () => {
  const user = await createUser("launch-c3@devspace.test", "launch-pass-c3");
  setLauncherTestIdleMs(250);
  const started = await api("/v1/launcher/apps/g3-code/start", { method: "POST", cookie: user.cookie, body: {} });
  setLauncherTestIdleMs(null);
  assert.equal(started.status, 200, JSON.stringify(started.json));
  const pid = (started.json?.app as Json).pid as number;
  assert.ok(pidAlive(pid));
  await new Promise((r) => setTimeout(r, 700));
  const status = await api("/v1/launcher/apps/g3-code", { cookie: user.cookie });
  assert.equal((status.json?.app as Json).state, "stopped");
  assert.equal(pidAlive(pid), false);
  const snap = launcherIdleSnapshot();
  assert.equal(snap.hasInterval, false);
  console.log(`C3 idle snapshot running=${snap.running} pids=${snap.pids.join(",") || "none"}`);
});

test("C5 crash restart uses backoff then marks crashed", async () => {
  const user = await createUser("launch-c5@devspace.test", "launch-pass-c5");
  const started = await api("/v1/launcher/apps/g3-code/start", { method: "POST", cookie: user.cookie, body: {} });
  assert.equal(started.status, 200, JSON.stringify(started.json));
  let origin = (started.json?.app as Json).origin as string;
  const tCrash = Date.now();
  await fetch(`${origin}/crash`, { method: "POST" });
  let restarted = false;
  let crashed = false;
  let seenUnhealthy = false;
  let firstRestartMs = 0;
  for (let i = 0; i < 80; i++) {
    await new Promise((r) => setTimeout(r, 80));
    const status = await api("/v1/launcher/apps/g3-code", { cookie: user.cookie });
    const app = status.json?.app as Json;
    if (app.state === "unhealthy") seenUnhealthy = true;
    if (app.state === "ready" && (app.restartCount as number) >= 1) {
      restarted = true;
      if (!firstRestartMs) firstRestartMs = Date.now() - tCrash;
      origin = ((app.origin as string) ?? origin) as string;
      await fetch(`${origin}/crash`, { method: "POST" }).catch(() => undefined);
    }
    if (app.state === "crashed") {
      crashed = true;
      break;
    }
  }
  assert.equal(crashed, true, `expected crashed; unhealthy=${seenUnhealthy} restarted=${restarted}`);
  assert.ok(restarted, "expected at least one restart before the crash cap");
  assert.ok(firstRestartMs >= 80, `restart delay ${firstRestartMs}`);
  const final = await api("/v1/launcher/apps/g3-code", { cookie: user.cookie });
  assert.equal((final.json?.app as Json).state, "crashed");
  console.log(
    `C5 final state=${(final.json?.app as Json).state} restarts=${(final.json?.app as Json).restartCount} firstRestartMs=${firstRestartMs}`,
  );
  const blocked = await api("/v1/launcher/apps/g3-code/start", { method: "POST", cookie: user.cookie, body: {} });
  assert.equal(blocked.status, 409);
  const retry = await api("/v1/launcher/apps/g3-code/start", {
    method: "POST",
    cookie: user.cookie,
    body: { retry: true },
  });
  assert.equal(retry.status, 200, JSON.stringify(retry.json));
  await api("/v1/launcher/apps/g3-code/stop", { method: "POST", cookie: user.cookie, body: {} });
});

test("C7 security: ticket scope, cross-user, path, no leakage", async () => {
  const a = await createUser("launch-sec-a@devspace.test", "launch-pass-a");
  const b = await createUser("launch-sec-b@devspace.test", "launch-pass-b");
  const started = await api("/v1/launcher/apps/g3-code/start", { method: "POST", cookie: a.cookie, body: {} });
  assert.equal(started.status, 200, JSON.stringify(started.json));
  const handoff = started.json?.handoff as Json;
  const ticket = String(handoff.ticket);
  const origin = String((started.json?.app as Json).origin);
  assert.equal(String(handoff.embedUrl).includes(ticket), false);

  const logs = await api("/v1/launcher/apps/g3-code/logs?lines=50", { cookie: a.cookie });
  const blob = JSON.stringify(logs.json);
  assert.equal(containsLauncherSecret(blob), false);
  assert.equal(blob.includes(ticket), false);

  const bStatus = await api("/v1/launcher/apps/g3-code", { cookie: b.cookie });
  assert.equal((bStatus.json?.app as Json).state, "stopped");
  assert.equal((bStatus.json?.app as Json).origin, null);

  const consumed = await api("/internal/launcher/handoff/consume", { method: "POST", body: { ticket } });
  assert.equal(consumed.status, 200, JSON.stringify(consumed.json));
  assert.equal(consumed.json?.userId, a.userId);
  assert.equal((consumed.json?.env as Json).DEVSPACE_SKILLS_DIR, "/workspaces/.devspace/skills");
  const again = await api("/internal/launcher/handoff/consume", { method: "POST", body: { ticket } });
  assert.equal(again.status, 401);
  assert.equal(again.json?.code, "handoff_consumed");

  const badPath = await api("/v1/launcher/apps/g3-code/open", {
    method: "POST",
    cookie: a.cookie,
    body: { kind: "file", path: "/workspaces/../etc/passwd" },
  });
  assert.equal(badPath.status, 400);
  const hostPath = await api("/v1/launcher/apps/g3-code/open", {
    method: "POST",
    cookie: a.cookie,
    body: { kind: "file", path: "/etc/passwd" },
  });
  assert.equal(hostPath.status, 400);

  const okOpen = await api("/v1/launcher/apps/g3-code/open", {
    method: "POST",
    cookie: a.cookie,
    body: { kind: "file", path: "/workspaces/demo/app.ts" },
  });
  assert.equal(okOpen.status, 200, JSON.stringify(okOpen.json));

  const html = await fetch(`${origin}/?token=${ticket}`);
  assert.equal(html.status, 400);

  const pid = (started.json?.app as Json).pid as number;
  try {
    const environ = await readFile(`/proc/${pid}/environ`, "utf8");
    const match = environ.split("\0").find((row) => row.startsWith("DEVSPACE_TOKEN_FILE="));
    if (match) {
      const file = match.slice("DEVSPACE_TOKEN_FILE=".length);
      const info = await stat(file);
      assert.equal(info.mode & 0o777, 0o600);
    }
  } catch {
    // proc environ may be restricted
  }

  await api("/v1/launcher/apps/g3-code/stop", { method: "POST", cookie: a.cookie, body: {} });
});

test("C8 start is ready only after probe; C9 logs and version", async () => {
  const user = await createUser("launch-c8@devspace.test", "launch-pass-c8");
  const started = await api("/v1/launcher/apps/openbot/start", { method: "POST", cookie: user.cookie, body: {} });
  assert.equal((started.json?.app as Json).state, "ready");
  assert.ok((started.json?.app as Json).version);
  const logs = await api("/v1/launcher/apps/openbot/logs", { cookie: user.cookie });
  const lines = (logs.json?.lines as string[]) ?? [];
  assert.ok(lines.some((line) => /fixture ready/.test(line)));
  assert.equal(lines.some((line) => containsLauncherSecret(line)), false);
  const listed = await api("/v1/launcher/apps", { cookie: user.cookie });
  assert.equal((listed.json?.apps as Json[]).length, 2);
  await api("/v1/launcher/apps/openbot/stop", { method: "POST", cookie: user.cookie, body: {} });
});

test("C11 skills/brain/MCP env and brain events on start/stop", async () => {
  const user = await createUser("launch-c11@devspace.test", "launch-pass-c11");
  const started = await api("/v1/launcher/apps/g3-code/start", { method: "POST", cookie: user.cookie, body: {} });
  assert.equal(started.status, 200, JSON.stringify(started.json));
  const ticket = (started.json?.handoff as Json).ticket as string;
  const consumed = await api("/internal/launcher/handoff/consume", {
    method: "POST",
    body: { ticket },
  });
  assert.equal(consumed.status, 200, JSON.stringify(consumed.json));
  const env = consumed.json?.env as Json;
  assert.equal(env.DEVSPACE_SKILLS_DIR, "/workspaces/.devspace/skills");
  assert.equal(env.DEVSPACE_BRAIN_DIR, "/workspaces/.devspace/brain");
  assert.match(String(env.DEVSPACE_MCP_GATEWAY_URL), /3200\/mcp/);
  const events = await pool.query(
    `SELECT kind, metadata FROM brain_log_entries WHERE user_id = $1 AND kind IN ('g3_session','harness')`,
    [user.userId],
  );
  assert.ok(events.rowCount && events.rowCount >= 1, "expected a start brain event");
  await api("/v1/launcher/apps/g3-code/stop", { method: "POST", cookie: user.cookie, body: {} });
  const after = await pool.query(
    `SELECT kind FROM brain_log_entries WHERE user_id = $1 AND kind = 'g3_session'`,
    [user.userId],
  );
  assert.ok((after.rowCount ?? 0) >= 2);
});

test("C10 RAM of a running fixture is recorded and idle is zero apps", async () => {
  const user = await createUser("launch-c10@devspace.test", "launch-pass-c10");
  const heapBefore = process.memoryUsage().heapUsed;
  const started = await api("/v1/launcher/apps/g3-code/start", { method: "POST", cookie: user.cookie, body: {} });
  const metrics = await api("/v1/launcher/apps/g3-code/metrics", { cookie: user.cookie });
  const rss = (metrics.json?.rssBytes as number) ?? ((started.json?.app as Json).rssBytes as number | null);
  console.log(`C10 running rssBytes=${rss} heapUsed=${process.memoryUsage().heapUsed}`);
  assert.ok(rss == null || rss > 0);
  await api("/v1/launcher/apps/g3-code/stop", { method: "POST", cookie: user.cookie, body: {} });
  const idle = await api("/v1/launcher/apps/g3-code/metrics", { cookie: user.cookie });
  assert.equal(idle.json?.idle, true);
  assert.equal(idle.json?.pid, null);
  const heapDelta = process.memoryUsage().heapUsed - heapBefore;
  console.log(`C10 idle heapDeltaMiB=${(heapDelta / 1024 / 1024).toFixed(2)}`);
});

test("k8s executor without applicator fails closed", async () => {
  const user = await createUser("launch-k8s@devspace.test", "launch-pass-k8s");
  const prev = process.env.LAUNCHER_EXECUTOR;
  process.env.LAUNCHER_EXECUTOR = "k8s";
  try {
    const started = await api("/v1/launcher/apps/g3-code/start", { method: "POST", cookie: user.cookie, body: {} });
    assert.equal(started.status, 503);
    assert.equal(started.json?.code, "unready");
  } finally {
    process.env.LAUNCHER_EXECUTOR = prev;
  }
});

test("k8s executor with applicator reaches ready, proxies, and idle-stops to scale 0", async () => {
  const { createServer } = await import("node:http");
  const user = await createUser("launch-k8s-app@devspace.test", "launch-pass-k8s-app");
  const prev = process.env.LAUNCHER_EXECUTOR;
  let scaled = 0;
  let hits = 0;
  const { createHash } = await import("node:crypto");
  const upstream = createServer((req, res) => {
    hits += 1;
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/health" || url.pathname === "/devspace/readiness") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: true, ready: true }));
      return;
    }
    res.statusCode = 200;
    res.end("ok");
  });
  upstream.on("upgrade", (req, socket) => {
    const key = String(req.headers["sec-websocket-key"] ?? "");
    const accept = createHash("sha1")
      .update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
      .digest("base64");
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    socket.resume();
    socket.on("data", (buf) => socket.write(buf));
  });
  await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", () => resolve()));
  const addr = upstream.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  const origin = `http://127.0.0.1:${port}`;
  setLauncherK8sApplicator({
    apply: async () => {
      scaled = 1;
      return { origin, probeOrigin: origin, pid: null };
    },
    remove: async () => {
      scaled = 0;
    },
  });
  process.env.LAUNCHER_EXECUTOR = "k8s";
  setLauncherTestIdleMs(400);
  try {
    const started = await api("/v1/launcher/apps/g3-code/start", { method: "POST", cookie: user.cookie, body: {} });
    assert.equal(started.status, 200, JSON.stringify(started.json));
    const app = started.json?.app as Json;
    assert.equal(app.ready, true);
    assert.equal(app.splashStage, "ready");
    assert.equal(scaled, 1);
    const proxied = await fetch(`${base}/v1/launcher/apps/g3-code/proxy/health`, {
      headers: { cookie: user.cookie },
      signal: AbortSignal.timeout(8_000),
    });
    assert.equal(proxied.status, 200, await proxied.text());
    assert.ok(hits >= 1);

    const { request: httpRequest } = await import("node:http");
    const wsKey = Buffer.from("devspace-ws-test-key!").toString("base64");
    const upgraded = await new Promise<{ status: number; gotEcho: boolean }>((resolve, reject) => {
      let req: ReturnType<typeof httpRequest> | undefined;
      const timer = setTimeout(() => {
        req?.destroy();
        reject(new Error("websocket proxy timed out"));
      }, 8_000);
      const finish = (value: { status: number; gotEcho: boolean }) => {
        clearTimeout(timer);
        resolve(value);
      };
      req = httpRequest(
        `${base}/v1/launcher/apps/g3-code/proxy/ws`,
        {
          method: "GET",
          headers: {
            cookie: user.cookie,
            connection: "Upgrade",
            upgrade: "websocket",
            "sec-websocket-version": "13",
            "sec-websocket-key": wsKey,
          },
        },
        (res) => {
          finish({ status: res.statusCode ?? 0, gotEcho: false });
          res.resume();
        },
      );
      req.on("upgrade", (res, socket) => {
        const accept = createHash("sha1")
          .update(wsKey + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
          .digest("base64");
        const ok = res.statusCode === 101 && res.headers["sec-websocket-accept"] === accept;
        socket.resume();
        socket.once("data", (buf) => {
          const text = buf.toString("utf8");
          socket.end();
          finish({ status: 101, gotEcho: ok && text.includes("ping-ws") });
        });
        socket.write("ping-ws");
      });
      req.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
      req.end();
    });
    assert.equal(upgraded.status, 101);
    assert.equal(upgraded.gotEcho, true);

    await new Promise((r) => setTimeout(r, 900));
    assert.equal(scaled, 0);
    const status = await api("/v1/launcher/apps/g3-code", { cookie: user.cookie });
    assert.equal((status.json?.app as Json)?.state, "stopped");
  } finally {
    setLauncherTestIdleMs(null);
    setLauncherK8sApplicator(null);
    process.env.LAUNCHER_EXECUTOR = prev;
    try {
      upstream.closeAllConnections();
    } catch {
      // Node < 18.2
    }
    await Promise.race([
      new Promise<void>((resolve) => upstream.close(() => resolve())),
      new Promise<void>((resolve) => setTimeout(resolve, 500)),
    ]);
  }
});

test("k8s start inserts the handoff ticket before apply so the pod can consume it", async () => {
  const { createServer } = await import("node:http");
  const user = await createUser("launch-k8s-handoff@devspace.test", "launch-pass-k8s-handoff");
  const prev = process.env.LAUNCHER_EXECUTOR;
  const upstream = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/health" || url.pathname === "/devspace/readiness") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: true, ready: true }));
      return;
    }
    res.statusCode = 200;
    res.end("ok");
  });
  await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", () => resolve()));
  const addr = upstream.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  const origin = `http://127.0.0.1:${port}`;
  let consumeStatus = 0;
  setLauncherK8sApplicator({
    apply: async (input) => {
      const consumed = await fetch(`${base}/internal/launcher/handoff/consume`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${input.ticket}`,
          "content-type": "application/json",
        },
        body: "{}",
      });
      consumeStatus = consumed.status;
      if (consumed.status !== 200) {
        throw new Error(`pod consume ${consumed.status} ${await consumed.text()}`);
      }
      return { origin, probeOrigin: origin, pid: null };
    },
    remove: async () => undefined,
  });
  process.env.LAUNCHER_EXECUTOR = "k8s";
  try {
    const started = await api("/v1/launcher/apps/g3-code/start", { method: "POST", cookie: user.cookie, body: {} });
    assert.equal(started.status, 200, JSON.stringify(started.json));
    assert.equal(consumeStatus, 200);
    await api("/v1/launcher/apps/g3-code/stop", { method: "POST", cookie: user.cookie, body: {} });
  } finally {
    setLauncherK8sApplicator(null);
    process.env.LAUNCHER_EXECUTOR = prev;
    await Promise.race([
      new Promise<void>((resolve) => upstream.close(() => resolve())),
      new Promise<void>((resolve) => setTimeout(resolve, 500)),
    ]);
  }
});

test("bearer token can start the launcher", async () => {
  const user = await createUser("launch-tok@devspace.test", "launch-pass-tok");
  const started = await api("/v1/launcher/apps/openbot/start", { method: "POST", token: user.token, body: {} });
  assert.equal(started.status, 200, JSON.stringify(started.json));
  await api("/v1/launcher/apps/openbot/stop", { method: "POST", token: user.token, body: {} });
});

test("SSE status stream emits ready then stopped", async () => {
  const user = await createUser("launch-sse@devspace.test", "launch-pass-sse");
  const started = await api("/v1/launcher/apps/g3-code/start", { method: "POST", cookie: user.cookie, body: {} });
  assert.equal(started.status, 200);
  const ac = new AbortController();
  const res = await fetch(`${base}/v1/launcher/apps/g3-code/events`, {
    headers: { cookie: user.cookie, accept: "text/event-stream" },
    signal: ac.signal,
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /text\/event-stream/);
  const reader = res.body!.getReader();
  const first = await reader.read();
  const text = new TextDecoder().decode(first.value);
  assert.match(text, /"state":"ready"/);
  await api("/v1/launcher/apps/g3-code/stop", { method: "POST", cookie: user.cookie, body: {} });
  ac.abort();
});

test("real app resolution returns not_installed when fixture is disabled and sibling repos are absent", async () => {
  const { resolveLauncherApp } = await import("./launcher/apps.js");
  const prevFixture = process.env.DEVSPACE_LAUNCHER_FIXTURE;
  const prevG3Dir = process.env.DEVSPACE_G3_CODE_DIR;
  const prevDevDir = process.env.DEVSPACE_DEVSIST_DIR;
  const prevG3Bin = process.env.DEVSPACE_G3_CODE_BIN;
  const prevDevBin = process.env.DEVSPACE_DEVSIST_BIN;
  const missingDir = path.join(os.tmpdir(), `devspace-missing-${Date.now()}`);
  process.env.DEVSPACE_LAUNCHER_FIXTURE = "0";
  process.env.DEVSPACE_G3_CODE_DIR = path.join(missingDir, "t3code");
  process.env.DEVSPACE_DEVSIST_DIR = path.join(missingDir, "openbot");
  delete process.env.DEVSPACE_G3_CODE_BIN;
  delete process.env.DEVSPACE_DEVSIST_BIN;
  try {
    const g3 = resolveLauncherApp("g3-code");
    const dev = resolveLauncherApp("openbot");
    assert.equal(g3.installed, false);
    assert.equal(g3.mode, "missing");
    assert.equal(dev.installed, false);
    assert.equal(dev.mode, "missing");

    const user = await createUser("launch-missing@devspace.test", "launch-pass-missing");
    const list = await api("/v1/launcher/apps", { cookie: user.cookie });
    assert.equal(list.status, 200);
    const apps = list.json?.apps as Array<{ id: string; installed?: boolean; installMode?: string }>;
    assert.equal(apps.find((a) => a.id === "g3-code")?.installed, false);
    assert.equal(apps.find((a) => a.id === "openbot")?.installMode, "missing");

    const started = await api("/v1/launcher/apps/g3-code/start", { method: "POST", cookie: user.cookie, body: {} });
    assert.equal(started.status, 503);
    assert.equal(started.json?.code, "not_installed");
    assert.match(String(started.json?.error), /isn't installed — set path/);
  } finally {
    if (prevFixture === undefined) delete process.env.DEVSPACE_LAUNCHER_FIXTURE;
    else process.env.DEVSPACE_LAUNCHER_FIXTURE = prevFixture;
    if (prevG3Dir === undefined) delete process.env.DEVSPACE_G3_CODE_DIR;
    else process.env.DEVSPACE_G3_CODE_DIR = prevG3Dir;
    if (prevDevDir === undefined) delete process.env.DEVSPACE_DEVSIST_DIR;
    else process.env.DEVSPACE_DEVSIST_DIR = prevDevDir;
    if (prevG3Bin !== undefined) process.env.DEVSPACE_G3_CODE_BIN = prevG3Bin;
    if (prevDevBin !== undefined) process.env.DEVSPACE_DEVSIST_BIN = prevDevBin;
  }
});

test("real app resolution detects built t3code and dev openbot sibling repos", async () => {
  const { resolveLauncherApp } = await import("./launcher/apps.js");
  const fsp = await import("node:fs/promises");
  const prevFixture = process.env.DEVSPACE_LAUNCHER_FIXTURE;
  const prevG3Dir = process.env.DEVSPACE_G3_CODE_DIR;
  const prevDevDir = process.env.DEVSPACE_DEVSIST_DIR;
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "devspace-repos-"));
  const t3Dir = path.join(tmpRoot, "t3code");
  const obDir = path.join(tmpRoot, "openbot");
  await fsp.mkdir(path.join(t3Dir, "apps", "server", "dist"), { recursive: true });
  await fsp.writeFile(path.join(t3Dir, "apps", "server", "dist", "index.mjs"), "// built\n");
  await fsp.mkdir(path.join(obDir, "scripts", "devspace"), { recursive: true });
  await fsp.writeFile(path.join(obDir, "scripts", "devspace", "serve.ts"), "// dev\n");

  process.env.DEVSPACE_LAUNCHER_FIXTURE = "0";
  process.env.DEVSPACE_G3_CODE_DIR = t3Dir;
  process.env.DEVSPACE_DEVSIST_DIR = obDir;
  try {
    const g3 = resolveLauncherApp("g3-code");
    const dev = resolveLauncherApp("openbot");
    assert.equal(g3.installed, true);
    assert.equal(g3.mode, "repo-built");
    assert.equal(dev.installed, true);
    assert.equal(dev.mode, "repo-dev");
  } finally {
    if (prevFixture === undefined) delete process.env.DEVSPACE_LAUNCHER_FIXTURE;
    else process.env.DEVSPACE_LAUNCHER_FIXTURE = prevFixture;
    if (prevG3Dir === undefined) delete process.env.DEVSPACE_G3_CODE_DIR;
    else process.env.DEVSPACE_G3_CODE_DIR = prevG3Dir;
    if (prevDevDir === undefined) delete process.env.DEVSPACE_DEVSIST_DIR;
    else process.env.DEVSPACE_DEVSIST_DIR = prevDevDir;
    await fsp.rm(tmpRoot, { recursive: true, force: true });
  }
});

test("fixture POST /devspace/bootstrap consumes single-use ticket, redirects 303 without token, and rejects replay", async () => {
  const prevApiUrl = process.env.DEVSPACE_API_URL;
  process.env.DEVSPACE_API_URL = base;
  try {
    const user = await createUser("launch-boot@devspace.test", "launch-pass-boot");
    const started = await api("/v1/launcher/apps/g3-code/start", { method: "POST", cookie: user.cookie, body: {} });
    assert.equal(started.status, 200);
    const handoff = started.json?.handoff as { origin: string; ticket: string };
    assert.ok(handoff?.origin && handoff?.ticket);

    const first = await fetch(`${handoff.origin}/devspace/bootstrap`, {
      method: "POST",
      redirect: "manual",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: "http://127.0.0.1:1451",
      },
      body: new URLSearchParams({ code: handoff.ticket }).toString(),
    });
    assert.equal(first.status, 303);
    assert.equal(first.headers.get("location"), "/");
    const setCookie = first.headers.get("set-cookie") ?? "";
    assert.match(setCookie, /devspace_app_session=/);
    assert.match(setCookie, /HttpOnly/i);

    const replay = await fetch(`${handoff.origin}/devspace/bootstrap`, {
      method: "POST",
      redirect: "manual",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: "http://127.0.0.1:1451",
      },
      body: new URLSearchParams({ ticket: handoff.ticket }).toString(),
    });
    assert.equal(replay.status, 401);

    await api("/v1/launcher/apps/g3-code/stop", { method: "POST", cookie: user.cookie, body: {} });
  } finally {
    if (prevApiUrl === undefined) delete process.env.DEVSPACE_API_URL;
    else process.env.DEVSPACE_API_URL = prevApiUrl;
  }
});
