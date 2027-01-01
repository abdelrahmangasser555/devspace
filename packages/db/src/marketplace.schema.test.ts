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

test("marketplace migrations create catalogue, connections, oauth, audit, and org skill columns", async () => {
  const adminUrl = postgresAdminUrl();
  const dbName = `devspace_mkt_schema_${Date.now()}`;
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
       WHERE tablename IN (
         'mcp_catalogue_entries','mcp_marketplace_connections','mcp_oauth_states',
         'mcp_connection_audit','mcp_marketplace_idempotency'
       )
       ORDER BY tablename`,
    );
    const tokenCol = await client.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'devspace_tokens' AND column_name = 'app_id'`,
    );
    const skillCols = await client.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'skills_catalogue' AND column_name IN ('company_id','org_auto_install')
       ORDER BY column_name`,
    );
    const perm = await client.query(
      `SELECT 1 FROM role_permissions WHERE permission = 'marketplace.manage' LIMIT 1`,
    );
    await client.end();
    assert.deepEqual(
      tables.rows.map((row) => row.tablename),
      [
        "mcp_catalogue_entries",
        "mcp_connection_audit",
        "mcp_marketplace_connections",
        "mcp_marketplace_idempotency",
        "mcp_oauth_states",
      ],
    );
    assert.equal(tokenCol.rowCount, 1);
    assert.deepEqual(
      skillCols.rows.map((row) => row.column_name),
      ["company_id", "org_auto_install"],
    );
    assert.ok(perm.rowCount);
  } finally {
    const cleanup = new pg.Client({ connectionString: adminUrl });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await cleanup.end();
  }
});
