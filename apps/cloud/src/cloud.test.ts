import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import pg from "pg";
import { migrate, newId } from "@devspace/db";
import { buildCloud, cloudName } from "./index.js";
import { normalizeCloudPath } from "./paths.js";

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

async function startStubApi(tokens: Record<string, string>) {
  const server = http.createServer(async (req, res) => {
    if (req.url !== "/internal/harness/token" || req.method !== "POST") {
      res.writeHead(404).end();
      return;
    }
    const header = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
    const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
    const userId = tokens[token];
    if (!userId) {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "invalid" }));
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ userId, tokenId: "tok_test" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("stub api failed");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

async function mcp(url: string, token: string | null, method: string, params: Record<string, unknown> = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const text = await response.text();
  const dataLine = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith("data:"));
  const payload = dataLine ? dataLine.slice(5).trim() : text;
  return { status: response.status, json: payload ? JSON.parse(payload) : null };
}

test("cloud path rejects traversal", () => {
  assert.equal(normalizeCloudPath("../secret"), null);
  assert.equal(normalizeCloudPath("/etc/passwd"), null);
  assert.equal(normalizeCloudPath("notes/todo.txt"), "notes/todo.txt");
});

test("cloud skeleton answers health", async () => {
  const pool = new pg.Pool({ connectionString: configuredDatabaseUrl() });
  const cloud = await buildCloud({ apiUrl: "http://127.0.0.1:9", pool });
  const base = await cloud.listen(0);
  const response = await fetch(`${base}/health`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).service, cloudName());
  await cloud.close();
  await pool.end();
});

test("cloud MCP tools stay scoped to the token user", async () => {
  const dbName = `devspace_cloud_${Date.now()}_test`;
  const admin = new pg.Client({ connectionString: postgresAdminUrl() });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  const databaseUrl = databaseUrlFor(dbName);
  await migrate(databaseUrl);
  const pool = new pg.Pool({ connectionString: databaseUrl });
  const userA = newId("usr");
  const userB = newId("usr");
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", "devboxEnabled") VALUES
     ($1,'A','cloud-a@devspace.test',TRUE,TRUE),
     ($2,'B','cloud-b@devspace.test',TRUE,TRUE)`,
    [userA, userB],
  );
  const api = await startStubApi({ dsp_cloud_a: userA, dsp_cloud_b: userB });
  const cloud = await buildCloud({ apiUrl: api.url, pool });
  const base = await cloud.listen(0);
  const mcpUrl = `${base}/mcp`;

  const unauth = await mcp(mcpUrl, null, "tools/list");
  assert.equal(unauth.status, 401);

  const listed = await mcp(mcpUrl, "dsp_cloud_a", "tools/list");
  assert.equal(listed.status, 200);
  const names = (listed.json.result.tools as Array<{ name: string }>).map((tool) => tool.name).sort();
  assert.deepEqual(names, ["delete_file", "list_files", "read_file", "write_file"]);

  const wrote = await mcp(mcpUrl, "dsp_cloud_a", "tools/call", {
    name: "write_file",
    arguments: { path: "notes/todo.txt", content: "hello cloud" },
  });
  assert.equal(wrote.status, 200);
  assert.match(JSON.stringify(wrote.json), /wrote notes\/todo.txt/);

  const read = await mcp(mcpUrl, "dsp_cloud_a", "tools/call", {
    name: "read_file",
    arguments: { path: "notes/todo.txt" },
  });
  assert.match(JSON.stringify(read.json), /hello cloud/);

  const other = await mcp(mcpUrl, "dsp_cloud_b", "tools/call", {
    name: "read_file",
    arguments: { path: "notes/todo.txt" },
  });
  assert.match(JSON.stringify(other.json), /File not found/);

  await cloud.close();
  await api.close();
  await pool.end();
  const cleanup = new pg.Client({ connectionString: postgresAdminUrl() });
  await cleanup.connect();
  await cleanup.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await cleanup.end();
});

async function rawPost(url: string, token: string, body: string) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}` },
    body,
  });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null };
}

test("cloud rejects malformed, null, array, and primitive JSON bodies with 400", async () => {
  const pool = new pg.Pool({ connectionString: configuredDatabaseUrl() });
  const api = await startStubApi({ dsp_cloud_a: "usr_a" });
  const cloud = await buildCloud({ apiUrl: api.url, pool });
  const base = await cloud.listen(0);
  const bad = await rawPost(`${base}/mcp`, "dsp_cloud_a", "{not-json");
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error.code, -32700);
  for (const body of ["null", "[]", "7", "\"x\""]) {
    const result = await rawPost(`${base}/mcp`, "dsp_cloud_a", body);
    assert.equal(result.status, 400, body);
    assert.equal(result.json.error.code, -32600, body);
  }
  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);
  await cloud.close();
  await api.close();
  await pool.end();
});

test("cloud returns 503 instead of crashing when the API is unreachable", async () => {
  const pool = new pg.Pool({ connectionString: configuredDatabaseUrl() });
  const cloud = await buildCloud({ apiUrl: "http://127.0.0.1:9", pool });
  const base = await cloud.listen(0);
  const result = await rawPost(`${base}/mcp`, "dsp_cloud_a", JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }));
  assert.equal(result.status, 503);
  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 200);
  await cloud.close();
  await pool.end();
});
