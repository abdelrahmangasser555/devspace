import http from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { readBearer, requireDevspaceAuth } from "./index.js";

export { McpServer, StreamableHTTPServerTransport };

export type HarnessToolRegistrar = (server: McpServer, userId: string, token?: string) => void;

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
  const httpServer = http.createServer((req, res) => {
    handleHarnessRequest(options, req, res).catch(() => {
      if (!res.headersSent) {
        res.writeHead(503, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "The harness could not complete this request." }));
      } else {
        res.end();
      }
    });
  });

  httpServer.listen(options.port, "0.0.0.0", () => {
    console.log(`${options.service} MCP listening on :${options.port}`);
  });
  return httpServer;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function handleHarnessRequest(
  options: { name: string; version: string; port: number; service: string; register: HarnessToolRegistrar },
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${options.port}`);
    if (url.pathname === "/health" || url.pathname === "/ready") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, service: options.service }));
      return;
    }
    if (url.pathname === "/metrics") {
      res.writeHead(200, { "content-type": "text/plain; version=0.0.4" });
      res.end(`# TYPE devspace_http_inflight gauge\ndevspace_http_inflight 0\n`);
      return;
    }
    if (url.pathname !== "/mcp") {
      res.writeHead(404).end();
      return;
    }
    const identity = await requireDevspaceAuth(req, res);
    if (!identity) return;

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
    if (parsed !== undefined && !isPlainObject(parsed)) {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32600, message: "Invalid Request" }, id: null }));
      return;
    }

    const server = new McpServer({ name: options.name, version: options.version });
    options.register(server, identity.userId, readBearer(req) ?? "");
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, parsed);
}
