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

test("studio migration creates artifacts, jobs, tickets, invoices, and indexes", async () => {
  const adminUrl = postgresAdminUrl();
  const dbName = `devspace_studio_schema_${Date.now()}`;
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
       WHERE tablename IN ('studio_artifacts','studio_jobs','studio_stream_tickets','studio_invoices','studio_audit')
       ORDER BY tablename`,
    );
    const indexes = await client.query(
      `SELECT indexname FROM pg_indexes
       WHERE tablename IN ('studio_artifacts','studio_jobs','studio_stream_tickets','studio_invoices','studio_audit')
       ORDER BY indexname`,
    );
    const names = indexes.rows.map((row) => row.indexname);
    assert.deepEqual(
      tables.rows.map((row) => row.tablename),
      ["studio_artifacts", "studio_audit", "studio_invoices", "studio_jobs", "studio_stream_tickets"],
    );
    assert.ok(names.includes("idx_studio_artifacts_user_list"));
    assert.ok(names.includes("idx_studio_jobs_queued"));
    assert.ok(names.includes("idx_studio_jobs_idempotency"));
    assert.ok(names.includes("idx_studio_jobs_user_created"));
    assert.ok(names.includes("idx_studio_stream_expiry"));
    const check = await client.query(
      `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'studio_artifacts_kind_check'`,
    );
    assert.match(String(check.rows[0]?.def ?? ""), /documents/);
    assert.match(String(check.rows[0]?.def ?? ""), /audio/);
    await client.end();
  } finally {
    const cleanup = new pg.Client({ connectionString: adminUrl });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await cleanup.end();
  }
});
