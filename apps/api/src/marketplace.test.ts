import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";
import pg from "pg";
import { mintDevspaceToken, newId } from "@devspace/db";
import { localBaseUrl, reserveLocalPort, resetTestDatabase } from "./test-harness.js";
import { seedMarketplaceCatalogue } from "./marketplace/seed.js";

process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-test";
process.env.CONNECTIONS_ENCRYPTION_KEY ??= "11".repeat(32);
process.env.GATEWAY_INTERNAL_SECRET = "test-gateway-secret";
process.env.ALLOW_PRIVATE_MCP_URLS = "true";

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
  return { status: response.status, json, cookie: cookieFrom(response), text };
}

async function createDevboxUser(email: string, password: string, companyId?: string) {
  const { hashPassword } = await import("better-auth/crypto");
  const userId = newId("usr");
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, "regionId", "devboxEnabled", "companyId")
     VALUES ($1,$2,$3,TRUE,'developer','local',TRUE,$4)`,
    [userId, email, email, companyId ?? null],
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

async function startMockMcp(secret: string) {
  const seen: string[] = [];
  const server = http.createServer(async (req, res) => {
    if (req.method !== "POST") {
      res.writeHead(404).end();
      return;
    }
    const authorization = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
    seen.push(authorization);
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as {
      id?: number;
      method?: string;
      params?: { name?: string };
    };
    let result: unknown = {};
    if (body.method === "initialize") {
      result = { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "stub", version: "0" } };
    } else if (body.method === "tools/list") {
      result = { tools: [{ name: "list_buckets", description: "list", inputSchema: { type: "object" } }] };
    } else if (body.method === "tools/call") {
      result = { content: [{ type: "text", text: JSON.stringify({ authorization, tool: body.params?.name }) }] };
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id ?? null, result }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("mock mcp");
  void secret;
  return {
    url: `http://127.0.0.1:${address.port}/mcp`,
    seen,
    close: () => new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
  };
}

async function startMockOauth() {
  const codes = new Map<string, { challenge: string; clientId: string }>();
  let refreshCount = 0;
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/authorize") {
      const code = `code_${Math.random().toString(36).slice(2)}`;
      codes.set(code, { challenge: url.searchParams.get("code_challenge") ?? "", clientId: url.searchParams.get("client_id") ?? "" });
      const redirect = new URL(url.searchParams.get("redirect_uri") ?? "http://127.0.0.1/");
      redirect.searchParams.set("code", code);
      redirect.searchParams.set("state", url.searchParams.get("state") ?? "");
      res.writeHead(302, { location: redirect.toString() });
      res.end();
      return;
    }
    if (req.method === "GET" && url.pathname === "/.well-known/oauth-authorization-server") {
      const addr = server.address();
      const port = addr && typeof addr !== "string" ? addr.port : 0;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          authorization_endpoint: `http://127.0.0.1:${port}/authorize`,
          token_endpoint: `http://127.0.0.1:${port}/token`,
        }),
      );
      return;
    }
    if (req.method === "POST" && url.pathname === "/token") {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const params = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
      if (params.get("grant_type") === "authorization_code") {
        const code = params.get("code") ?? "";
        const stored = codes.get(code);
        const verifier = params.get("code_verifier") ?? "";
        const challenge = createHash("sha256").update(verifier).digest("base64url");
        if (!stored || !verifier || challenge !== stored.challenge) {
          res.writeHead(400).end();
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            access_token: "access-one",
            refresh_token: "refresh-one",
            token_type: "Bearer",
            expires_in: 60,
          }),
        );
        return;
      }
      if (params.get("grant_type") === "refresh_token" && params.get("refresh_token") === "refresh-one") {
        refreshCount += 1;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            access_token: "access-two",
            refresh_token: "refresh-one",
            token_type: "Bearer",
            expires_in: 3600,
          }),
        );
        return;
      }
      res.writeHead(400).end();
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("oauth");
  return {
    url: `http://127.0.0.1:${address.port}`,
    refreshCount: () => refreshCount,
    close: () => new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
  };
}

