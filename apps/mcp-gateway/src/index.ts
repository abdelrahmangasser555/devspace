import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { harnessUrl, loadRegistry, repoRootFrom } from "@devspace/mcp-kit";
import type { GatewayConnectionSecret, GatewaySessionResponse } from "@devspace/contracts";
import {
  namespacedTool,
  planStdioSpawn,
  spawnConfinedStdio,
  splitGatewayTool,
  stdioToolsCall,
  stdioToolsList,
  type MarketplaceTransport,
} from "@devspace/mcp-marketplace";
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
  slug?: string;
  url: string;
  headers: Record<string, string>;
  extraEnv?: Record<string, string>;
  transport?: MarketplaceTransport;
  workspaceRoot?: string | null;
  connectionId?: string;
  unprefixed?: boolean;
  /** True for user-stored connections, which are checked against SSRF rules before each fetch. */
  external: boolean;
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
  const configured = options.gatewaySecret ?? process.env.GATEWAY_INTERNAL_SECRET?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new Error("GATEWAY_INTERNAL_SECRET must be set in production.");
  }
  return "local-gateway-internal-secret";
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

function toolKey(backend: Backend, toolName: string): string {
  if (backend.unprefixed) return toolName;
  if (backend.slug) return namespacedTool(backend.slug, toolName);
  return `${backend.key}:${toolName}`;
}

function findBackend(backends: Backend[], name: string): { backend: Backend; toolName: string } | null {
  const parsed = splitGatewayTool(name);
  if (parsed?.kind === "slug") {
    const slug = parsed.backendKey.slice("slug:".length);
    const backend = backends.find((item) => item.slug === slug);
    return backend ? { backend, toolName: parsed.toolName } : null;
  }
  if (parsed?.kind === "legacy") {
    const backend = backends.find((item) => item.key === parsed.backendKey);
    return backend ? { backend, toolName: parsed.toolName } : null;
  }
  if (backends.length === 1 && backends[0]?.unprefixed) {
    return { backend: backends[0], toolName: name };
  }
  return null;
}

class ApiUnavailableError extends Error {}

const SESSION_CACHE_TTL_MS = 2_000;
const SESSION_CACHE_MAX = 256;

type SessionCacheEntry = { expires: number; session: GatewaySessionResponse | null; inflight?: Promise<GatewaySessionResponse | null> };

type GatewayState = {
  options: GatewayOptions;
  sessionCache: Map<string, SessionCacheEntry>;
};

function rememberSession(cache: Map<string, SessionCacheEntry>, token: string, session: GatewaySessionResponse | null): void {
  if (cache.size >= SESSION_CACHE_MAX) {
    const now = Date.now();
    for (const [key, entry] of cache) {
      if (entry.expires <= now) cache.delete(key);
    }
    if (cache.size >= SESSION_CACHE_MAX) {
      const first = cache.keys().next().value;
      if (first) cache.delete(first);
    }
  }
  cache.set(token, { expires: Date.now() + SESSION_CACHE_TTL_MS, session });
}

/** Returns the session, null when the token is rejected, and throws ApiUnavailableError when the API cannot answer. */
async function loadSession(state: GatewayState, token: string): Promise<GatewaySessionResponse | null> {
  const now = Date.now();
  const cached = state.sessionCache.get(token);
  if (cached && cached.expires > now && !cached.inflight) return cached.session;
  if (cached?.inflight) return cached.inflight;

  const inflight = (async () => {
    let response: Response;
    try {
      response = await fetch(`${apiBase(state.options)}/internal/gateway/session`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "x-devspace-gateway-secret": gatewaySecret(state.options),
        },
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new ApiUnavailableError("The DevSpace API is unreachable.");
    }
    if (response.status === 401 || response.status === 403) {
      rememberSession(state.sessionCache, token, null);
      return null;
    }
    if (!response.ok) throw new ApiUnavailableError(`The DevSpace API answered ${response.status}.`);
    try {
      const body = (await response.json()) as GatewaySessionResponse;
      if (!body || typeof body !== "object" || !Array.isArray(body.connections)) {
        throw new Error("invalid session");
      }
      rememberSession(state.sessionCache, token, body);
      return body;
    } catch (error) {
      if (error instanceof ApiUnavailableError) throw error;
      throw new ApiUnavailableError("The DevSpace API returned an invalid session.");
    }
  })();

  state.sessionCache.set(token, { expires: now + SESSION_CACHE_TTL_MS, session: cached?.session ?? null, inflight });
  try {
    return await inflight;
  } catch (error) {
    const entry = state.sessionCache.get(token);
    if (entry?.inflight === inflight) state.sessionCache.delete(token);
    throw error;
  } finally {
    const entry = state.sessionCache.get(token);
    if (entry?.inflight === inflight) delete entry.inflight;
  }
}

function backendsFor(
  options: GatewayOptions,
  token: string,
  session: GatewaySessionResponse,
  filter?: { connectionId?: string },
): Backend[] {
  const backends: Backend[] = [];
  const harnesses = options.harnesses ?? defaultHarnesses();
  if (!filter?.connectionId) {
    for (const harness of harnesses) {
      backends.push({
        key: `harness:${harness.id}`,
        url: harness.url,
        headers: { authorization: `Bearer ${token}` },
        external: false,
      });
    }
    const cloudUrl = options.cloudUrl === undefined ? defaultCloudUrl() : options.cloudUrl;
    if (cloudUrl) {
      backends.push({
        key: "cloud:cloud",
        url: cloudUrl,
        headers: { authorization: `Bearer ${token}` },
        external: false,
      });
    }
  }
  for (const connection of session.connections) {
    if (filter?.connectionId && connection.id !== filter.connectionId) continue;
    const headers: Record<string, string> = { ...(connection.extraHeaders ?? {}) };
    if (connection.authorization) headers.authorization = connection.authorization;
    const transport = connection.transport ?? { kind: "remote" as const, url: connection.url };
    backends.push({
      key: `conn:${connection.id}`,
      slug: connection.slug,
      url: connection.url || transport.url || "",
      headers,
      extraEnv: connection.extraEnv,
      transport,
      workspaceRoot: connection.workspaceRoot,
      connectionId: connection.id,
      unprefixed: Boolean(filter?.connectionId),
      external: transport.kind !== "stdio",
    });
  }
  if (!filter?.connectionId) {
    for (const bridge of session.bridges ?? []) {
      backends.push({
        key: `bridge:${bridge.id}`,
        url: bridge.url,
        headers: bridge.authorization ? { authorization: bridge.authorization } : {},
        external: false,
      });
    }
  }
  return backends;
}

