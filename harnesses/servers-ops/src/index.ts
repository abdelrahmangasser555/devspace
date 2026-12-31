import http from "node:http";
import {
  createHarnessMcpServer,
  loadManifest,
  readBearer,
  repoRootFrom,
  requireDevspaceAuth,
  StreamableHTTPServerTransport,
} from "@devspace/mcp-kit";
import { createApiCaller } from "./api.js";
import { registerTools } from "./tools.js";

const root = repoRootFrom(import.meta.url);
const manifest = loadManifest(root, "harnesses/servers-ops");
const port = Number(process.env.MCP_SERVERS_OPS_PORT ?? 3102);

const httpServer = http.createServer((req, res) => {
  handleServersOpsRequest(req, res).catch(() => {
    if (!res.headersSent) {
      res.writeHead(503, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "The servers harness could not complete this request." }));
    } else {
      res.end();
    }
  });
});

async function handleServersOpsRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
  if (url.pathname === "/health" || url.pathname === "/ready") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, service: "harness-servers-ops" }));
    return;
  }
  if (url.pathname === "/metrics") {
    res.writeHead(200, { "content-type": "text/plain; version=0.0.4" });
    res.end("# TYPE devspace_http_inflight gauge\ndevspace_http_inflight 0\n");
    return;
  }
  if (url.pathname !== "/mcp") {
    res.writeHead(404).end();
    return;
  }
  const identity = await requireDevspaceAuth(req, res);
  if (!identity) return;
  const token = readBearer(req) ?? "";
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const raw = Buffer.concat(chunks).toString("utf8");
  let parsed: unknown;
  try {
    parsed = raw.trim() ? JSON.parse(raw) : undefined;
  } catch {
    res.writeHead(400, { "content-type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32700, message: "Parse error" }, id: null }));
    return;
  }
  if (parsed !== undefined && (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))) {
    res.writeHead(400, { "content-type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32600, message: "Invalid Request" }, id: null }));
    return;
  }
  const server = createHarnessMcpServer("devspace-servers-ops", manifest.version);
  registerTools(server, identity.userId, createApiCaller(token));
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, parsed);
}

httpServer.listen(port, "0.0.0.0", () => {
  console.log(`harness-servers-ops MCP listening on :${port}`);
});
