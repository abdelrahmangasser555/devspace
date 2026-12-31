import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import pg from "pg";
import { mintDevspaceToken, newId } from "@devspace/db";
import { localBaseUrl, reserveLocalPort, resetTestDatabase } from "./test-harness.js";
import { cacheClear } from "./skills/cache.js";
import { resetSkillRateLimits } from "./skills/rate-limit.js";
import { buildCatalogueListQuery, listCatalogue } from "./skills/store.js";

process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-test";

let TEST_DB = "";
let base = "";
let pool: pg.Pool;
let closeApp: () => Promise<void>;
let floodUser: { userId: string; cookie: string; token: string };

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
  floodUser = await createUser("skills-flood@devspace.test", "skills-pass-flood");

  await pool.query(`
    INSERT INTO "user" (id, name, email, "emailVerified", role, "devboxEnabled")
    SELECT 'usr_fix_' || i, 'Fix ' || i, 'fix' || i || '@devspace.test', TRUE, 'developer', TRUE
    FROM generate_series(1, 10) AS i
  `);
  await pool.query(`
    INSERT INTO skills_catalogue (
      id, slug, name, description, body, files, source_format, version, category, tags,
      metadata, visibility, status, origin
    )
    SELECT
      'skl_fix_' || lpad(i::text, 5, '0'),
      'skill-' || lpad(i::text, 5, '0'),
      'Skill ' || i,
      'zxqv' || i || ' fixture skill for catalogue search tests.',
      'Body of skill ' || i,
      '{}'::jsonb,
      'skill_md',
      '1.0.0',
      'general',
      '{}',
      '{}'::jsonb,
      'public',
      'approved',
      'curated'
    FROM generate_series(1, 10000) AS i
  `);
  await pool.query(`
    INSERT INTO skill_installs (id, user_id, skill_id, slug, version)
    SELECT
      'ins_' || u.id || '_' || c.slug,
      u.id,
      c.id,
      c.slug,
      c.version
    FROM "user" u
    JOIN skills_catalogue c ON c.id LIKE 'skl_fix_%'
    WHERE u.id LIKE 'usr_fix_%'
  `);
  const counts = await pool.query<{ catalogue: number; installs: number }>(
    `SELECT
       (SELECT count(*)::int FROM skills_catalogue) AS catalogue,
       (SELECT count(*)::int FROM skill_installs) AS installs`,
  );
  assert.equal(counts.rows[0].catalogue, 10000);
  assert.equal(counts.rows[0].installs, 100000);
  await pool.query("ANALYZE skills_catalogue");
  await pool.query("ANALYZE skill_installs");
}, { timeout: 180_000 });

after(async () => {
  await closeApp?.();
});

