import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { migrate } from "./migrate.js";

const FALLBACK_DATABASE_URL = "postgres://devspace:devspace@127.0.0.1:5432/devspace_test";

function configuredDatabaseUrl(): string {
  return process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? FALLBACK_DATABASE_URL;
}

function postgresAdminUrl(): string {
  const url = new URL(configuredDatabaseUrl());
  url.pathname = "/postgres";
  return url.toString();
}

function databaseUrlFor(name: string): string {
  const url = new URL(configuredDatabaseUrl());
  url.pathname = `/${name}`;
  return url.toString();
}

test("admin control migrations create the 010-019 tables", async () => {
  const dbName = `devspace_admin_schema_${Date.now()}`;
  const admin = new pg.Client({ connectionString: postgresAdminUrl() });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  const url = databaseUrlFor(dbName);
  try {
    await migrate(url);
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    const tables = await client.query(
      `SELECT tablename FROM pg_tables
       WHERE tablename IN (
         'user_devbox_apps', 'feature_switches', 'feature_reservations',
         'app_releases', 'app_release_state', 'devbox_defaults',
         'provider_quotas', 'region_migrations'
       )
       ORDER BY tablename`,
    );
    const features = await client.query(`SELECT id FROM feature_switches ORDER BY id`);
    const defaults = await client.query(`SELECT id FROM devbox_defaults WHERE region_id IS NULL`);
    await client.end();
    assert.deepEqual(
      tables.rows.map((row) => row.tablename),
      [
        "app_release_state",
        "app_releases",
        "devbox_defaults",
        "feature_reservations",
        "feature_switches",
        "provider_quotas",
        "region_migrations",
        "user_devbox_apps",
      ],
    );
    assert.deepEqual(
      features.rows.map((row) => row.id),
      ["build-service", "openbot", "t3code"],
    );
    assert.equal(defaults.rowCount, 1);
  } finally {
    const cleanup = new pg.Client({ connectionString: postgresAdminUrl() });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await cleanup.end();
  }
});
