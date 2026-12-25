import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import pg from "pg";
import { hashToken, mintDevspaceToken, newId } from "@devspace/db";
import { localBaseUrl, reserveLocalPort, resetTestDatabase } from "./test-harness.js";

process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-test";
// Existing fixtures use local or .example MCP URLs; SSRF rejection is tested separately with this unset.
process.env.ALLOW_PRIVATE_MCP_URLS = "true";
process.env.CONNECTIONS_ENCRYPTION_KEY ??= "11".repeat(32);
process.env.GATEWAY_INTERNAL_SECRET ??= "test-gateway-secret";

let TEST_DB = "";
let base = "";
let pool: pg.Pool;
let closeApp: () => Promise<void>;

type Json = Record<string, unknown>;

function cookieFrom(response: Response): string {
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  const session = cookies.find((value) => value.startsWith("better-auth.session_token="));
  return session ? session.split(";")[0] : "";
}

async function api(
  path: string,
  options: { method?: string; cookie?: string; token?: string; headers?: Record<string, string>; body?: unknown } = {},
) {
  const response = await fetch(`${base}${path}`, {
    method: options.method ?? "GET",
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.cookie ? { cookie: options.cookie } : {}),
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.headers ?? {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let json: Json | null = null;
  try {
    json = text ? (JSON.parse(text) as Json) : null;
  } catch {
    json = { raw: text };
  }
  return { status: response.status, json, cookie: cookieFrom(response) };
}

async function createDevboxUser(email: string, password: string) {
  const { hashPassword } = await import("better-auth/crypto");
  const userId = newId("usr");
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, "regionId", "devboxEnabled")
     VALUES ($1,$2,$3,TRUE,'developer','local',TRUE)`,
    [userId, email, email],
  );
  await pool.query(`INSERT INTO user_emails (id, user_id, email, is_primary) VALUES ($1,$2,$3,TRUE)`, [
    newId("eml"),
    userId,
    email,
  ]);
  await pool.query(
    `INSERT INTO account (id, "accountId", "providerId", "userId", password) VALUES ($1,$2,'credential',$2,$3)`,
    [newId("acc"), userId, await hashPassword(password)],
  );
  await pool.query(`INSERT INTO user_auth_methods (user_id, provider_id, enabled) VALUES ($1,'password',TRUE)`, [userId]);
  const signed = await api("/api/auth/sign-in/email", { method: "POST", body: { email, password } });
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  const minted = mintDevspaceToken();
  await pool.query(
    `INSERT INTO devspace_tokens (id, user_id, name, token_prefix, token_hash) VALUES ($1,$2,'test',$3,$4)`,
    [newId("tok"), userId, minted.prefix, minted.hash],
  );
  return { userId, cookie: signed.cookie, token: minted.token };
}

before(async () => {
  TEST_DB = await resetTestDatabase(import.meta.url);
  const port = await reserveLocalPort();
  base = localBaseUrl(port);
  pool = new pg.Pool({ connectionString: TEST_DB });
  const { buildApp } = await import("./app.js");
  const built = await buildApp({ pool });
  await built.app.listen({ port, host: "127.0.0.1" });
  closeApp = async () => {
    await built.app.close();
    await pool.end();
  };
});

after(async () => {
  await closeApp?.();
});

test("connections require a signed-in devbox user", async () => {
  const unauth = await api("/v1/connections");
  assert.equal(unauth.status, 401);
});

test("a user can connect an MCP once and the secret stays encrypted", async () => {
  const user = await createDevboxUser("connect-a@devspace.test", "connect-pass-a");
  const created = await api("/v1/connections", {
    method: "POST",
    cookie: user.cookie,
    body: {
      name: "Drive",
      kind: "google-drive",
      url: "https://drive-mcp.example/mcp",
      secret: "drive-oauth-token",
    },
  });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  const connection = created.json?.connection as { id: string; name: string };
  assert.equal(connection.name, "Drive");
  assert.equal(JSON.stringify(created.json).includes("drive-oauth-token"), false);

  const listed = await api("/v1/connections", { cookie: user.cookie });
  assert.equal(listed.status, 200);
  assert.equal(JSON.stringify(listed.json).includes("drive-oauth-token"), false);
  assert.equal(((listed.json?.connections as unknown[]) ?? []).length, 1);

  const stored = await pool.query(`SELECT secret_ciphertext FROM mcp_connections WHERE id = $1`, [connection.id]);
  assert.ok(stored.rows[0].secret_ciphertext);
  assert.equal(String(stored.rows[0].secret_ciphertext).includes("drive-oauth-token"), false);
  const plain = await pool.query(`SELECT COUNT(*)::int AS n FROM mcp_connections WHERE secret_ciphertext = $1`, [
    "drive-oauth-token",
  ]);
  assert.equal(plain.rows[0].n, 0);

  const other = await createDevboxUser("connect-b@devspace.test", "connect-pass-b");
  const otherList = await api("/v1/connections", { cookie: other.cookie });
  assert.equal(((otherList.json?.connections as unknown[]) ?? []).length, 0);

  const stolen = await api(`/v1/connections/${connection.id}`, { method: "DELETE", cookie: other.cookie });
  assert.equal(stolen.status, 404);

  const gateway = await api("/internal/gateway/session", {
    method: "POST",
    token: user.token,
    headers: { "x-devspace-gateway-secret": "test-gateway-secret" },
  });
  assert.equal(gateway.status, 200, JSON.stringify(gateway.json));
  const secrets = gateway.json?.connections as Array<{ authorization: string | null }>;
  assert.equal(secrets[0]?.authorization, "Bearer drive-oauth-token");

  const noGatewaySecret = await api("/internal/gateway/session", { method: "POST", token: user.token });
  assert.equal(noGatewaySecret.status, 401);

  const otherGateway = await api("/internal/gateway/session", {
    method: "POST",
    token: other.token,
    headers: { "x-devspace-gateway-secret": "test-gateway-secret" },
  });
  assert.equal(((otherGateway.json?.connections as unknown[]) ?? []).length, 0);

  const removed = await api(`/v1/connections/${connection.id}`, { method: "DELETE", cookie: user.cookie });
  assert.equal(removed.status, 200);
  const after = await api("/v1/connections", { cookie: user.cookie });
  assert.equal(((after.json?.connections as unknown[]) ?? []).length, 0);
});

test("token hashes stay hashed when a connection is stored", async () => {
  const user = await createDevboxUser("connect-c@devspace.test", "connect-pass-c");
  const hashed = await pool.query(`SELECT COUNT(*)::int AS n FROM devspace_tokens WHERE token_hash = $1`, [
    hashToken(user.token),
  ]);
  assert.equal(hashed.rows[0].n, 1);
});

test("connection URLs to loopback, private, and metadata addresses are rejected", async () => {
  const user = await createDevboxUser("ssrf@devspace.test", "ssrf-pass-123");
  const previous = process.env.ALLOW_PRIVATE_MCP_URLS;
  delete process.env.ALLOW_PRIVATE_MCP_URLS;
  try {
    for (const url of [
      "http://127.0.0.1:3100/mcp",
      "http://localhost:3201/mcp",
      "http://[::1]/mcp",
      "http://[::ffff:127.0.0.1]/mcp",
      "http://10.1.2.3/mcp",
      "http://172.16.5.5/mcp",
      "http://192.168.1.1/mcp",
      "http://169.254.169.254/latest/meta-data",
      "http://0.0.0.0/mcp",
      "ftp://example.com/mcp",
    ]) {
      const created = await api("/v1/connections", {
        method: "POST",
        cookie: user.cookie,
        body: { name: `bad-${url}`, kind: "http-mcp", url },
      });
      assert.equal(created.status, 400, `${url} -> ${JSON.stringify(created.json)}`);
    }
    const ok = await api("/v1/connections", {
      method: "POST",
      cookie: user.cookie,
      body: { name: "public", kind: "http-mcp", url: "https://8.8.8.8/mcp" },
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const badName = await api("/v1/connections", {
      method: "POST",
      cookie: user.cookie,
      body: { name: 5, kind: "http-mcp", url: "https://8.8.8.8/mcp" },
    });
    assert.equal(badName.status, 400);
  } finally {
    if (previous === undefined) delete process.env.ALLOW_PRIVATE_MCP_URLS;
    else process.env.ALLOW_PRIVATE_MCP_URLS = previous;
  }
});
