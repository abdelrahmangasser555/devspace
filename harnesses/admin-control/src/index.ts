import http from "node:http";
import pg from "pg";
import {
  createHarnessMcpServer,
  loadManifest,
  readBearer,
  repoRootFrom,
  requireDevspaceAuth,
} from "@devspace/mcp-kit";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { registerTools } from "./tools.js";

const root = repoRootFrom(import.meta.url);
const manifest = loadManifest(root, "harnesses/admin-control");
const port = Number(process.env.MCP_ADMIN_CONTROL_PORT ?? 3101);
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

const httpServer = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
  if (url.pathname === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, service: "harness-admin-control" }));
    return;
  }
  if (url.pathname !== "/mcp") {
    res.writeHead(404).end();
    return;
  }
  const identity = await requireDevspaceAuth(pool, req, res);
  if (!identity) return;
  const token = readBearer(req) ?? "";

  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const raw = Buffer.concat(chunks).toString("utf8");
  const parsed = raw ? JSON.parse(raw) : undefined;

  const server = createHarnessMcpServer("devspace-admin-control", manifest.version);
  registerTools(server, identity.userId, token);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, parsed);
});

httpServer.listen(port, "0.0.0.0", () => {
  console.log(`harness-admin-control MCP listening on :${port}`);
});
