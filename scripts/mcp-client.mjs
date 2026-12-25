export async function mcpRpc(url, token, method, params, id = 1) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`MCP ${method} failed (${response.status}): ${text}`);
  }
  const dataLine = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith("data:"));
  const payload = dataLine ? dataLine.slice(5).trim() : text;
  return JSON.parse(payload);
}

export async function listTools(url, token) {
  await mcpRpc(url, token, "initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "devspace-check", version: "0" },
  });
  const listed = await mcpRpc(url, token, "tools/list", {}, 2);
  return listed.result?.tools ?? [];
}

export async function callTool(url, token, name, args) {
  return mcpRpc(url, token, "tools/call", { name, arguments: args }, 3);
}
