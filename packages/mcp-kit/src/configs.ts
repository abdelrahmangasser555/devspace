import type { HarnessRegistry } from "./manifest.js";

export type GeneratedMcpConfigs = {
  claudeCode: { mcpServers: Record<string, { type: "http"; url: string; headers: { Authorization: string } }> };
  cursor: { mcpServers: Record<string, { url: string; headers: { Authorization: string } }> };
  openbot: {
    servers: Array<{
      name: string;
      transport: "streamable-http";
      url: string;
      headers: { Authorization: string };
    }>;
  };
  codexToml: string;
};

export function gatewayMcpUrl(host = "127.0.0.1"): string {
  if (process.env.MCP_GATEWAY_URL) return process.env.MCP_GATEWAY_URL;
  const port = process.env.MCP_GATEWAY_PORT ?? "3200";
  return `http://${host}:${port}/mcp`;
}

export function generateMcpConfigs(registry: HarnessRegistry, host = "127.0.0.1"): GeneratedMcpConfigs {
  const tokenEnv = registry.tokenEnv || "DEVSPACE_TOKEN";
  const name = "devspace";
  const url = gatewayMcpUrl(host);
  const toml = [`[mcp_servers.${name}]`, `url = "${url}"`, `bearer_token_env_var = "${tokenEnv}"`, ""];

  return {
    claudeCode: {
      mcpServers: {
        [name]: {
          type: "http",
          url,
          headers: { Authorization: `Bearer \${${tokenEnv}}` },
        },
      },
    },
    cursor: {
      mcpServers: {
        [name]: {
          url,
          headers: { Authorization: `Bearer \${env:${tokenEnv}}` },
        },
      },
    },
    openbot: {
      servers: [
        {
          name,
          transport: "streamable-http",
          url,
          headers: { Authorization: `Bearer \${${tokenEnv}}` },
        },
      ],
    },
    codexToml: toml.join("\n").trim(),
  };
}