async function listBackendTools(backend: Backend): Promise<McpTool[]> {
  if (backend.transport?.kind === "stdio") {
    if (!backend.workspaceRoot) throw new Error("Stdio MCP needs the user workspace.");
    const plan = planStdioSpawn({
      transport: backend.transport,
      cwd: backend.workspaceRoot,
      extraEnv: backend.extraEnv,
      workspaceArg: backend.transport.package === "@modelcontextprotocol/server-filesystem" ? backend.workspaceRoot : undefined,
    });
    const session = spawnConfinedStdio({ key: backend.key, plan });
    const listed = await stdioToolsList(session);
    return listed.map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema }));
  }
  return listMcpTools(backend.url, backend.headers, { external: backend.external });
}

async function callBackend(
  backend: Backend,
  toolName: string,
  args: Record<string, unknown>,
): Promise<JsonRpc> {
  if (backend.transport?.kind === "stdio") {
    if (!backend.workspaceRoot) throw new Error("Stdio MCP needs the user workspace.");
    const plan = planStdioSpawn({
      transport: backend.transport,
      cwd: backend.workspaceRoot,
      extraEnv: backend.extraEnv,
      workspaceArg: backend.transport.package === "@modelcontextprotocol/server-filesystem" ? backend.workspaceRoot : undefined,
    });
    const session = spawnConfinedStdio({ key: backend.key, plan });
    return stdioToolsCall(session, toolName, args);
  }
  return callMcpTool(backend.url, backend.headers, toolName, args, { external: backend.external });
}

async function listAggregatedTools(backends: Backend[]): Promise<McpTool[]> {
  const tools: McpTool[] = [];
  for (const backend of backends) {
    try {
      const listed = await listBackendTools(backend);
      for (const tool of listed) {
        tools.push({
          ...tool,
          name: toolKey(backend, tool.name),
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function handleMcp(backends: Backend[], body: JsonRpc): Promise<JsonRpc | null> {
  const method = typeof body.method === "string" ? body.method : "";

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
    const found = findBackend(backends, name);
    if (!found) return jsonRpcError(body.id, -32602, "Unknown tool.");
    try {
      const called = await callBackend(found.backend, found.toolName, args);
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
  const state: GatewayState = { options, sessionCache: new Map() };
  return http.createServer((req, res) => {
    handleRequest(state, req, res).catch(() => {
      sendJson(res, 503, { error: "The MCP gateway could not complete this request." });
    });
  });
}

async function handleRequest(state: GatewayState, req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const options = state.options;
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/health" || url.pathname === "/ready") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, service: gatewayName() }));
      return;
    }
    if (url.pathname === "/metrics") {
      res.writeHead(200, { "content-type": "text/plain; version=0.0.4" });
      res.end(`# TYPE devspace_http_inflight gauge\ndevspace_http_inflight 0\n`);
      return;
    }
    const connMatch = /^\/mcp\/conn\/([^/]+)$/.exec(url.pathname);
    if (url.pathname !== "/mcp" && !connMatch) {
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
    const bodyPromise = readBody(req);
    let session: GatewaySessionResponse | null;
    try {
      session = await loadSession(state, token);
    } catch {
      await bodyPromise.catch(() => "");
      sendJson(res, 503, { error: "The DevSpace API is unavailable. Try again later." });
      return;
    }
    if (!session) {
      await bodyPromise.catch(() => "");
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "This DevSpace token is invalid or revoked." }));
      return;
    }
    let parsed: unknown;
    try {
      const raw = await bodyPromise;
      parsed = raw.trim() ? JSON.parse(raw) : {};
    } catch {
      sendJson(res, 400, jsonRpcError(null, -32700, "Parse error"));
      return;
    }
    if (!isPlainObject(parsed)) {
      sendJson(res, 400, jsonRpcError(null, -32600, "Invalid Request"));
      return;
    }
    const backends = backendsFor(options, token, session, connMatch ? { connectionId: decodeURIComponent(connMatch[1]!) } : undefined);
    const result = await handleMcp(backends, parsed as JsonRpc);
    if (!result) {
      res.writeHead(202).end();
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(result));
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

function isDirectRun(): boolean {
  const entry = process.argv[1];
  if (!entry || process.env.NODE_ENV === "test" || process.env.MCP_GATEWAY_START === "0") return false;
  try {
    return import.meta.url === pathToFileURL(path.resolve(entry)).href;
  } catch {
    return /mcp-gateway/.test(entry) && !/\.test\.[cm]?[jt]s$/.test(entry);
  }
}

if (isDirectRun()) {
  gatewaySecret({});
  const port = Number(process.env.MCP_GATEWAY_PORT ?? 3200);
  const gateway = await buildGateway();
  await gateway.listen(port, "0.0.0.0");
  console.log(`mcp-gateway listening on :${port}`);
}
