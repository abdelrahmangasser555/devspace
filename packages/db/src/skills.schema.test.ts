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

test("skills migration creates catalogue, installs, audit, and search indexes", async () => {
  const adminUrl = postgresAdminUrl();
  const dbName = `devspace_skills_schema_${Date.now()}`;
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
       WHERE tablename IN ('skills_catalogue','skill_installs','skill_audit')
       ORDER BY tablename`,
    );
    const indexes = await client.query(
      `SELECT indexname FROM pg_indexes
       WHERE tablename IN ('skills_catalogue','skill_installs','skill_audit')
       ORDER BY indexname`,
    );
    const names = indexes.rows.map((row) => row.indexname);
    await client.end();
    assert.deepEqual(
      tables.rows.map((row) => row.tablename),
      ["skill_audit", "skill_installs", "skills_catalogue"],
    );
    assert.ok(names.includes("idx_skills_catalogue_search"));
    assert.ok(names.includes("idx_skills_catalogue_public_list"));
    assert.ok(names.includes("idx_skill_installs_user"));
    assert.ok(names.includes("idx_skills_catalogue_public_slug"));
    assert.ok(names.includes("idx_skills_catalogue_public_search"));
  } finally {
    const cleanup = new pg.Client({ connectionString: adminUrl });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await cleanup.end();
  }
});
