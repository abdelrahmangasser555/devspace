import http from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createPool, newId, type DbPool } from "@devspace/db";
import { z } from "zod";
import { normalizeCloudPath } from "./paths.js";

export type CloudOptions = {
  apiUrl?: string;
  pool?: DbPool;
};

export function cloudName(): string {
  return "cloud";
}

function apiBase(options: CloudOptions): string {
  return (options.apiUrl ?? process.env.API_URL ?? process.env.BETTER_AUTH_URL ?? "http://127.0.0.1:3001").replace(
    /\/$/,
    "",
  );
}

function readBearer(header: string | undefined): string | null {
  if (!header?.toLowerCase().startsWith("bearer ")) return null;
  const token = header.slice(7).trim();
  return token || null;
}

async function verifyToken(options: CloudOptions, token: string): Promise<{ userId: string } | null> {
  const response = await fetch(`${apiBase(options)}/internal/harness/token`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  const body = (await response.json()) as { userId?: string };
  return body.userId ? { userId: body.userId } : null;
}

function registerCloudTools(server: McpServer, pool: DbPool, userId: string) {
  server.tool("list_files", "List files stored in the user's DevSpace cloud.", {}, async () => {
    const result = await pool.query(`SELECT path, updated_at FROM cloud_files WHERE user_id = $1 ORDER BY path ASC`, [
      userId,
    ]);
    return {
      content: [{ type: "text", text: JSON.stringify(result.rows.map((row) => row.path)) }],
    };
  });

  server.tool(
    "read_file",
    "Read one file from the user's DevSpace cloud.",
    { path: z.string() },
    async ({ path }) => {
      const safe = normalizeCloudPath(path);
      if (!safe) return { content: [{ type: "text", text: "Invalid path." }], isError: true };
      const result = await pool.query(`SELECT content FROM cloud_files WHERE user_id = $1 AND path = $2`, [
        userId,
        safe,
      ]);
      if (!result.rowCount) return { content: [{ type: "text", text: "File not found." }], isError: true };
      return { content: [{ type: "text", text: result.rows[0].content }] };
    },
  );

  server.tool(
    "write_file",
    "Write one file in the user's DevSpace cloud.",
    { path: z.string(), content: z.string() },
    async ({ path, content }) => {
      const safe = normalizeCloudPath(path);
      if (!safe) return { content: [{ type: "text", text: "Invalid path." }], isError: true };
      await pool.query(
        `INSERT INTO cloud_files (id, user_id, path, content, updated_at)
         VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (user_id, path)
         DO UPDATE SET content = EXCLUDED.content, updated_at = now()`,
        [newId("cld"), userId, safe, content],
      );
      return { content: [{ type: "text", text: `wrote ${safe}` }] };
    },
  );

  server.tool("delete_file", "Delete one file from the user's DevSpace cloud.", { path: z.string() }, async ({ path }) => {
    const safe = normalizeCloudPath(path);
    if (!safe) return { content: [{ type: "text", text: "Invalid path." }], isError: true };
    const result = await pool.query(`DELETE FROM cloud_files WHERE user_id = $1 AND path = $2 RETURNING id`, [
      userId,
      safe,
    ]);
    if (!result.rowCount) return { content: [{ type: "text", text: "File not found." }], isError: true };
    return { content: [{ type: "text", text: `deleted ${safe}` }] };
  });
}

export function createCloudServer(options: CloudOptions = {}): { server: http.Server; pool: DbPool; ownsPool: boolean } {
  const ownsPool = !options.pool;
  const pool = options.pool ?? createPool(process.env.DATABASE_URL);
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, service: cloudName() }));
      return;
    }
    if (url.pathname !== "/mcp") {
      res.writeHead(404).end();
      return;
    }
    const token = readBearer(typeof req.headers.authorization === "string" ? req.headers.authorization : undefined);
    if (!token) {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "A valid DevSpace token is required." }));
      return;
    }
    const identity = await verifyToken(options, token);
    if (!identity) {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "This DevSpace token is invalid or revoked." }));
      return;
    }

    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks).toString("utf8");
    const parsed = raw ? JSON.parse(raw) : undefined;

    const mcp = new McpServer({ name: "devspace-cloud", version: "0.1.0" });
    registerCloudTools(mcp, pool, identity.userId);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      void transport.close();
      void mcp.close();
    });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, parsed);
  });
  return { server, pool, ownsPool };
}

export async function buildCloud(options: CloudOptions = {}) {
  const built = createCloudServer(options);
  return {
    server: built.server,
    async listen(port: number, host = "127.0.0.1") {
      await new Promise<void>((resolve, reject) => {
        built.server.once("error", reject);
        built.server.listen(port, host, () => resolve());
      });
      const address = built.server.address();
      if (!address || typeof address === "string") throw new Error("cloud failed to bind");
      return `http://${host}:${address.port}`;
    },
    async close() {
      await new Promise<void>((resolve, reject) => {
        built.server.close((error) => (error ? reject(error) : resolve()));
      });
      if (built.ownsPool) await built.pool.end();
    },
  };
}

const invoked = process.argv[1]?.includes("/cloud/");
if (invoked && process.env.CLOUD_START === "1") {
  const port = Number(process.env.CLOUD_PORT ?? 3201);
  const cloud = await buildCloud();
  await cloud.listen(port, "0.0.0.0");
  console.log(`cloud MCP listening on :${port}`);
}
