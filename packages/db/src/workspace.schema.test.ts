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

test("workspace and usage-client migrations create table, column, and indexes", async () => {
  const adminUrl = postgresAdminUrl();
  const dbName = `devspace_workspace_schema_${Date.now()}`;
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
    const tables = await client.query(`SELECT tablename FROM pg_tables WHERE tablename = 'user_workspaces'`);
    const col = await client.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'usage_records' AND column_name = 'client'`,
    );
    const indexes = await client.query(
      `SELECT indexname FROM pg_indexes WHERE indexname IN (
         'idx_user_workspaces_sleep',
         'idx_usage_user_provider_day',
         'idx_usage_user_client_created',
         'idx_allowances_user_provider_remaining'
       ) ORDER BY indexname`,
    );
    const names = indexes.rows.map((row) => row.indexname);
    await client.query("SET enable_seqscan = off");
    const usagePlan = await client.query(
      `EXPLAIN SELECT units FROM usage_records WHERE user_id = $1 AND provider = $2 ORDER BY created_at DESC`,
      ["usr_explain", "grok"],
    );
    const allowancePlan = await client.query(
      `EXPLAIN SELECT limit_units, used_units, reserved_units FROM allowances WHERE user_id = $1 AND provider = $2`,
      ["usr_explain", "grok"],
    );
    const usageText = usagePlan.rows.map((row) => row["QUERY PLAN"]).join("\n");
    const allowanceText = allowancePlan.rows.map((row) => row["QUERY PLAN"]).join("\n");
    await client.end();
    assert.equal(tables.rows[0]?.tablename, "user_workspaces");
    assert.equal(col.rows[0]?.column_name, "client");
    assert.ok(names.includes("idx_user_workspaces_sleep"));
    assert.ok(names.includes("idx_usage_user_provider_day"));
    assert.ok(names.includes("idx_allowances_user_provider_remaining"));
    assert.match(usageText, /idx_usage_user_provider_day/);
    assert.match(allowanceText, /idx_allowances_user_provider_remaining/);
  } finally {
    const cleanup = new pg.Client({ connectionString: adminUrl });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await cleanup.end();
  }
});
