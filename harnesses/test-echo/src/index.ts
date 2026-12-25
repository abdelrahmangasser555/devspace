import http from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { requireDevspaceAuth } from "@devspace/mcp-kit";
import pg from "pg";
import { z } from "zod";

const port = Number(process.env.MCP_HARNESS_PORT ?? 3100);
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

function createServer(userId: string) {
  const server = new McpServer({ name: "devspace-test-echo", version: "0.1.0" });
  server.tool(
    "echo",
    "Echo a message back. Used to verify MCP wiring without an AI login.",
    { message: z.string() },
    async ({ message }) => ({
      content: [{ type: "text", text: `devspace:${userId}:${message}` }],
    }),
  );
  server.tool("ping", "Return pong if the DevSpace token is valid.", {}, async () => ({
    content: [{ type: "text", text: "pong" }],
  }));
  return server;
}

const httpServer = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
  if (url.pathname === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, service: "harness-test-echo" }));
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

  const server = createServer(identity.userId);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, parsed);
});

httpServer.listen(port, "0.0.0.0", () => {
  console.log(`test harness MCP listening on :${port}`);
});
