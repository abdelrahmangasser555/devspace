import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import pg from "pg";
import { mintDevspaceToken, newId } from "@devspace/db";
import { localBaseUrl, reserveLocalPort, resetTestDatabase } from "./test-harness.js";
import { resetStudioRateLimits } from "./studio/rate-limit.js";

process.env.NODE_ENV = "test";
process.env.STUDIO_EXECUTOR = "inline";
process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-test";
process.env.GATEWAY_INTERNAL_SECRET ??= "test-gateway-secret";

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
  const response = await fetch(`${base}${pathName}`, {
    method: options.method ?? "GET",
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.cookie ? { cookie: options.cookie } : {}),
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
  return { status: response.status, json, cookie: cookieFrom(response) };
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

function p95(samples: number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return sorted[Math.max(0, index)];
}

before(async () => {
  process.env.DEVSPACE_WORKSPACE_ROOT = await mkdtemp(path.join(os.tmpdir(), "devspace-studio-perf-"));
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
});

after(async () => {
  await closeApp?.();
});

test("C5 flood of edits and renders is rate limited; other user and pool stay healthy", { timeout: 60_000 }, async () => {
  resetStudioRateLimits();
  const a = await createUser("studio-flood-a@devspace.test", "studio-pass-a");
  const b = await createUser("studio-flood-b@devspace.test", "studio-pass-b");
  const deck = await api("/v1/studio/presentations", { method: "POST", cookie: a.cookie, body: { title: "Flood deck" } });
  assert.equal(deck.status, 200, JSON.stringify(deck.json));
  const id = (deck.json?.deck as { id: string; revision?: number }).id;
  let revision = (deck.json?.deck as { revision: number }).revision ?? 1;

  let edit429 = 0;
  for (let i = 0; i < 200; i++) {
    const res = await api(`/v1/studio/presentations/${id}`, {
      method: "PATCH",
      cookie: a.cookie,
      body: { expectedRevision: revision, operations: [] },
    });
    if (res.status === 429) edit429 += 1;
    else if (res.status === 200) revision = ((res.json?.deck as { revision?: number })?.revision ?? revision) as number;
  }
  assert.ok(edit429 > 0, "flooding editor should hit 429");

  resetStudioRateLimits();
  let heavy429 = 0;
  let heavy200 = 0;
  for (let i = 0; i < 50; i++) {
    const res = await api(`/v1/studio/presentations/${id}/export`, {
      method: "POST",
      cookie: a.cookie,
      body: { formats: ["html"], idempotencyKey: `flood-${i}` },
    });
    if (res.status === 429) heavy429 += 1;
    if (res.status === 200) heavy200 += 1;
  }
  assert.ok(heavy429 > 0, "flooding renderer should hit 429");
  assert.ok(heavy200 <= 6, `at most 6 heavy jobs per 10 minutes, got ${heavy200}`);

  const samples: number[] = [];
  for (let i = 0; i < 20; i++) {
    const start = process.hrtime.bigint();
    const listed = await api("/v1/studio/presentations", { cookie: b.cookie });
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    samples.push(ms);
    assert.equal(listed.status, 200);
  }
  const otherP95 = p95(samples);
  assert.ok(otherP95 < 50, `other-user list p95 ${otherP95} ms`);
  assert.equal(pool.waitingCount, 0);
  assert.ok(pool.totalCount <= 10, `pool totalCount ${pool.totalCount}`);
  console.log(
    `C5 edit429=${edit429} heavy429=${heavy429} heavy200=${heavy200} otherP95=${otherP95.toFixed(2)} waitingCount=${pool.waitingCount} totalCount=${pool.totalCount}`,
  );
});
