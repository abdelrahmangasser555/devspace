import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import { buildGateway } from "./index.js";
import { startMockMcp } from "./mock-mcp.js";

process.env.ALLOW_PRIVATE_MCP_URLS = "true";

type SessionUser = {
  token: string;
  userId: string;
  appId?: "g3-code" | "openbot" | null;
  connections: Array<{
    id: string;
    name: string;
    kind: "http-mcp";
    url: string;
    authorization: string | null;
    slug?: string;
  }>;
  bridges?: Array<{ id: "g3-code" | "openbot"; url: string; authorization: string | null }>;
};

async function startStubApi(users: SessionUser[], secret: string) {
  const server = http.createServer(async (req, res) => {
    if (req.url !== "/internal/gateway/session" || req.method !== "POST") {
      res.writeHead(404).end();
      return;
    }
    if (req.headers["x-devspace-gateway-secret"] !== secret) {
      res.writeHead(401).end();
      return;
    }
    const header = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
    const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
    const user = users.find((item) => item.token === token);
    if (!user) {
      res.writeHead(401).end();
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        userId: user.userId,
        tokenId: `tok_${user.userId}`,
        appId: user.appId ?? null,
        connections: user.connections,
        bridges: user.bridges ?? [],
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("stub api");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
  };
}

async function mcp(url: string, token: string, method: string, params: Record<string, unknown> = {}) {
  const started = performance.now();
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return { status: response.status, json: await response.json(), ms: performance.now() - started };
}

test("two slug connections expose distinct tool namespaces and credentials", async () => {
  const prod = await startMockMcp({
    name: "prod",
    tools: [{ name: "list_buckets" }],
    requireAuthorization: "Bearer cred-prod",
    onCall: (_tool, _args, authorization) => ({ authorization }),
  });
  const personal = await startMockMcp({
    name: "personal",
    tools: [{ name: "list_buckets" }],
    requireAuthorization: "Bearer cred-personal",
    onCall: (_tool, _args, authorization) => ({ authorization }),
  });
  const users: SessionUser[] = [
    {
      token: "dsp_user_a",
      userId: "usr_a",
      connections: [
        { id: "mcc_prod", name: "AWS prod", kind: "http-mcp", url: prod.url, authorization: "Bearer cred-prod", slug: "aws_prod" },
        {
          id: "mcc_personal",
          name: "AWS personal",
          kind: "http-mcp",
          url: personal.url,
          authorization: "Bearer cred-personal",
          slug: "aws_personal",
        },
      ],
    },
    { token: "dsp_user_b", userId: "usr_b", connections: [] },
  ];
  const api = await startStubApi(users, "secret");
  const gateway = await buildGateway({ apiUrl: api.url, gatewaySecret: "secret", harnesses: [], cloudUrl: null });
  try {
    const base = await gateway.listen(0);
    const listed = await mcp(`${base}/mcp`, "dsp_user_a", "tools/list");
    const names = (listed.json.result.tools as Array<{ name: string }>).map((tool) => tool.name).sort();
    assert.deepEqual(names, ["aws_personal__list_buckets", "aws_prod__list_buckets"]);
    const called = await mcp(`${base}/mcp`, "dsp_user_a", "tools/call", { name: "aws_prod__list_buckets", arguments: {} });
    assert.match(JSON.stringify(called.json), /cred-prod/);
    assert.equal(JSON.stringify(called.json).includes("cred-personal"), false);
    const other = await mcp(`${base}/mcp`, "dsp_user_b", "tools/list");
    const otherNames = (other.json.result.tools as Array<{ name: string }>).map((tool) => tool.name);
    assert.equal(otherNames.includes("aws_prod__list_buckets"), false);
    const perConn = await mcp(`${base}/mcp/conn/mcc_prod`, "dsp_user_a", "tools/list");
    const perNames = (perConn.json.result.tools as Array<{ name: string }>).map((tool) => tool.name);
    assert.deepEqual(perNames, ["list_buckets"]);
  } finally {
    await gateway.close();
    await api.close();
    await prod.close();
    await personal.close();
  }
});

test("official TypeScript SDK lists and calls tools through the gateway", async () => {
  const stub = await startMockMcp({
    name: "sdk",
    tools: [{ name: "ping" }],
    requireAuthorization: "Bearer sdk-secret",
    onCall: () => ({ ok: true }),
  });
  const users: SessionUser[] = [
    {
      token: "dsp_sdk",
      userId: "usr_sdk",
      connections: [{ id: "mcc_sdk", name: "SDK", kind: "http-mcp", url: stub.url, authorization: "Bearer sdk-secret", slug: "sdk_stub" }],
    },
  ];
  const api = await startStubApi(users, "secret");
  const gateway = await buildGateway({ apiUrl: api.url, gatewaySecret: "secret", harnesses: [], cloudUrl: null });
  try {
    const base = await gateway.listen(0);
    const transport: Transport = {
      async start() {},
      async close() {},
      async send(message: JSONRPCMessage) {
        const response = await fetch(`${base}/mcp`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: "Bearer dsp_sdk" },
          body: JSON.stringify(message),
        });
        if (response.status === 202) return;
        const text = await response.text();
        if (!text.trim()) return;
        const json = JSON.parse(text) as JSONRPCMessage;
        transport.onmessage?.(json);
      },
    };
    const client = new Client({ name: "devspace-test", version: "0.1.0" });
    await client.connect(transport);
    const listed = await client.listTools();
    assert.ok(listed.tools.some((tool) => tool.name === "sdk_stub__ping"));
    const called = await client.callTool({ name: "sdk_stub__ping", arguments: {} });
    assert.match(JSON.stringify(called), /ok/);
    await client.close();
  } finally {
    await gateway.close();
    await api.close();
    await stub.close();
  }
});

test("gateway overhead p95 for a local stub tool call is under 30ms", async () => {
  const stub = await startMockMcp({
    name: "fast",
    tools: [{ name: "ping" }],
    onCall: () => ({ ok: true }),
  });
  const users: SessionUser[] = [
    {
      token: "dsp_fast",
      userId: "usr_fast",
      connections: [{ id: "mcc_fast", name: "Fast", kind: "http-mcp", url: stub.url, authorization: null, slug: "fast" }],
    },
  ];
  const api = await startStubApi(users, "secret");
  const gateway = await buildGateway({ apiUrl: api.url, gatewaySecret: "secret", harnesses: [], cloudUrl: null });
  try {
    const base = await gateway.listen(0);
    for (let i = 0; i < 15; i++) {
      await mcp(`${base}/mcp`, "dsp_fast", "tools/call", { name: "fast__ping", arguments: {} });
    }
    const samples: number[] = [];
    for (let i = 0; i < 40; i++) {
      const directStart = performance.now();
      await fetch(stub.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "ping", arguments: {} } }),
      });
      const direct = performance.now() - directStart;
      const via = await mcp(`${base}/mcp`, "dsp_fast", "tools/call", { name: "fast__ping", arguments: {} });
      samples.push(Math.max(0, via.ms - direct));
    }
    samples.sort((a, b) => a - b);
    const p95 = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.95))]!;
    console.log(`C6 gateway overhead p95=${p95}ms (n=${samples.length})`);
    assert.ok(p95 < 30, `p95 ${p95}ms`);
  } finally {
    await gateway.close();
    await api.close();
    await stub.close();
  }
});