before(async () => {
  TEST_DB = await resetTestDatabase(import.meta.url);
  const port = await reserveLocalPort();
  base = localBaseUrl(port);
  pool = new pg.Pool({ connectionString: TEST_DB });
  const seeded = await seedMarketplaceCatalogue(pool);
  assert.ok(seeded >= 30);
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

test("C1 catalogue lists 30+ seeded entries", async () => {
  const user = await createDevboxUser("cat@devspace.test", "cat-pass-1");
  const listed = await api("/v1/marketplace/catalogue?limit=100", { cookie: user.cookie });
  assert.equal(listed.status, 200, JSON.stringify(listed.json));
  const entries = (listed.json?.entries as unknown[]) ?? [];
  assert.ok(entries.length >= 30, `got ${entries.length}`);
  const github = await api("/v1/marketplace/catalogue/github", { cookie: user.cookie });
  assert.equal(github.status, 200);
  const entry = github.json?.entry as { status: string; transport: { url?: string } };
  assert.equal(entry.status, "verified");
  assert.equal(entry.transport.url, "https://api.githubcopilot.com/mcp/");
});

test("unauthenticated catalogue is 401", async () => {
  const listed = await api("/v1/marketplace/catalogue");
  assert.equal(listed.status, 401);
});

test("C2 two connections of the same server keep distinct namespaces and credentials", async () => {
  const prodMcp = await startMockMcp("prod");
  const personalMcp = await startMockMcp("personal");
  const user = await createDevboxUser("multi@devspace.test", "multi-pass-1");
  const prod = await api("/v1/marketplace/connections", {
    method: "POST",
    cookie: user.cookie,
    headers: { "idempotency-key": "conn-prod-1" },
    body: { label: "AWS prod", url: prodMcp.url, secret: "cred-prod" },
  });
  assert.equal(prod.status, 200, JSON.stringify(prod.json));
  const prodAgain = await api("/v1/marketplace/connections", {
    method: "POST",
    cookie: user.cookie,
    headers: { "idempotency-key": "conn-prod-1" },
    body: { label: "AWS prod", url: prodMcp.url, secret: "cred-prod" },
  });
  assert.equal(prodAgain.status, 200);
  assert.equal((prodAgain.json?.connection as { id: string }).id, (prod.json?.connection as { id: string }).id);
  const personal = await api("/v1/marketplace/connections", {
    method: "POST",
    cookie: user.cookie,
    body: { label: "AWS personal", url: personalMcp.url, secret: "cred-personal" },
  });
  assert.equal(personal.status, 200, JSON.stringify(personal.json));
  const prodConn = prod.json?.connection as { id: string; slug: string };
  const personalConn = personal.json?.connection as { id: string; slug: string };
  assert.equal(prodConn.slug, "aws_prod");
  assert.equal(personalConn.slug, "aws_personal");
  assert.equal(JSON.stringify(prod.json).includes("cred-prod"), false);
  const fetched = await api(`/v1/marketplace/connections/${prodConn.id}`, { cookie: user.cookie });
  assert.equal(fetched.status, 200);
  const tested = await api(`/v1/marketplace/connections/${prodConn.id}/test`, { method: "POST", cookie: user.cookie });
  assert.equal(tested.status, 200, JSON.stringify(tested.json));
  assert.equal((tested.json?.health as { ok: boolean }).ok, true);
  const enabled = await api(`/v1/marketplace/connections/${personalConn.id}/enable`, {
    method: "POST",
    cookie: user.cookie,
    body: { enabledApps: { "g3-code": false, openbot: true } },
  });
  assert.equal(enabled.status, 200, JSON.stringify(enabled.json));

  const other = await createDevboxUser("other@devspace.test", "other-pass-1");
  const stolen = await api(`/v1/marketplace/connections/${prodConn.id}`, { method: "DELETE", cookie: other.cookie });
  assert.equal(stolen.status, 404);
  const otherList = await api("/v1/marketplace/connections", { cookie: other.cookie });
  assert.equal(((otherList.json?.connections as unknown[]) ?? []).length, 0);

  const gateway = await api("/internal/gateway/session", {
    method: "POST",
    token: user.token,
    headers: { "x-devspace-gateway-secret": "test-gateway-secret" },
  });
  assert.equal(gateway.status, 200, JSON.stringify(gateway.json));
  const secrets = gateway.json?.connections as Array<{ slug?: string; authorization: string | null }>;
  const prodSecret = secrets.find((row) => row.slug === "aws_prod");
  const personalSecret = secrets.find((row) => row.slug === "aws_personal");
  assert.equal(prodSecret?.authorization, "Bearer cred-prod");
  assert.equal(personalSecret?.authorization, "Bearer cred-personal");
  const otherGateway = await api("/internal/gateway/session", {
    method: "POST",
    token: other.token,
    headers: { "x-devspace-gateway-secret": "test-gateway-secret" },
  });
  const otherSecrets = (otherGateway.json?.connections as Array<{ slug?: string }>) ?? [];
  assert.equal(otherSecrets.some((row) => row.slug === "aws_prod"), false);

  await prodMcp.close();
  await personalMcp.close();
});

test("C3 OAuth PKCE start, callback, and refresh", async () => {
  const oauth = await startMockOauth();
  const user = await createDevboxUser("oauth@devspace.test", "oauth-pass-1");
  await pool.query(
    `INSERT INTO mcp_catalogue_entries (
       id, slug, name, publisher, description, transport, auth, status, verification, origin, enabled, version
     ) VALUES (
       'mcp_fake_oauth', 'fake_oauth', 'Fake OAuth', 'DevSpace', 'test',
       $1::jsonb, $2::jsonb, 'unverified', '{}'::jsonb, 'admin', true, '1.0.0'
     )`,
    [
      JSON.stringify({ kind: "remote", url: `${oauth.url}/mcp` }),
      JSON.stringify({
        type: "oauth2",
        pkce: true,
        authorizationUrl: `${oauth.url}/authorize`,
        tokenUrl: `${oauth.url}/token`,
        wellKnown: `${oauth.url}/.well-known/oauth-authorization-server`,
        clientId: "devspace-mcp",
      }),
    ],
  );
  const created = await api("/v1/marketplace/connections", {
    method: "POST",
    cookie: user.cookie,
    body: { catalogueId: "mcp_fake_oauth", label: "Work OAuth" },
  });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  const id = (created.json?.connection as { id: string }).id;
  const start = await api(`/v1/marketplace/connections/${id}/oauth/start`, { method: "POST", cookie: user.cookie });
  assert.equal(start.status, 200, JSON.stringify(start.json));
  const authorizeUrl = String((start.json as { authorizeUrl: string }).authorizeUrl);
  assert.match(authorizeUrl, /code_challenge_method=S256/);
  const redirected = await fetch(authorizeUrl, { redirect: "manual" });
  assert.equal(redirected.status, 302);
  const location = redirected.headers.get("location") ?? "";
  const callbackPath = location.replace(base, "");
  const callback = await api(callbackPath);
  assert.equal(callback.status, 200, JSON.stringify(callback.json));
  const stored = await pool.query(`SELECT oauth_tokens_ciphertext FROM mcp_marketplace_connections WHERE id = $1`, [id]);
  assert.ok(stored.rows[0].oauth_tokens_ciphertext);
  assert.equal(String(stored.rows[0].oauth_tokens_ciphertext).includes("access-one"), false);
  assert.equal(JSON.stringify(callback.json).includes("access-one"), false);

  const refreshed = await api(`/v1/marketplace/connections/${id}/oauth/refresh`, { method: "POST", cookie: user.cookie });
  assert.equal(refreshed.status, 200, JSON.stringify(refreshed.json));
  assert.ok(oauth.refreshCount() >= 1);
  const after = await pool.query(`SELECT oauth_tokens_ciphertext FROM mcp_marketplace_connections WHERE id = $1`, [id]);
  assert.equal(String(after.rows[0].oauth_tokens_ciphertext).includes("access-two"), false);
  await oauth.close();
});

test("C4 mcp-config for both app formats includes a per-app token", async () => {
  const stub = await startMockMcp("sdk");
  const user = await createDevboxUser("sdk@devspace.test", "sdk-pass-1");
  await api("/v1/marketplace/connections", {
    method: "POST",
    cookie: user.cookie,
    body: { label: "SDK stub", url: stub.url, secret: "sdk-secret" },
  });
  const g3 = await api("/v1/apps/g3-code/mcp-config", { cookie: user.cookie });
  assert.equal(g3.status, 200, JSON.stringify(g3.json));
  const g3cfg = g3.json as {
    claudeCode?: { mcpServers: Record<string, { type: string; url: string; headers: { Authorization: string } }> };
    codex?: { toml: string };
    token: string;
  };
  assert.equal(g3cfg.claudeCode?.mcpServers.devspace.type, "http");
  assert.match(g3cfg.claudeCode?.mcpServers.devspace.headers.Authorization ?? "", /^Bearer dsp_/);
  assert.match(g3cfg.codex?.toml ?? "", /mcp_servers.devspace/);
  const ob = await api("/v1/apps/openbot/mcp-config", { cookie: user.cookie });
  assert.equal(ob.status, 200, JSON.stringify(ob.json));
  const obcfg = ob.json as { openbot?: { servers: Array<{ transport: string; url: string }> }; token: string };
  assert.equal(obcfg.openbot?.servers[0]?.transport, "streamable-http");
  assert.notEqual(g3cfg.token, obcfg.token);
  const g3Session = await api("/internal/gateway/session", {
    method: "POST",
    token: g3cfg.token,
    headers: { "x-devspace-gateway-secret": "test-gateway-secret" },
  });
  assert.equal(g3Session.status, 200);
  assert.equal(g3Session.json?.appId, "g3-code");
  const obSession = await api("/internal/gateway/session", {
    method: "POST",
    token: obcfg.token,
    headers: { "x-devspace-gateway-secret": "test-gateway-secret" },
  });
  assert.equal(obSession.json?.appId, "openbot");
  await stub.close();
});

test("C5 SSRF rejects private URLs when the allow-list is off", async () => {
  const previous = process.env.ALLOW_PRIVATE_MCP_URLS;
  process.env.ALLOW_PRIVATE_MCP_URLS = "false";
  const user = await createDevboxUser("ssrf@devspace.test", "ssrf-pass-1");
  const created = await api("/v1/marketplace/connections", {
    method: "POST",
    cookie: user.cookie,
    body: { label: "Evil", url: "http://127.0.0.1:9/mcp" },
  });
  assert.equal(created.status, 400);
  assert.match(String((created.json as { error?: string }).error), /internal or private|valid http/i);
  process.env.ALLOW_PRIVATE_MCP_URLS = previous;
});

test("C8 admin org-publish installs a skill for the company", async () => {
  const companyId = newId("co");
  await pool.query(`INSERT INTO companies (id, name) VALUES ($1,'Org Co') ON CONFLICT DO NOTHING`, [companyId]);
  const ownerId = newId("usr");
  const { hashPassword } = await import("better-auth/crypto");
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, "regionId", "devboxEnabled", "isOwner", "companyId")
     VALUES ($1,'Owner','owner-mkt@devspace.test',TRUE,'owner','local',TRUE,TRUE,$2)`,
    [ownerId, companyId],
  );
  await pool.query(`INSERT INTO user_emails (id, user_id, email, is_primary) VALUES ($1,$2,$3,TRUE)`, [
    newId("eml"),
    ownerId,
    "owner-mkt@devspace.test",
  ]);
  await pool.query(
    `INSERT INTO account (id, "accountId", "providerId", "userId", password) VALUES ($1,$2,'credential',$2,$3)`,
    [newId("acc"), ownerId, await hashPassword("owner-pass-1")],
  );
  await pool.query(`INSERT INTO user_auth_methods (user_id, provider_id, enabled) VALUES ($1,'password',TRUE)`, [ownerId]);
  const signed = await api("/api/auth/sign-in/email", {
    method: "POST",
    body: { email: "owner-mkt@devspace.test", password: "owner-pass-1" },
  });
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  const member = await createDevboxUser("member@devspace.test", "member-pass-1", companyId);
  const outsiderCompany = newId("co");
  await pool.query(`INSERT INTO companies (id, name) VALUES ($1,'Other Co')`, [outsiderCompany]);
  const outsider = await createDevboxUser("outsider@devspace.test", "out-pass-1", outsiderCompany);
  const skillId = newId("skl");
  await pool.query(
    `INSERT INTO skills_catalogue (
       id, slug, name, description, body, files, source_format, version, category, tags, metadata,
       visibility, status, origin, owner_user_id
     ) VALUES (
       $1,'org-skill','Org skill','org','# Org', '{}'::jsonb,'skill_md','1.0.0','general','{}','{}'::jsonb,
       'private','pending','upload',$2
     )`,
    [skillId, ownerId],
  );
  const published = await api(`/v1/admin/skills/${skillId}/org-publish`, {
    method: "POST",
    cookie: signed.cookie,
    body: { companyId, autoInstall: true },
  });
  assert.equal(published.status, 200, JSON.stringify(published.json));
  const installed = await api("/v1/skills/installed", { cookie: member.cookie });
  assert.equal(installed.status, 200);
  const slugs = ((installed.json?.skills as Array<{ slug: string }>) ?? []).map((row) => row.slug);
  assert.ok(slugs.includes("org-skill"));
  const outsiderInstalled = await api("/v1/skills/installed", { cookie: outsider.cookie });
  const outsiderSlugs = ((outsiderInstalled.json?.skills as Array<{ slug: string }>) ?? []).map((row) => row.slug);
  assert.equal(outsiderSlugs.includes("org-skill"), false);
});

test("C11 connection audit never stores secrets", async () => {
  const user = await createDevboxUser("audit@devspace.test", "audit-pass-1");
  await api("/v1/marketplace/connections", {
    method: "POST",
    cookie: user.cookie,
    body: { label: "Audit", url: "https://example.com/mcp", secret: "super-secret-token" },
  });
  const audit = await pool.query(`SELECT detail::text AS detail FROM mcp_connection_audit WHERE user_id = $1`, [user.userId]);
  assert.ok(audit.rowCount);
  for (const row of audit.rows) {
    assert.equal(String(row.detail).includes("super-secret-token"), false);
  }
});
