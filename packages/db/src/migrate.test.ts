import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { listMigrationFiles, migrateFrom, migrationConnectionString } from "./migrate.js";

const FALLBACK_DATABASE_URL = "postgres://devspace:devspace@127.0.0.1:5432/postgres";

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

test("migrations prefer DATABASE_URL_DIRECT and fall back to DATABASE_URL", () => {
  assert.equal(
    migrationConnectionString({
      DATABASE_URL: "postgres://app@127.0.0.1:5432/devspace",
      DATABASE_URL_DIRECT: "postgres://migrate@127.0.0.1:5432/devspace",
    }),
    "postgres://migrate@127.0.0.1:5432/devspace",
  );
  assert.equal(
    migrationConnectionString({ DATABASE_URL: "postgres://app@127.0.0.1:5432/devspace" }),
    "postgres://app@127.0.0.1:5432/devspace",
  );
  assert.equal(
    migrationConnectionString({
      DATABASE_URL: "postgres://app@127.0.0.1:5432/devspace",
      DATABASE_URL_DIRECT: "  ",
    }),
    "postgres://app@127.0.0.1:5432/devspace",
  );
});

test("platform release migration 090 is in the packaging range", async () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../migrations");
  const files = await listMigrationFiles(dir);
  assert.ok(files.includes("090_platform_releases.sql"));
});

test("migration files sort by number and ignore gaps", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "devspace-migrations-"));
  await writeFile(path.join(dir, "020_later.sql"), "SELECT 1;");
  await writeFile(path.join(dir, "010_earlier.sql"), "SELECT 1;");
  await writeFile(path.join(dir, "README.md"), "ignore");
  assert.deepEqual(await listMigrationFiles(dir), ["010_earlier.sql", "020_later.sql"]);
});

test("a lower migration still applies after a higher one", async () => {
  const adminUrl = postgresAdminUrl();
  const dbName = `devspace_migrate_${Date.now()}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const url = databaseUrlFor(dbName);
  const dir = await mkdtemp(path.join(os.tmpdir(), "devspace-migrate-order-"));
  try {
    await writeFile(path.join(dir, "020_high.sql"), "CREATE TABLE high_mark (id INT PRIMARY KEY);");
    assert.deepEqual(await migrateFrom(url, dir), ["020_high.sql"]);
    await writeFile(path.join(dir, "010_low.sql"), "CREATE TABLE low_mark (id INT PRIMARY KEY);");
    assert.deepEqual(await migrateFrom(url, dir), ["010_low.sql"]);
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    const tables = await client.query(
      "SELECT tablename FROM pg_tables WHERE tablename IN ('high_mark', 'low_mark') ORDER BY tablename",
    );
    await client.end();
    assert.deepEqual(
      tables.rows.map((row) => row.tablename),
      ["high_mark", "low_mark"],
    );
  } finally {
    const cleanup = new pg.Client({ connectionString: adminUrl });
    await cleanup.connect();
    await cleanup.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await cleanup.end();
  }
});
