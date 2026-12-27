import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadRootEnv } from "./load-root-env.js";
import { writeLocalDevManifest } from "./local-dev-manifest.js";
import { createPool } from "./pool.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const MIGRATION_FILE = /^(\d+)_.+\.sql$/;

export function migrationNumber(file: string): number | null {
  const match = file.match(MIGRATION_FILE);
  return match ? Number(match[1]) : null;
}

export async function listMigrationFiles(dir: string): Promise<string[]> {
  const files = (await readdir(dir)).filter((file) => migrationNumber(file) !== null);
  files.sort((left, right) => {
    const delta = (migrationNumber(left) ?? 0) - (migrationNumber(right) ?? 0);
    return delta !== 0 ? delta : left.localeCompare(right);
  });
  return files;
}

function firstNonEmpty(...values: Array<string | undefined>): string | undefined {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return undefined;
}

/** Direct URL when set, otherwise the app URL. Apps keep using DATABASE_URL. */
export function migrationConnectionString(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return firstNonEmpty(env.DATABASE_URL_DIRECT, env.DATABASE_URL);
}

export async function migrateFrom(connectionString: string | undefined, dir: string): Promise<string[]> {
  const pool = createPool(connectionString);
  const client = await pool.connect();
  const appliedNow: string[] = [];
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    const files = await listMigrationFiles(dir);
    for (const file of files) {
      const applied = await client.query("SELECT 1 FROM schema_migrations WHERE id = $1", [file]);
      if (applied.rowCount) continue;
      const sql = await readFile(path.join(dir, file), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (id) VALUES ($1) ON CONFLICT DO NOTHING", [file]);
        await client.query("COMMIT");
        appliedNow.push(file);
        console.log(`applied ${file}`);
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      }
    }
  } finally {
    client.release();
    await pool.end();
  }
  return appliedNow;
}

export async function migrate(connectionString = migrationConnectionString()): Promise<void> {
  const dir = path.resolve(here, "../migrations");
  await migrateFrom(connectionString, dir);
  if (connectionString) {
    const pool = createPool(connectionString);
    try {
      const written = await writeLocalDevManifest(pool);
      console.log(`Wrote local dev manifest: ${written}`);
    } catch (error) {
      console.warn("Could not write .dev/local.json (database may be empty):", error instanceof Error ? error.message : error);
    } finally {
      await pool.end();
    }
  }
}

const invoked = process.argv[1] ? path.basename(process.argv[1]) : "";
if (invoked === "migrate.ts" || invoked === "migrate.js") {
  loadRootEnv();
  migrate().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
