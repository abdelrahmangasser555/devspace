import http from "node:http";
import { harnessUrl, loadRegistry, repoRootFrom } from "@devspace/mcp-kit";
import type { GatewayConnectionSecret, GatewaySessionResponse } from "@devspace/contracts";
import { callMcpTool, listMcpTools, type JsonRpc, type McpTool } from "./mcp-http.js";

export type GatewayHarness = {
  id: string;
  url: string;
};

export type GatewayOptions = {
  apiUrl?: string;
  gatewaySecret?: string;
  cloudUrl?: string | null;
  harnesses?: GatewayHarness[];
};

type Backend = {
  key: string;
  url: string;
  headers: Record<string, string>;
};

export function gatewayName(): string {
  return "mcp-gateway";
}

function apiBase(options: GatewayOptions): string {
  return (options.apiUrl ?? process.env.API_URL ?? process.env.BETTER_AUTH_URL ?? "http://127.0.0.1:3001").replace(
    /\/$/,
    "",
  );
}

function gatewaySecret(options: GatewayOptions): string {
  return options.gatewaySecret ?? process.env.GATEWAY_INTERNAL_SECRET ?? "local-gateway-internal-secret";
}

function defaultHarnesses(): GatewayHarness[] {
  try {
    const root = repoRootFrom(import.meta.url);
    return loadRegistry(root).harnesses.map((entry) => ({
      id: entry.id,
      url: harnessUrl(entry.port),
    }));
  } catch {
    return [];
  }
}

function defaultCloudUrl(): string | null {
  if (process.env.CLOUD_MCP_URL === "") return null;
  return process.env.CLOUD_MCP_URL ?? "http://127.0.0.1:3201/mcp";
}

function readBearer(header: string | undefined): string | null {
  if (!header?.toLowerCase().startsWith("bearer ")) return null;
  const token = header.slice(7).trim();
  return token || null;
}

function toolKey(backendKey: string, toolName: string): string {
  return `${backendKey}:${toolName}`;
}

function splitToolKey(name: string): { backendKey: string; toolName: string } | null {
  const match = /^(harness:[^:]+|cloud:cloud|conn:[^:]+):(.+)$/.exec(name);
  if (!match) return null;
  return { backendKey: match[1], toolName: match[2] };
}

async function loadSession(options: GatewayOptions, token: string): Promise<GatewaySessionResponse | null> {
  const response = await fetch(`${apiBase(options)}/internal/gateway/session`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "x-devspace-gateway-secret": gatewaySecret(options),
    },
  });
  if (!response.ok) return null;
  return (await response.json()) as GatewaySessionResponse;
}

function backendsFor(options: GatewayOptions, token: string, connections: GatewayConnectionSecret[]): Backend[] {
  const backends: Backend[] = [];
  const harnesses = options.harnesses ?? defaultHarnesses();
  for (const harness of harnesses) {
    backends.push({
      key: `harness:${harness.id}`,
      url: harness.url,
      headers: { authorization: `Bearer ${token}` },
    });
  }
  const cloudUrl = options.cloudUrl === undefined ? defaultCloudUrl() : options.cloudUrl;
  if (cloudUrl) {
    backends.push({
      key: "cloud:cloud",
      url: cloudUrl,
      headers: { authorization: `Bearer ${token}` },
    });
  }
  for (const connection of connections) {
    const headers: Record<string, string> = {};
    if (connection.authorization) headers.authorization = connection.authorization;
    backends.push({
      key: `conn:${connection.id}`,
      url: connection.url,
      headers,
    });
  }
  return backends;
}

async function listAggregatedTools(backends: Backend[]): Promise<McpTool[]> {
  const tools: McpTool[] = [];
  for (const backend of backends) {
    try {
      const listed = await listMcpTools(backend.url, backend.headers);
      for (const tool of listed) {
        tools.push({
          ...tool,
          name: toolKey(backend.key, tool.name),
          description: tool.description ? `${tool.description} (${backend.key})` : `Tool from ${backend.key}`,
        });
      }
    } catch {
      // A backend that is down should not hide the rest of the user's tools.
    }
  }
  return tools;
}

function jsonRpcResult(id: JsonRpc["id"], result: unknown): JsonRpc {
  return { jsonrpc: "2.0", id: id ?? null, result };
}

function jsonRpcError(id: JsonRpc["id"], code: number, message: string): JsonRpc {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

async function handleMcp(backends: Backend[], body: JsonRpc): Promise<JsonRpc | null> {
  const method = body.method ?? "";

  if (method === "initialize") {
    return jsonRpcResult(body.id, {
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "devspace-gateway", version: "0.1.0" },
    });
  }
  if (method === "notifications/initialized") return null;
  if (method === "ping") return jsonRpcResult(body.id, {});
  if (method === "tools/list") {
    return jsonRpcResult(body.id, { tools: await listAggregatedTools(backends) });
  }
  if (method === "tools/call") {
    const name = typeof body.params?.name === "string" ? body.params.name : "";
    const args =
      body.params?.arguments && typeof body.params.arguments === "object"
        ? (body.params.arguments as Record<string, unknown>)
        : {};
    const parsed = splitToolKey(name);
    if (!parsed) return jsonRpcError(body.id, -32602, "Unknown tool.");
    const backend = backends.find((item) => item.key === parsed.backendKey);
    if (!backend) return jsonRpcError(body.id, -32602, "Unknown tool.");
    try {
      const called = await callMcpTool(backend.url, backend.headers, parsed.toolName, args);
      if (called.error) return jsonRpcError(body.id, called.error.code, called.error.message);
      return jsonRpcResult(body.id, called.result ?? {});
    } catch (error) {
      return jsonRpcError(body.id, -32000, error instanceof Error ? error.message : "Tool call failed.");
    }
  }
  return jsonRpcError(body.id, -32601, `Method ${method} is not supported.`);
}

async function readBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

export function createGatewayServer(options: GatewayOptions = {}): http.Server {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, service: gatewayName() }));
      return;
    }
    if (url.pathname !== "/mcp") {
      res.writeHead(404).end();
      return;
    }
    if (req.method !== "POST") {
      res.writeHead(405, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "POST required." }));
      return;
    }
    const token = readBearer(req.headers.authorization);
    if (!token) {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "A valid DevSpace token is required." }));
      return;
    }
    const session = await loadSession(options, token);
    if (!session) {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "This DevSpace token is invalid or revoked." }));
      return;
    }
    let parsed: JsonRpc;
    try {
      const raw = await readBody(req);
      parsed = raw ? (JSON.parse(raw) as JsonRpc) : {};
    } catch {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Invalid JSON." }));
      return;
    }
    const result = await handleMcp(backendsFor(options, token, session.connections), parsed);
    if (!result) {
      res.writeHead(202).end();
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(result));
  });
}

export async function buildGateway(options: GatewayOptions = {}) {
  const server = createGatewayServer(options);
  return {
    server,
    async listen(port: number, host = "127.0.0.1") {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => resolve());
      });
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("gateway failed to bind");
      return `http://${host}:${address.port}`;
    },
    async close() {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}

const invoked = process.argv[1]?.includes("mcp-gateway");
if (invoked && process.env.MCP_GATEWAY_START === "1") {
  const port = Number(process.env.MCP_GATEWAY_PORT ?? 3200);
  const gateway = await buildGateway();
  await gateway.listen(port, "0.0.0.0");
  console.log(`mcp-gateway listening on :${port}`);
}