test("C3 catalogue list and search p95 stay under 50ms and use indexes", { timeout: 120_000 }, async () => {
  cacheClear();
  const listSql = buildCatalogueListQuery({ limit: 20 });
  const searchSql = buildCatalogueListQuery({ q: "zxqv42", limit: 20 });

  const listPlan = await pool.query(`EXPLAIN (FORMAT TEXT) ${listSql.text}`, listSql.values);
  const searchPlan = await pool.query(`EXPLAIN (FORMAT TEXT) ${searchSql.text}`, searchSql.values);
  const listText = listPlan.rows.map((row: { "QUERY PLAN": string }) => row["QUERY PLAN"]).join("\n");
  const searchText = searchPlan.rows.map((row: { "QUERY PLAN": string }) => row["QUERY PLAN"]).join("\n");

  assert.match(listText, /Index (Only )?Scan|Bitmap Index Scan/i);
  assert.doesNotMatch(listText, /Seq Scan on skill_installs/i);
  assert.doesNotMatch(searchText, /Seq Scan on skill_installs/i);

  const client = await pool.connect();
  let searchForced = "";
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL enable_seqscan = off");
    await client.query("SET LOCAL enable_indexscan = off");
    const forced = await client.query(`EXPLAIN (FORMAT TEXT) ${searchSql.text}`, searchSql.values);
    searchForced = forced.rows.map((row: { "QUERY PLAN": string }) => row["QUERY PLAN"]).join("\n");
    await client.query("ROLLBACK");
  } finally {
    client.release();
  }
  assert.match(searchForced, /Bitmap Index Scan|idx_skills_catalogue_public_search|idx_skills_catalogue_search/i);

  const ginClient = await pool.connect();
  let ginPlan = "";
  try {
    await ginClient.query("BEGIN");
    await ginClient.query("SET LOCAL enable_seqscan = off");
    const gin = await ginClient.query(
      `EXPLAIN (FORMAT TEXT) SELECT id FROM skills_catalogue WHERE search_tsv @@ websearch_to_tsquery('english', $1) LIMIT 21`,
      ["zxqv42"],
    );
    ginPlan = gin.rows.map((row: { "QUERY PLAN": string }) => row["QUERY PLAN"]).join("\n");
    await ginClient.query("ROLLBACK");
  } finally {
    ginClient.release();
  }
  assert.match(ginPlan, /idx_skills_catalogue_public_search|idx_skills_catalogue_search/i);

  const listSamples: number[] = [];
  const searchSamples: number[] = [];
  for (let i = 0; i < 40; i++) {
    cacheClear();
    listSamples.push(await timeMs(() => listCatalogue(pool, { limit: 20 })));
    cacheClear();
    searchSamples.push(await timeMs(() => listCatalogue(pool, { q: "zxqv42", limit: 20 })));
  }
  const listP95 = p95(listSamples);
  const searchP95 = p95(searchSamples);
  assert.ok(listP95 < 50, `list p95 ${listP95.toFixed(2)}ms`);
  assert.ok(searchP95 < 50, `search p95 ${searchP95.toFixed(2)}ms`);
  const outDir = path.join(fileURLToPath(new URL("../../../tmp", import.meta.url)));
  await mkdir(outDir, { recursive: true });
  await writeFile(
    path.join(outDir, "skills-perf.json"),
    JSON.stringify(
      {
        listP95Ms: Number(listP95.toFixed(2)),
        searchP95Ms: Number(searchP95.toFixed(2)),
        listPlan: listText,
        searchPlanDefault: searchText,
        searchPlanForcedIndex: searchForced,
        ginPlan,
      },
      null,
      2,
    ),
  );
});

test("C7 cached catalogue responses add less than 40 MiB of heap", { timeout: 60_000 }, async () => {
  if (globalThis.gc) globalThis.gc();
  const before = process.memoryUsage().heapUsed;
  cacheClear();
  for (let i = 0; i < 30; i++) {
    await listCatalogue(pool, { limit: 20, cursor: undefined });
  }
  const after = process.memoryUsage().heapUsed;
  const deltaMiB = (after - before) / (1024 * 1024);
  assert.ok(deltaMiB < 40, `heap rose ${deltaMiB.toFixed(2)} MiB`);
  const outDir = path.join(fileURLToPath(new URL("../../../tmp", import.meta.url)));
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, "skills-ram.json"), JSON.stringify({ heapDeltaMiB: Number(deltaMiB.toFixed(2)) }));
});

test("C5 flood of uploads is rate-limited and does not exhaust the pool", { timeout: 60_000 }, async () => {
  resetSkillRateLimits();
  const statuses: number[] = [];
  const body = {
    filename: "SKILL.md",
    content: `---
name: flood-skill
description: A skill used only to prove upload rate limits.
---
Flood.
`,
  };
  for (let i = 0; i < 80; i++) {
    const res = await api("/v1/skills/upload", { method: "POST", cookie: floodUser.cookie, body: { ...body, content: body.content.replace("flood-skill", `flood-skill-${i}`) } });
    statuses.push(res.status);
  }
  assert.ok(statuses.some((status) => status === 429), `expected 429, got ${statuses.slice(0, 25).join(",")}`);
  assert.ok(statuses.filter((status) => status === 200).length <= 20);

  const otherSamples: number[] = [];
  for (let i = 0; i < 20; i++) {
    cacheClear();
    otherSamples.push(await timeMs(() => listCatalogue(pool, { limit: 20 })));
  }
  const otherP95 = p95(otherSamples);
  assert.ok(otherP95 < 50, `other user list p95 ${otherP95.toFixed(2)}ms`);
  assert.equal(pool.waitingCount, 0);
  assert.ok(pool.totalCount <= 10, `pool totalCount ${pool.totalCount}`);
});
