import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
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

function parseMcpBody(raw: string): { ok: true; value: unknown } | { ok: false } {
  if (!raw.trim()) return { ok: true, value: undefined };
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

export function startAdminControlServer(options: { port?: number } = {}): http.Server {
  const port = options.port ?? Number(process.env.MCP_ADMIN_CONTROL_PORT ?? 3101);

  const httpServer = http.createServer((req, res) => {
    handleAdminRequest(port, req, res).catch(() => {
      if (!res.headersSent) {
        res.writeHead(503, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "The admin harness could not complete this request." }));
      } else {
        res.end();
      }
    });
  });

  httpServer.listen(port, "0.0.0.0", () => {
    console.log(`harness-admin-control MCP listening on :${port}`);
  });
  return httpServer;
}

async function handleAdminRequest(port: number, req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
    if (url.pathname === "/health" || url.pathname === "/ready") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, service: "harness-admin-control" }));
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
    // Admins may have their own devbox turned off; the API still checks admin permissions per tool.
    const identity = await requireDevspaceAuth(req, res, { requireDevbox: false });
    if (!identity) return;
    const token = readBearer(req) ?? "";

    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const parsed = parseMcpBody(Buffer.concat(chunks).toString("utf8"));
    if (!parsed.ok) {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32700, message: "Parse error" }, id: null }));
      return;
    }
    if (
      parsed.value !== undefined &&
      (typeof parsed.value !== "object" || parsed.value === null || Array.isArray(parsed.value))
    ) {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32600, message: "Invalid Request" }, id: null }));
      return;
    }

    const server = createHarnessMcpServer("devspace-admin-control", manifest.version);
    registerTools(server, identity.userId, token);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, parsed.value);
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

if (isDirectRun()) {
  startAdminControlServer();
}
