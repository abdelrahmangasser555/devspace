import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { migrate } from "./migrate.js";

function postgresAdminUrl(): string {
  const raw = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "postgres://devspace:devspace@127.0.0.1:5432/postgres";
  const url = new URL(raw);
  url.pathname = "/postgres";
  return url.toString();
}

test("brain migration creates projects, logs, money, digests, and search indexes", async () => {
  const adminUrl = postgresAdminUrl();
  const dbName = `devspace_brain_schema_${Date.now()}`;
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
      `SELECT tablename FROM pg_tables
       WHERE tablename IN ('brain_projects','brain_log_entries','brain_money','brain_digests','brain_digest_runs','brain_audit')
       ORDER BY tablename`,
    );
    const indexes = await client.query(
      `SELECT indexname FROM pg_indexes
       WHERE tablename IN ('brain_projects','brain_log_entries','brain_money','brain_digests','brain_digest_runs','brain_audit')
       ORDER BY indexname`,
    );
    const names = indexes.rows.map((row) => row.indexname);
    await client.end();
    assert.deepEqual(
      tables.rows.map((row) => row.tablename),
      ["brain_audit", "brain_digest_runs", "brain_digests", "brain_log_entries", "brain_money", "brain_projects"],
    );
    assert.ok(names.includes("idx_brain_projects_user_list"));
    assert.ok(names.includes("idx_brain_projects_search"));
    assert.ok(names.includes("idx_brain_log_user_day"));
    assert.ok(names.includes("idx_brain_log_search"));
    assert.ok(names.includes("idx_brain_money_user_day"));
    assert.ok(names.includes("idx_brain_digests_user_day"));
  } finally {
    const cleanup = new pg.Client({ connectionString: adminUrl });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await cleanup.end();
  }
});
