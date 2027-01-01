export type HttpMcpHeaders = Record<string, string>;

export type HttpMcpTool = { name: string; description?: string; inputSchema?: unknown };

const TIMEOUT_MS = 15_000;

export async function httpMcpRpc(
  url: string,
  headers: HttpMcpHeaders,
  method: string,
  params: Record<string, unknown> = {},
  id: number = 1,
): Promise<{ result?: unknown; error?: { code: number; message: string } }> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`MCP ${method} was redirected (${response.status}).`);
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`MCP ${method} failed with status ${response.status}.`);
  }
  const text = await response.text();
  const dataLine = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith("data:"));
  const payload = dataLine ? dataLine.slice(5).trim() : text;
  const parsed = JSON.parse(payload || "{}") as { result?: unknown; error?: { code: number; message: string } };
  return parsed;
}

export async function httpMcpToolsList(url: string, headers: HttpMcpHeaders): Promise<HttpMcpTool[]> {
  await httpMcpRpc(url, headers, "initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "devspace-marketplace", version: "0.1.0" },
  });
  const listed = await httpMcpRpc(url, headers, "tools/list", {}, 2);
  const tools = (listed.result as { tools?: HttpMcpTool[] } | undefined)?.tools;
  return Array.isArray(tools) ? tools : [];
}
