import { checkConnectionUrl } from "./connection-url.js";

export type JsonRpc = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code: number; message: string };
};

export type McpCallOptions = {
  /** User-stored connections are untrusted: re-check the URL and never follow redirects. */
  external?: boolean;
};

export const MCP_FETCH_TIMEOUT_MS = 15_000;

export function parseMcpPayload(text: string): JsonRpc {
  const dataLine = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith("data:"));
  const payload = dataLine ? dataLine.slice(5).trim() : text;
  if (!payload) return {};
  const parsed: unknown = JSON.parse(payload);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("MCP server returned an invalid response.");
  }
  return parsed as JsonRpc;
}

export async function mcpRpc(
  url: string,
  headers: Record<string, string>,
  method: string,
  params: Record<string, unknown> = {},
  id: string | number = 1,
  options: McpCallOptions = {},
): Promise<JsonRpc> {
  if (options.external) {
    const checked = await checkConnectionUrl(url);
    if (!checked.ok) throw new Error(`Connection URL rejected: ${checked.reason}`);
  }
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...headers,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      // Never follow redirects: a public URL could redirect into a private address.
      redirect: options.external ? "manual" : "follow",
      signal: AbortSignal.timeout(MCP_FETCH_TIMEOUT_MS),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "TimeoutError" || name === "AbortError") {
      throw new Error(`MCP ${method} timed out.`);
    }
    throw new Error(`MCP ${method} could not reach the server.`);
  }
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`MCP ${method} was redirected (${response.status}); redirects are not followed.`);
  }
  if (response.type === "opaqueredirect") {
    throw new Error(`MCP ${method} was redirected; redirects are not followed.`);
  }
  if (!response.ok) {
    // Never echo the upstream body: it may contain internal data.
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`MCP ${method} failed with status ${response.status}.`);
  }
  const text = await response.text();
  try {
    return parseMcpPayload(text);
  } catch {
    throw new Error(`MCP ${method} returned an invalid response.`);
  }
}

export async function initializeMcp(
  url: string,
  headers: Record<string, string>,
  options: McpCallOptions = {},
): Promise<void> {
  await mcpRpc(
    url,
    headers,
    "initialize",
    {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "devspace-gateway", version: "0.1.0" },
    },
    1,
    options,
  );
}

export type McpTool = {
  name: string;
  description?: string;
  inputSchema?: unknown;
};

export async function listMcpTools(
  url: string,
  headers: Record<string, string>,
  options: McpCallOptions = {},
): Promise<McpTool[]> {
  await initializeMcp(url, headers, options);
  const listed = await mcpRpc(url, headers, "tools/list", {}, 2, options);
  const tools = (listed.result as { tools?: McpTool[] } | undefined)?.tools;
  return Array.isArray(tools) ? tools : [];
}

export async function callMcpTool(
  url: string,
  headers: Record<string, string>,
  name: string,
  args: Record<string, unknown>,
  options: McpCallOptions = {},
): Promise<JsonRpc> {
  await initializeMcp(url, headers, options);
  return mcpRpc(url, headers, "tools/call", { name, arguments: args }, 3, options);
}
