import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { buildGateway, gatewayName } from "./index.js";
import { startMockMcp } from "./mock-mcp.js";

// Existing fixtures use mock MCP servers on 127.0.0.1. SSRF tests below unset this.
process.env.ALLOW_PRIVATE_MCP_URLS = "true";

type SessionUser = {
  token: string;
  userId: string;
  connections: Array<{
    id: string;
    name: string;
    kind: "http-mcp" | "google-drive";
    url: string;
    authorization: string | null;
  }>;
};

async function startStubApi(users: SessionUser[], secret: string) {
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    if (req.url !== "/internal/gateway/session" || req.method !== "POST") {
      res.writeHead(404).end();
      return;
    }
    if (req.headers["x-devspace-gateway-secret"] !== secret) {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Gateway authentication is required." }));
      return;
    }
    const header = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
    const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
    const user = users.find((item) => item.token === token);
    if (!user) {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "This DevSpace token is invalid or revoked." }));
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ userId: user.userId, tokenId: `tok_${user.userId}`, connections: user.connections }));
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
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null };
}

test("gateway skeleton answers health", async () => {
  const gateway = await buildGateway({ harnesses: [], cloudUrl: null, apiUrl: "http://127.0.0.1:9" });
  const base = await gateway.listen(0);
  const response = await fetch(`${base}/health`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).service, gatewayName());
  await gateway.close();
});

test("one connection is visible to both T3 Code and OpenBot clients", async () => {
  const secret = "test-gateway-secret";
  const external = await startMockMcp({
    name: "public-drive",
    tools: [{ name: "search_files" }],
    requireAuthorization: "Bearer drive-secret",
    onCall: (_tool, _args, authorization) => ({ authorization }),
  });
  const harness = await startMockMcp({
    name: "harness",
    tools: [{ name: "echo" }],
    requireAuthorization: "Bearer dsp_user_a",
    onCall: (_tool, args) => args,
  });
  const cloud = await startMockMcp({
    name: "cloud",
    tools: [{ name: "list_files" }],
    requireAuthorization: "Bearer dsp_user_a",
  });
  const users: SessionUser[] = [
    {
      token: "dsp_user_a",
      userId: "usr_a",
      connections: [
        {
          id: "mcp_drive",
          name: "Drive",
          kind: "google-drive",
          url: external.url,
          authorization: "Bearer drive-secret",
        },
      ],
    },
    { token: "dsp_user_b", userId: "usr_b", connections: [] },
  ];
  const api = await startStubApi(users, secret);
  const gateway = await buildGateway({
    apiUrl: api.url,
    gatewaySecret: secret,
    harnesses: [{ id: "test-echo", url: harness.url }],
    cloudUrl: cloud.url,
  });
  const base = await gateway.listen(0);
  const mcpUrl = `${base}/mcp`;

  const t3 = await mcp(mcpUrl, "dsp_user_a", "tools/list");
  const openbot = await mcp(mcpUrl, "dsp_user_a", "tools/list");
  assert.equal(t3.status, 200);
  assert.equal(openbot.status, 200);
  const t3Names = (t3.json.result.tools as Array<{ name: string }>).map((tool) => tool.name).sort();
  const openbotNames = (openbot.json.result.tools as Array<{ name: string }>).map((tool) => tool.name).sort();
  assert.deepEqual(t3Names, openbotNames);
  assert.deepEqual(t3Names, ["cloud:cloud:list_files", "conn:mcp_drive:search_files", "harness:test-echo:echo"]);

  const called = await mcp(mcpUrl, "dsp_user_a", "tools/call", {
    name: "conn:mcp_drive:search_files",
    arguments: { q: "notes" },
  });
  assert.equal(called.status, 200);
  assert.match(JSON.stringify(called.json), /drive-secret/);
  assert.equal(
    external.authorizations.some((value) => value.includes("dsp_")),
    false,
  );
  assert.ok(harness.authorizations.every((value) => value === "Bearer dsp_user_a"));
  assert.ok(cloud.authorizations.every((value) => value === "Bearer dsp_user_a"));

  const other = await mcp(mcpUrl, "dsp_user_b", "tools/list");
  const otherNames = (other.json.result.tools as Array<{ name: string }>).map((tool) => tool.name);
  assert.equal(otherNames.includes("conn:mcp_drive:search_files"), false);

  const unauth = await mcp(mcpUrl, null, "tools/list");
  assert.equal(unauth.status, 401);

  await gateway.close();
  await api.close();
  await external.close();
  await harness.close();
  await cloud.close();
});

test("gateway never forwards a DevSpace token to a third-party MCP", async () => {
  const secret = "test-gateway-secret";
  const external = await startMockMcp({
    name: "public-mcp",
    tools: [{ name: "ping" }],
    onCall: (_tool, _args, authorization) => ({ authorization: authorization ?? null }),
  });
  const users: SessionUser[] = [
    {
      token: "dsp_secret_token",
      userId: "usr_a",
      connections: [
        {
          id: "mcp_public",
          name: "Public",
          kind: "http-mcp",
          url: external.url,
          authorization: null,
        },
      ],
    },
  ];
  const api = await startStubApi(users, secret);
  const gateway = await buildGateway({
    apiUrl: api.url,
    gatewaySecret: secret,
    harnesses: [],
    cloudUrl: null,
  });
  const base = await gateway.listen(0);
  const listed = await mcp(`${base}/mcp`, "dsp_secret_token", "tools/list");
  assert.equal(listed.status, 200);
  await mcp(`${base}/mcp`, "dsp_secret_token", "tools/call", { name: "conn:mcp_public:ping", arguments: {} });
  assert.equal(
    external.authorizations.some((value) => value.includes("dsp_secret_token")),
    false,
  );
  await gateway.close();
  await api.close();
  await external.close();
});
