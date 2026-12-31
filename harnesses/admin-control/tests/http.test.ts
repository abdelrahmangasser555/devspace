import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import http from "node:http";
import net from "node:net";
import { verifyDevspaceToken } from "@devspace/mcp-kit";
import { startAdminControlServer } from "../src/index.js";

/**
 * Stub of POST /internal/harness/token on apps/api. The harness never opens Postgres;
 * it asks the API, and sends requireDevbox: false so admins without a personal devbox still pass.
 */
type StubUser = { userId: string; devboxEnabled: boolean; valid: boolean };

const tokens: Record<string, StubUser> = {
  dsp_admin_nodevbox: { userId: "usr_admin_nodevbox", devboxEnabled: false, valid: true },
  dsp_admin_devbox: { userId: "usr_admin_devbox", devboxEnabled: true, valid: true },
  dsp_revoked: { userId: "usr_admin_revoked", devboxEnabled: false, valid: false },
  dsp_disabled: { userId: "usr_admin_disabled", devboxEnabled: false, valid: false },
  dsp_pending_2fa: { userId: "usr_admin_2fa", devboxEnabled: false, valid: false },
};

const seenRequireDevbox: unknown[] = [];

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

async function startStubApi(): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer(async (req, res) => {
    if (req.url !== "/internal/harness/token" || req.method !== "POST") {
      res.writeHead(404).end();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks).toString("utf8");
    const body = raw ? (JSON.parse(raw) as { requireDevbox?: unknown }) : {};
    seenRequireDevbox.push(body.requireDevbox);
    const header = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
    const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
    const user = tokens[token];
    const requireDevbox = body.requireDevbox !== false;
    if (!user || !user.valid || (requireDevbox && !user.devboxEnabled)) {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "This DevSpace token is invalid or revoked." }));
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ userId: user.userId, tokenId: `tok_${user.userId}` }));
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

let port = 0;
let closeServer: () => Promise<void>;
let closeApi: () => Promise<void>;
let previousApiUrl: string | undefined;

before(async () => {
  const api = await startStubApi();
  closeApi = api.close;
  previousApiUrl = process.env.API_URL;
  process.env.API_URL = api.url;

  port = await reserveLocalPort();
  const server = startAdminControlServer({ port });
  await new Promise<void>((resolve, reject) => {
    server.once("listening", () => resolve());
    server.once("error", reject);
  });
  closeServer = () =>
    new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
});

after(async () => {
  await closeServer?.();
  await closeApi?.();
  if (previousApiUrl === undefined) delete process.env.API_URL;
  else process.env.API_URL = previousApiUrl;
});

test("an admin with devboxEnabled false can call the admin MCP endpoint", async () => {
  const withoutDevbox = await verifyDevspaceToken("dsp_admin_nodevbox");
  assert.equal(withoutDevbox, null);
  const allowed = await verifyDevspaceToken("dsp_admin_nodevbox", { requireDevbox: false });
  assert.equal(allowed?.userId, "usr_admin_nodevbox");

  seenRequireDevbox.length = 0;
  const response = await mcpRequest(port, "dsp_admin_nodevbox", initializeBody);
  assert.equal(response.status, 200, await response.text());
  assert.deepEqual(seenRequireDevbox, [false]);
});

test("admin MCP rejects revoked tokens, disabled users, and pending 2FA", async () => {
  const revoked = await mcpRequest(port, "dsp_revoked", initializeBody);
  assert.equal(revoked.status, 401);
  const disabled = await mcpRequest(port, "dsp_disabled", initializeBody);
  assert.equal(disabled.status, 401);
  const pending = await mcpRequest(port, "dsp_pending_2fa", initializeBody);
  assert.equal(pending.status, 401);
  const missing = await mcpRequest(port, null, initializeBody);
  assert.equal(missing.status, 401);
});

test("malformed JSON returns 400 and leaves the harness running", async () => {
  const response = await mcpRequest(port, "dsp_admin_nodevbox", "{not-json");
  assert.equal(response.status, 400);
  const body = (await response.json()) as { error?: { message?: string } };
  assert.equal(body.error?.message, "Parse error");
  const nullBody = await mcpRequest(port, "dsp_admin_nodevbox", "null");
  assert.equal(nullBody.status, 400);
  const health = await fetch(`http://127.0.0.1:${port}/health`);
  assert.equal(health.status, 200);
  const ready = await fetch(`http://127.0.0.1:${port}/ready`);
  assert.equal(ready.status, 200);
  const metrics = await fetch(`http://127.0.0.1:${port}/metrics`);
  assert.equal(metrics.status, 200);
  assert.match(await metrics.text(), /devspace_http_inflight/);
});
