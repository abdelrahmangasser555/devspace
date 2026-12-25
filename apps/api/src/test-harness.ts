import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { migrate } from "@devspace/db";

const FALLBACK_DATABASE_URL = "postgres://devspace:devspace@127.0.0.1:5432/devspace_test";

export function configuredDatabaseUrl(): string {
  return process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? FALLBACK_DATABASE_URL;
}

export function postgresAdminUrl(): string {
  const url = new URL(configuredDatabaseUrl());
  url.pathname = "/postgres";
  return url.toString();
}

export function databaseUrlFor(name: string): string {
  const url = new URL(configuredDatabaseUrl());
  url.pathname = `/${name}`;
  return url.toString();
}

export function testDatabaseName(fileUrl: string): string {
  const base = path.basename(fileURLToPath(fileUrl));
  const stem = base.replace(/\.test\.ts$/, "").replace(/[^a-zA-Z0-9_]/g, "_").toLowerCase();
  const name = `devspace_${stem}_test`;
  if (!/^[a-z0-9_]+_test$/.test(name)) {
    throw new Error(`refusing unsafe test database name ${name}`);
  }
  return name;
}

export async function resetTestDatabase(fileUrl: string): Promise<string> {
  const dbName = testDatabaseName(fileUrl);
  const admin = new pg.Pool({ connectionString: postgresAdminUrl() });
  try {
    await admin.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [dbName],
    );
    await admin.query(`DROP DATABASE IF EXISTS ${dbName}`);
    await admin.query(`CREATE DATABASE ${dbName} OWNER devspace`);
  } finally {
    await admin.end();
  }
  const databaseUrl = databaseUrlFor(dbName);
  process.env.DATABASE_URL = databaseUrl;
  await migrate(databaseUrl);
  return databaseUrl;
}

export async function reserveLocalPort(): Promise<number> {
  const server = net.createServer();
  const port = await new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("could not reserve a local port"));
        return;
      }
      resolve(address.port);
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  return port;
}

export function localBaseUrl(port: number): string {
  const base = `http://127.0.0.1:${port}`;
  process.env.BETTER_AUTH_URL = base;
  return base;
}
