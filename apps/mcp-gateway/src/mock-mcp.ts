import http from "node:http";

export type MockMcpOptions = {
  name: string;
  tools: Array<{ name: string; description?: string }>;
  onCall?: (tool: string, args: Record<string, unknown>, authorization: string | undefined) => unknown;
  requireAuthorization?: string;
};

export type MockMcp = {
  url: string;
  authorizations: string[];
  close: () => Promise<void>;
};

export async function startMockMcp(options: MockMcpOptions): Promise<MockMcp> {
  const authorizations: string[] = [];
  const server = http.createServer(async (req, res) => {
    if (req.url === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, service: options.name }));
      return;
    }
    if (req.url !== "/mcp" || req.method !== "POST") {
      res.writeHead(404).end();
      return;
    }
    const authorization = typeof req.headers.authorization === "string" ? req.headers.authorization : undefined;
    authorizations.push(authorization ?? "");
    if (options.requireAuthorization && authorization !== options.requireAuthorization) {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "unauthorized" }));
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as {
      id?: number;
      method?: string;
      params?: { name?: string; arguments?: Record<string, unknown> };
    };
    if (body.method === "notifications/initialized") {
      res.writeHead(202).end();
      return;
    }
    let result: unknown = {};
    if (body.method === "initialize") {
      result = {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: options.name, version: "0.0.1" },
      };
    } else if (body.method === "tools/list") {
      result = {
        tools: options.tools.map((tool) => ({
          name: tool.name,
          description: tool.description ?? tool.name,
          inputSchema: { type: "object", properties: {} },
        })),
      };
    } else if (body.method === "tools/call") {
      const tool = body.params?.name ?? "";
      const args = body.params?.arguments ?? {};
      const value = options.onCall ? options.onCall(tool, args, authorization) : { tool, authorization };
      result = { content: [{ type: "text", text: JSON.stringify(value) }] };
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id ?? null, result }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("mock mcp failed");
  return {
    url: `http://127.0.0.1:${address.port}/mcp`,
    authorizations,
    close: () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
