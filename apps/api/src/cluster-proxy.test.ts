import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import pg from "pg";
import { mintDevspaceToken, newId, poolStats } from "@devspace/db";
import { insertJob } from "./studio/store.js";
import { LAYOUT } from "@devspace/workspace";
import { localBaseUrl, reserveLocalPort, resetTestDatabase } from "./test-harness.js";

process.env.NODE_ENV = "test";
process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-test";
process.env.GATEWAY_INTERNAL_SECRET = "test-gateway-internal-secret";

let TEST_DB = "";
let base = "";
let pool: pg.Pool;
let closeApp: () => Promise<void>;
let workspaceRoot = "";
let ownerCookie = "";
let ownerId = "";

type Json = Record<string, unknown>;

function cookieFrom(response: Response): string {
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  const session = cookies.find((value) => value.startsWith("better-auth.session_token="));
  return session ? session.split(";")[0] : "";
}

async function api(
  pathName: string,
  options: { method?: string; cookie?: string; headers?: Record<string, string>; body?: unknown } = {},
) {
  const response = await fetch(`${base}${pathName}`, {
    method: options.method ?? "GET",
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.cookie ? { cookie: options.cookie } : {}),
      ...options.headers,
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

async function createUser(email: string, password: string, owner = false) {
  const { hashPassword } = await import("better-auth/crypto");
  const userId = newId("usr");
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, "regionId", "devboxEnabled", "isOwner")
     VALUES ($1,$2,$3,TRUE,'developer','roushdy',TRUE,$4)`,
    [userId, email, email, owner],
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
  workspaceRoot = await mkdtemp(path.join(os.tmpdir(), "devspace-phase7-"));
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
  const owner = await createUser("phase7-owner@devspace.test", "phase7-owner-pass", true);
  ownerCookie = owner.cookie;
  ownerId = owner.userId;
});

after(async () => {
  await closeApp?.();
});

test("health, ready, metrics, and request id", async () => {
  const health = await api("/health");
  assert.equal(health.status, 200);
  assert.equal(health.json?.service, "api");
  const ready = await api("/ready");
  assert.equal(ready.status, 200);
  assert.equal((ready.json as { ok?: boolean }).ok, true);
  const metrics = await api("/metrics");
  assert.equal(metrics.status, 200);
  assert.match(metrics.text, /devspace_http_requests_total/);
  assert.match(metrics.text, /devspace_db_pool_in_use/);
  const tagged = await fetch(`${base}/health`, { headers: { "x-request-id": "req_phase7" } });
  assert.equal(tagged.headers.get("x-request-id"), "req_phase7");
});

test("doctor repairs layout and refuses traversal user ids", async () => {
  const user = await createUser("phase7-doc@devspace.test", "phase7-doc-pass");
  const dry = await api("/internal/workspace/doctor", {
    method: "POST",
    headers: { "x-devspace-gateway-secret": "test-gateway-internal-secret" },
    body: { userId: user.userId, repair: false },
  });
  assert.equal(dry.status, 200, dry.text);
  assert.equal((dry.json as { ok?: boolean }).ok, false);
  const repaired = await api("/internal/workspace/doctor", {
    method: "POST",
    headers: { "x-devspace-gateway-secret": "test-gateway-internal-secret" },
    body: { userId: user.userId, repair: true },
  });
  assert.equal(repaired.status, 200, repaired.text);
  assert.equal((repaired.json as { ok?: boolean }).ok, true);
  const root = path.join(workspaceRoot, user.userId, "workspaces");
  await readFile(path.join(root, LAYOUT.skills, ".keep")).catch(() => null);
  const { readdir } = await import("node:fs/promises");
  const hidden = await readdir(path.join(root, ".devspace"));
  assert.ok(hidden.includes("skills"));
  assert.ok(hidden.includes("brain"));
  assert.ok(hidden.includes("studio"));
  assert.ok(hidden.includes("launcher"));
  const bad = await api("/internal/workspace/doctor", {
    method: "POST",
    headers: { "x-devspace-gateway-secret": "test-gateway-internal-secret" },
    body: { userId: "../etc", repair: true },
  });
  assert.equal(bad.status, 400);
  const unauth = await api("/internal/workspace/doctor", { method: "POST", body: { userId: user.userId } });
  assert.equal(unauth.status, 401);
});

test("simulated wake is under 500 ms and persists sleep state", async () => {
  const user = await createUser("phase7-wake@devspace.test", "phase7-wake-pass");
  const samples: number[] = [];
  for (let i = 0; i < 12; i++) {
    const res = await api("/internal/workspace/wake", {
      method: "POST",
      headers: { "x-devspace-gateway-secret": "test-gateway-internal-secret" },
      body: { userId: user.userId },
    });
    assert.equal(res.status, 200, res.text);
    samples.push(Number((res.json as { wakeMs?: number }).wakeMs));
  }
  samples.sort((a, b) => a - b);
  const p95 = samples[Math.floor(samples.length * 0.95)] ?? 0;
  assert.ok(p95 < 500, `wake p95 ${p95}`);
  const row = await pool.query(`SELECT sleep_state, last_wake_ms FROM user_workspaces WHERE user_id = $1`, [user.userId]);
  assert.equal(row.rows[0]?.sleep_state, "awake");
});

test("usage detail is empty then accurate after a recorded row", async () => {
  const user = await createUser("phase7-use@devspace.test", "phase7-use-pass");
  const empty = await api("/v1/usage?provider=grok", { cookie: user.cookie });
  assert.equal(empty.status, 200, empty.text);
  assert.equal((empty.json as { units?: number }).units, 0);
  await pool.query(
    `INSERT INTO usage_records (id, user_id, provider, units, input_tokens, output_tokens, request_id, status, client)
     VALUES ($1,$2,'grok',20,12,8,'req_t','complete','g3-code')`,
    [newId("use"), user.userId],
  );
  const detail = await api("/v1/usage?provider=grok", { cookie: user.cookie });
  assert.equal((detail.json as { units?: number }).units, 20);
  const clients = (detail.json as { byClient?: Array<{ client: string; units: number }> }).byClient ?? [];
  assert.equal(clients[0]?.client, "g3-code");
  assert.equal(clients[0]?.units, 20);
});

test("admin doctor endpoint requires permission", async () => {
  const user = await createUser("phase7-admin-doc@devspace.test", "phase7-admin-doc-pass");
  const denied = await api(`/v1/admin/users/${user.userId}/workspace/doctor`, {
    method: "POST",
    cookie: user.cookie,
    body: { repair: true },
  });
  assert.ok(denied.status === 401 || denied.status === 403);
  const ok = await api(`/v1/admin/users/${user.userId}/workspace/doctor`, {
    method: "POST",
    cookie: ownerCookie,
    body: { repair: true },
  });
  assert.equal(ok.status, 200, ok.text);
  assert.equal((ok.json as { ok?: boolean }).ok, true);
});

test("flood of usage-summary leaves the pool idle for another user", async () => {
  const a = await createUser("phase7-flood-a@devspace.test", "phase7-flood-a");
  const b = await createUser("phase7-flood-b@devspace.test", "phase7-flood-b");
  const started = Date.now();
  await Promise.all(
    Array.from({ length: 80 }, () => api("/v1/usage-summary", { cookie: a.cookie })),
  );
  const times: number[] = [];
  for (let i = 0; i < 20; i++) {
    const t0 = performance.now();
    const res = await api("/v1/usage-summary", { cookie: b.cookie });
    times.push(performance.now() - t0);
    assert.equal(res.status, 200);
  }
  times.sort((x, y) => x - y);
  const p95 = times[Math.floor(times.length * 0.95)] ?? 0;
  assert.ok(p95 < 200, `other-user p95 ${p95} ms after ${Date.now() - started} ms flood`);
  const stats = poolStats(pool);
  assert.equal(stats.waitingCount, 0);
  assert.ok(stats.totalCount <= 10, `pool total ${stats.totalCount}`);
});

test("studio queue backpressure rejects extra work and other users stay fast", async () => {
  const a = await createUser("phase7-queue-a@devspace.test", "phase7-queue-a");
  const b = await createUser("phase7-queue-b@devspace.test", "phase7-queue-b");
  for (let i = 0; i < 3; i++) {
    await pool.query(
      `INSERT INTO studio_jobs (id, user_id, kind, state, payload) VALUES ($1,$2,'video','running','{}')`,
      [newId("sjb"), a.userId],
    );
  }
  await assert.rejects(
    () => insertJob(pool, { userId: a.userId, kind: "video", payload: { title: "blocked" } }),
    (err: unknown) => {
      assert.equal((err as { code?: string }).code, "queue_full");
      assert.equal((err as { status?: number }).status, 429);
      return true;
    },
  );
  const other = await insertJob(pool, { userId: b.userId, kind: "video", payload: { title: "ok" } });
  assert.ok(other.id);
  const times: number[] = [];
  for (let i = 0; i < 20; i++) {
    const t0 = performance.now();
    const res = await api("/health");
    times.push(performance.now() - t0);
    assert.equal(res.status, 200);
  }
  times.sort((x, y) => x - y);
  const p95 = times[Math.floor(times.length * 0.95)] ?? 0;
  assert.ok(p95 < 50, `health under queue p95 ${p95} ms`);
});

test("usage-summary cache hits after the first read", async () => {
  const before = await api("/ready");
  const hits0 = Number((before.json as { cache?: { hits?: number } }).cache?.hits ?? 0);
  await api("/v1/usage-summary", { cookie: ownerCookie });
  await api("/v1/usage-summary", { cookie: ownerCookie });
  const after = await api("/ready");
  const hits1 = Number((after.json as { cache?: { hits?: number } }).cache?.hits ?? 0);
  assert.ok(hits1 > hits0, `cache hits ${hits0} -> ${hits1}`);
});

test("GET /v1/me p95 stays under 50 ms after warmup", async () => {
  const samples: number[] = [];
  for (let i = 0; i < 30; i++) {
    const t0 = performance.now();
    const res = await api("/v1/me", { cookie: ownerCookie });
    samples.push(performance.now() - t0);
    assert.equal(res.status, 200, res.text);
  }
  samples.sort((a, b) => a - b);
  const p95 = samples[Math.floor(samples.length * 0.95)] ?? 0;
  assert.ok(p95 < 50, `me p95 ${p95} ms`);
  const health: number[] = [];
  for (let i = 0; i < 30; i++) {
    const t0 = performance.now();
    const res = await api("/health");
    health.push(performance.now() - t0);
    assert.equal(res.status, 200);
  }
  health.sort((a, b) => a - b);
  const healthP95 = health[Math.floor(health.length * 0.95)] ?? 0;
  assert.ok(healthP95 < 20, `health p95 ${healthP95} ms`);
  void ownerId;
});
