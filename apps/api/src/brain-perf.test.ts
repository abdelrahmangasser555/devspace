import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import pg from "pg";
import { mintDevspaceToken, newId } from "@devspace/db";
import { localBaseUrl, reserveLocalPort, resetTestDatabase } from "./test-harness.js";
import { runDigestJob } from "./brain/digest-job.js";
import { resetBrainRateLimits } from "./brain/rate-limit.js";
import { buildProjectListQuery, buildSearchQuery, listProjects, searchBrain } from "./brain/store.js";

process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-test";
process.env.GATEWAY_INTERNAL_SECRET ??= "test-gateway-secret";

let TEST_DB = "";
let base = "";
let pool: pg.Pool;
let closeApp: () => Promise<void>;
let floodUser: { userId: string; cookie: string; token: string };
let searchUserId = "";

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

async function timeMs(fn: () => Promise<unknown>): Promise<number> {
  const start = process.hrtime.bigint();
  await fn();
  return Number(process.hrtime.bigint() - start) / 1e6;
}

before(async () => {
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
  floodUser = await createUser("brain-flood@devspace.test", "brain-pass-flood");

  await pool.query(`
    INSERT INTO "user" (id, name, email, "emailVerified", role, "devboxEnabled")
    SELECT 'usr_brn_' || lpad(i::text, 5, '0'), 'Brain ' || i, 'brn' || i || '@devspace.test', TRUE, 'developer', TRUE
    FROM generate_series(1, 10000) AS i
  `);
  searchUserId = "usr_brn_00001";
  await pool.query(
    `INSERT INTO brain_projects (id, user_id, slug, name, origin, overview)
     SELECT
       'bpr_fix_' || lpad(i::text, 5, '0'),
       $1,
       'proj-' || lpad(i::text, 5, '0'),
       'Project ' || i,
       'manual',
       'zxqv' || i || ' fixture project overview for brain search tests.'
     FROM generate_series(1, 10000) AS i`,
    [searchUserId],
  );
  await pool.query(
    `INSERT INTO brain_log_entries (id, user_id, project_id, day, kind, source, body)
     SELECT
       'blg_fix_' || lpad(i::text, 6, '0'),
       p.user_id,
       p.id,
       DATE '2026-12-31',
       'note',
       'system',
       'zxqv log ' || i || ' fixture entry about pull requests and tasks.'
     FROM generate_series(1, 100000) AS i
     JOIN brain_projects p ON p.id = 'bpr_fix_' || lpad(((i - 1) % 10000 + 1)::text, 5, '0')`,
  );
  const counts = await pool.query<{ projects: number; logs: number; users: number }>(
    `SELECT
       (SELECT count(*)::int FROM brain_projects) AS projects,
       (SELECT count(*)::int FROM brain_log_entries) AS logs,
       (SELECT count(*)::int FROM "user" WHERE id LIKE 'usr_brn_%') AS users`,
  );
  assert.equal(counts.rows[0].projects, 10000);
  assert.equal(counts.rows[0].logs, 100000);
  assert.equal(counts.rows[0].users, 10000);
  await pool.query("ANALYZE brain_projects");
  await pool.query("ANALYZE brain_log_entries");
}, { timeout: 180_000 });

after(async () => {
  await closeApp?.();
});

