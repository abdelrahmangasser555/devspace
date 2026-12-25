import http from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import pg from "pg";
import { requireDevspaceAuth } from "./index.js";

export { McpServer, StreamableHTTPServerTransport };

export type HarnessToolRegistrar = (server: McpServer, userId: string) => void;

export function createHarnessMcpServer(name: string, version: string): McpServer {
  return new McpServer({ name, version });
}

export function startHarnessHttpServer(options: {
  name: string;
  version: string;
  port: number;
  service: string;
  register: HarnessToolRegistrar;
}): http.Server {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const httpServer = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${options.port}`);
    if (url.pathname === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, service: options.service }));
      return;
    }
    if (url.pathname !== "/mcp") {
      res.writeHead(404).end();
      return;
    }
    const identity = await requireDevspaceAuth(pool, req, res);
    if (!identity) return;

    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks).toString("utf8");
    const parsed = raw ? JSON.parse(raw) : undefined;

    const server = new McpServer({ name: options.name, version: options.version });
    options.register(server, identity.userId);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, parsed);
  });

  httpServer.listen(options.port, "0.0.0.0", () => {
    console.log(`${options.service} MCP listening on :${options.port}`);
  });
  return httpServer;
}
