export type JsonRpc = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code: number; message: string };
};

export function parseMcpPayload(text: string): JsonRpc {
  const dataLine = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith("data:"));
  const payload = dataLine ? dataLine.slice(5).trim() : text;
  return payload ? (JSON.parse(payload) as JsonRpc) : {};
}

export async function mcpRpc(
  url: string,
  headers: Record<string, string>,
  method: string,
  params: Record<string, unknown> = {},
  id: string | number = 1,
): Promise<JsonRpc> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`MCP ${method} failed (${response.status}): ${text}`);
  }
  return parseMcpPayload(text);
}

export async function initializeMcp(url: string, headers: Record<string, string>): Promise<void> {
  await mcpRpc(url, headers, "initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "devspace-gateway", version: "0.1.0" },
  });
}

export type McpTool = {
  name: string;
  description?: string;
  inputSchema?: unknown;
};

export async function listMcpTools(url: string, headers: Record<string, string>): Promise<McpTool[]> {
  await initializeMcp(url, headers);
  const listed = await mcpRpc(url, headers, "tools/list", {}, 2);
  const tools = (listed.result as { tools?: McpTool[] } | undefined)?.tools;
  return Array.isArray(tools) ? tools : [];
}

export async function callMcpTool(
  url: string,
  headers: Record<string, string>,
  name: string,
  args: Record<string, unknown>,
): Promise<JsonRpc> {
  await initializeMcp(url, headers);
  return mcpRpc(url, headers, "tools/call", { name, arguments: args }, 3);
}
