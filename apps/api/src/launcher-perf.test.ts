import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import pg from "pg";
import { mintDevspaceToken, newId } from "@devspace/db";
import { localBaseUrl, reserveLocalPort, resetTestDatabase } from "./test-harness.js";
import { resetLauncherRateLimits } from "./launcher/rate-limit.js";

process.env.NODE_ENV = "test";
process.env.LAUNCHER_EXECUTOR = "local";
process.env.LAUNCHER_IDLE_MS = "120000";
process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-test";

let TEST_DB = "";
let base = "";
let pool: pg.Pool;
let closeApp: () => Promise<void>;

type Json = Record<string, unknown>;

function cookieFrom(response: Response): string {
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  const session = cookies.find((value) => value.startsWith("better-auth.session_token="));
  return session ? session.split(";")[0] : "";
}

async function api(pathName: string, options: { method?: string; cookie?: string; body?: unknown } = {}) {
  const t0 = performance.now();
  const response = await fetch(`${base}${pathName}`, {
    method: options.method ?? "GET",
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.cookie ? { cookie: options.cookie } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const ms = performance.now() - t0;
  const text = await response.text();
  let json: Json | null = null;
  try {
    json = text ? (JSON.parse(text) as Json) : null;
  } catch {
    json = { raw: text };
  }
  return { status: response.status, json, cookie: cookieFrom(response), ms };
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
  return { userId, cookie: signed.cookie };
}

function p95(samples: number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return sorted[Math.max(0, index)]!;
}

before(async () => {
  const workspaceRoot = await mkdtemp(path.join(os.tmpdir(), "devspace-launcher-perf-"));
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

test("C6 flood is rate-limited and does not exhaust the pool or hurt another user", async () => {
  const a = await createUser("launch-flood-a@devspace.test", "launch-pass-a");
  const b = await createUser("launch-flood-b@devspace.test", "launch-pass-b");
  const started = await api("/v1/launcher/apps/g3-code/start", { method: "POST", cookie: a.cookie, body: {} });
  assert.equal(started.status, 200, JSON.stringify(started.json));

  let start429 = 0;
  let start200 = 0;
  await Promise.all(
    Array.from({ length: 80 }, async () => {
      const res = await api("/v1/launcher/apps/g3-code/start", { method: "POST", cookie: a.cookie, body: {} });
      if (res.status === 429) start429 += 1;
      if (res.status === 200) start200 += 1;
    }),
  );

  let read429 = 0;
  await Promise.all(
    Array.from({ length: 700 }, async () => {
      const res = await api("/v1/launcher/apps", { cookie: a.cookie });
      if (res.status === 429) read429 += 1;
    }),
  );

  const otherSamples: number[] = [];
  for (let i = 0; i < 20; i++) {
    const res = await api("/v1/launcher/apps", { cookie: b.cookie });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    otherSamples.push(res.ms);
  }
  const otherP95 = p95(otherSamples);
  assert.ok(start429 > 0, "expected start 429");
  assert.ok(read429 > 0, "expected read 429");
  assert.ok(otherP95 < 50, `other user p95 ${otherP95}`);
  assert.equal(pool.waitingCount, 0);
  assert.ok(pool.totalCount <= 10);
  console.log(
    `C6 start429=${start429} start200=${start200} read429=${read429} otherP95=${otherP95.toFixed(2)} waitingCount=${pool.waitingCount} totalCount=${pool.totalCount}`,
  );
  await api("/v1/launcher/apps/g3-code/stop", { method: "POST", cookie: a.cookie, body: {} });
});
