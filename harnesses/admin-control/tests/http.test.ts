import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import net from "node:net";
import pg from "pg";
import { migrate, mintDevspaceToken } from "@devspace/db";
import { verifyDevspaceToken } from "@devspace/mcp-kit";
import { startAdminControlServer } from "../src/index.js";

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

async function reserveLocalPort(): Promise<number> {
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

async function resetDatabase(): Promise<string> {
  const dbName = "devspace_admin_control_harness_test";
  const admin = new pg.Pool({ connectionString: postgresAdminUrl() });
  try {
    await admin.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [dbName],
    );
    await admin.query(`DROP DATABASE IF EXISTS ${dbName}`);
    await admin.query(`CREATE DATABASE ${dbName}`);
  } finally {
    await admin.end();
  }
  const databaseUrl = databaseUrlFor(dbName);
  await migrate(databaseUrl);
  return databaseUrl;
}

async function insertUser(
  pool: pg.Pool,
  row: {
    id: string;
    email: string;
    disabled?: boolean;
    devboxEnabled?: boolean;
    twoFactorEnforced?: boolean;
    twoFactorEnabled?: boolean;
  },
) {
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, disabled, "regionId", "isOwner",
                         "devboxEnabled", "twoFactorEnforced", "twoFactorEnabled")
     VALUES ($1,$2,$3,TRUE,'admin',$4,'roushdy',TRUE,$5,$6,$7)`,
    [
      row.id,
      row.email,
      row.email,
      Boolean(row.disabled),
      Boolean(row.devboxEnabled),
      Boolean(row.twoFactorEnforced),
      Boolean(row.twoFactorEnabled),
    ],
  );
}

async function insertToken(pool: pg.Pool, userId: string, tokenId: string, revoked = false) {
  const minted = mintDevspaceToken();
  await pool.query(
    `INSERT INTO devspace_tokens (id, user_id, name, token_prefix, token_hash, revoked_at)
     VALUES ($1,$2,'mcp',$3,$4,$5)`,
    [tokenId, userId, minted.prefix, minted.hash, revoked ? new Date() : null],
  );
  return minted.token;
}

async function mcpRequest(port: number, token: string | null, body: string) {
  return fetch(`http://127.0.0.1:${port}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body,
  });
}

const initializeBody = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "admin-control-test", version: "0.0.0" },
  },
});

let pool: pg.Pool;
let port = 0;
let closeServer: () => Promise<void>;
let adminToken = "";
let revokedToken = "";
let disabledToken = "";
let pendingTwoFactorToken = "";

before(async () => {
  const databaseUrl = await resetDatabase();
  pool = new pg.Pool({ connectionString: databaseUrl });
  await insertUser(pool, {
    id: "usr_admin_nodevbox",
    email: "admin-nodevbox@devspace.test",
    devboxEnabled: false,
  });
  adminToken = await insertToken(pool, "usr_admin_nodevbox", "tok_admin_nodevbox");
  await insertUser(pool, {
    id: "usr_admin_revoked",
    email: "admin-revoked@devspace.test",
    devboxEnabled: false,
  });
  revokedToken = await insertToken(pool, "usr_admin_revoked", "tok_admin_revoked", true);
  await insertUser(pool, {
    id: "usr_admin_disabled",
    email: "admin-disabled@devspace.test",
    disabled: true,
    devboxEnabled: false,
  });
  disabledToken = await insertToken(pool, "usr_admin_disabled", "tok_admin_disabled");
  await insertUser(pool, {
    id: "usr_admin_2fa",
    email: "admin-2fa@devspace.test",
    devboxEnabled: false,
    twoFactorEnforced: true,
    twoFactorEnabled: false,
  });
  pendingTwoFactorToken = await insertToken(pool, "usr_admin_2fa", "tok_admin_2fa");

  port = await reserveLocalPort();
  const server = startAdminControlServer({ port, pool });
  await new Promise<void>((resolve, reject) => {
    server.once("listening", () => resolve());
    server.once("error", reject);
  });
  closeServer = async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await pool.end();
  };
});

after(async () => {
  await closeServer?.();
});

test("an admin with devboxEnabled false can call the admin MCP endpoint", async () => {
  const withoutDevbox = await verifyDevspaceToken(pool, adminToken);
  assert.equal(withoutDevbox, null);
  const allowed = await verifyDevspaceToken(pool, adminToken, { requireDevbox: false });
  assert.equal(allowed?.userId, "usr_admin_nodevbox");

  const response = await mcpRequest(port, adminToken, initializeBody);
  assert.equal(response.status, 200, await response.text());
});

test("admin MCP rejects revoked tokens, disabled users, and pending 2FA", async () => {
  const revoked = await mcpRequest(port, revokedToken, initializeBody);
  assert.equal(revoked.status, 401);
  const disabled = await mcpRequest(port, disabledToken, initializeBody);
  assert.equal(disabled.status, 401);
  const pending = await mcpRequest(port, pendingTwoFactorToken, initializeBody);
  assert.equal(pending.status, 401);
  const missing = await mcpRequest(port, null, initializeBody);
  assert.equal(missing.status, 401);
});

test("malformed JSON returns 400 and leaves the harness running", async () => {
  const response = await mcpRequest(port, adminToken, "{not-json");
  assert.equal(response.status, 400);
  const body = (await response.json()) as { error?: { message?: string } };
  assert.equal(body.error?.message, "Parse error");
  const health = await fetch(`http://127.0.0.1:${port}/health`);
  assert.equal(health.status, 200);
});
