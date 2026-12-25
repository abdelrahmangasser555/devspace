import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { hashToken, mintDevspaceToken } from "./ids.js";
import { migrate } from "./migrate.js";

test("minted tokens are hashed and prefixed", () => {
  const minted = mintDevspaceToken();
  assert.match(minted.token, /^dsp_/);
  assert.equal(minted.hash, hashToken(minted.token));
  assert.equal(minted.prefix, minted.token.slice(0, 12));
  assert.notEqual(minted.hash, minted.token);
});

function postgresAdminUrl(): string {
  const raw = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "postgres://devspace:devspace@127.0.0.1:5432/postgres";
  const url = new URL(raw);
  url.pathname = "/postgres";
  return url.toString();
}

test("servers migrations create region-scoped tables", async () => {
  const adminUrl = postgresAdminUrl();
  const dbName = `devspace_schema_${Date.now()}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  const databaseUrl = new URL(adminUrl);
  databaseUrl.pathname = `/${dbName}`;
  try {
    await migrate(databaseUrl.toString());
    const client = new pg.Client({ connectionString: databaseUrl.toString() });
    await client.connect();
    const tables = await client.query(
      `SELECT tablename FROM pg_tables WHERE tablename IN ('servers','server_metrics','server_logs','user_server_pins') ORDER BY tablename`,
    );
    await client.end();
    assert.deepEqual(
      tables.rows.map((row) => row.tablename),
      ["server_logs", "server_metrics", "servers", "user_server_pins"],
    );
  } finally {
    const cleanup = new pg.Client({ connectionString: adminUrl });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await cleanup.end();
  }
});