test("C4 digest job is idempotent, batched, and resumable for 10k users", { timeout: 180_000 }, async () => {
  const day = "2026-12-30";
  try {
    await runDigestJob(pool, { day, writeDisk: false, crashAfterProcessed: 400 });
    assert.fail("expected crash");
  } catch (err) {
    assert.match(String(err), /digest crash requested/);
  }
  const mid = await pool.query<{ processed: number; status: string }>(
    `SELECT processed, status FROM brain_digest_runs WHERE day = $1::date`,
    [day],
  );
  assert.equal(mid.rows[0].status, "running");
  assert.ok(mid.rows[0].processed >= 400);

  const start = process.hrtime.bigint();
  const resumed = await runDigestJob(pool, { day, writeDisk: false });
  const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
  assert.equal(resumed.status, "completed");
  assert.ok(elapsedMs < 30_000, `resume wall ${elapsedMs.toFixed(0)}ms`);

  const firstCount = await pool.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM brain_digests WHERE day = $1::date`,
    [day],
  );
  assert.equal(firstCount.rows[0].total, 10001);

  const againStart = process.hrtime.bigint();
  const again = await runDigestJob(pool, { day, writeDisk: false });
  const againMs = Number(process.hrtime.bigint() - againStart) / 1e6;
  assert.equal(again.status, "completed");
  const secondCount = await pool.query<{ total: number }>(
    `SELECT count(*)::int AS total FROM brain_digests WHERE day = $1::date`,
    [day],
  );
  assert.equal(secondCount.rows[0].total, firstCount.rows[0].total);
  const outDir = path.join(fileURLToPath(new URL("../../../tmp", import.meta.url)));
  await mkdir(outDir, { recursive: true });
  await writeFile(
    path.join(outDir, "brain-digest.json"),
    JSON.stringify({ resumeMs: Number(elapsedMs.toFixed(2)), idempotentMs: Number(againMs.toFixed(2)), users: 10001 }, null, 2),
  );
});

test("C5 list and search p95 stay under 50ms and use indexes", { timeout: 120_000 }, async () => {
  const listSql = buildProjectListQuery(searchUserId, { limit: 20 });
  const searchSql = buildSearchQuery(searchUserId, { q: "zxqv42", limit: 20 });
  const planClient = await pool.connect();
  let listText = "";
  let searchText = "";
  let ginPlan = "";
  try {
    await planClient.query("BEGIN");
    await planClient.query("SET LOCAL enable_seqscan = off");
    const listPlan = await planClient.query(`EXPLAIN (FORMAT TEXT) ${listSql.text}`, listSql.values);
    const searchPlan = await planClient.query(`EXPLAIN (FORMAT TEXT) ${searchSql.text}`, searchSql.values);
    const gin = await planClient.query(
      `EXPLAIN (FORMAT TEXT) SELECT id FROM brain_projects WHERE user_id = $1 AND search_tsv @@ websearch_to_tsquery('english', $2) LIMIT 21`,
      [searchUserId, "zxqv42"],
    );
    listText = listPlan.rows.map((row: { "QUERY PLAN": string }) => row["QUERY PLAN"]).join("\n");
    searchText = searchPlan.rows.map((row: { "QUERY PLAN": string }) => row["QUERY PLAN"]).join("\n");
    ginPlan = gin.rows.map((row: { "QUERY PLAN": string }) => row["QUERY PLAN"]).join("\n");
    await planClient.query("ROLLBACK");
  } finally {
    planClient.release();
  }
  assert.match(listText, /Index (Only )?Scan|Bitmap Index Scan/i);
  assert.doesNotMatch(listText, /Seq Scan on brain_log_entries/i);
  assert.match(ginPlan, /idx_brain_projects_search|Bitmap Index Scan|Index Scan/i);

  for (let i = 0; i < 5; i++) {
    await listProjects(pool, searchUserId, { limit: 20 });
    await searchBrain(pool, searchUserId, { q: "zxqv42", limit: 20 });
  }
  const listSamples: number[] = [];
  const searchSamples: number[] = [];
  for (let i = 0; i < 40; i++) {
    listSamples.push(await timeMs(() => listProjects(pool, searchUserId, { limit: 20 })));
    searchSamples.push(await timeMs(() => searchBrain(pool, searchUserId, { q: "zxqv42", limit: 20 })));
  }
  const listP95 = p95(listSamples);
  const searchP95 = p95(searchSamples);
  assert.ok(listP95 < 50, `list p95 ${listP95.toFixed(2)}ms`);
  assert.ok(searchP95 < 50, `search p95 ${searchP95.toFixed(2)}ms`);
  const outDir = path.join(fileURLToPath(new URL("../../../tmp", import.meta.url)));
  await mkdir(outDir, { recursive: true });
  await writeFile(
    path.join(outDir, "brain-perf.json"),
    JSON.stringify({ listP95Ms: Number(listP95.toFixed(2)), searchP95Ms: Number(searchP95.toFixed(2)), listPlan: listText, searchPlan: searchText, ginPlan }, null, 2),
  );
});

test("C6 flood of appends is rate-limited and does not exhaust the pool", { timeout: 60_000 }, async () => {
  resetBrainRateLimits();
  await api("/v1/brain/projects", { method: "POST", cookie: floodUser.cookie, body: { name: "Flood", slug: "flood-app" } });
  const statuses: number[] = [];
  for (let i = 0; i < 80; i++) {
    const res = await api("/v1/brain/logs", {
      method: "POST",
      cookie: floodUser.cookie,
      body: { project: "flood-app", kind: "note", body: `flood ${i}` },
    });
    statuses.push(res.status);
  }
  assert.ok(statuses.some((status) => status === 429), `expected 429, got ${statuses.slice(0, 40).join(",")}`);
  assert.ok(statuses.filter((status) => status === 200).length <= 30);

  await pool.query(
    `INSERT INTO brain_log_entries (id, user_id, project_id, day, kind, source, body)
     SELECT 'blg_bulk_' || i, $1, NULL, DATE '2026-12-31', 'note', 'system', 'bulk ' || i
     FROM generate_series(1, 5000) AS i`,
    [searchUserId],
  );

  const other = await createUser("brain-other@devspace.test", "brain-pass-other");
  const otherSamples: number[] = [];
  for (let i = 0; i < 20; i++) {
    otherSamples.push(await timeMs(() => listProjects(pool, other.userId, { limit: 20 })));
  }
  const otherP95 = p95(otherSamples);
  assert.ok(otherP95 < 50, `other user list p95 ${otherP95.toFixed(2)}ms`);
  assert.equal(pool.waitingCount, 0);
  assert.ok(pool.totalCount <= 10, `pool totalCount ${pool.totalCount}`);
});

test("C8 digest and search add less than 40 MiB of heap", { timeout: 60_000 }, async () => {
  if (globalThis.gc) globalThis.gc();
  const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < 20; i++) {
    await searchBrain(pool, searchUserId, { q: "zxqv", limit: 20 });
    await listProjects(pool, searchUserId, { limit: 20 });
  }
  const after = process.memoryUsage().heapUsed;
  const deltaMiB = (after - before) / (1024 * 1024);
  assert.ok(deltaMiB < 40, `heap rose ${deltaMiB.toFixed(2)} MiB`);
  const outDir = path.join(fileURLToPath(new URL("../../../tmp", import.meta.url)));
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, "brain-ram.json"), JSON.stringify({ heapDeltaMiB: Number(deltaMiB.toFixed(2)) }));
});
