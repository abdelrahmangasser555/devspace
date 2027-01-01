import type { MarketplaceAppId } from "./types.js";

export type ClaudeMcpConfig = {
  mcpServers: Record<string, { type: "http"; url: string; headers: { Authorization: string } }>;
};

export type CodexMcpConfig = {
  toml: string;
  url: string;
  bearerTokenEnvVar: string;
};

export type OpenBotMcpConfig = {
  servers: Array<{
    name: string;
    transport: "streamable-http";
    url: string;
    headers: { Authorization: string };
  }>;
};

export type AppMcpConfig = {
  appId: MarketplaceAppId;
  gatewayUrl: string;
  token: string;
  tokenEnv: string;
  claudeCode?: ClaudeMcpConfig;
  cursor?: { mcpServers: Record<string, { url: string; headers: { Authorization: string } }> };
  codex?: CodexMcpConfig;
  openbot?: OpenBotMcpConfig;
};

const TOKEN_ENV: Record<MarketplaceAppId, string> = {
  "g3-code": "DEVSPACE_TOKEN",
  openbot: "DEVSPACE_TOKEN",
};

export function buildAppMcpConfig(input: {
  appId: MarketplaceAppId;
  gatewayUrl: string;
  token: string;
  perConnection?: Array<{ slug: string; url: string }>;
}): AppMcpConfig {
  const tokenEnv = TOKEN_ENV[input.appId];
  const headers = { Authorization: `Bearer ${input.token}` };
  const claude: ClaudeMcpConfig = {
    mcpServers: {
      devspace: { type: "http", url: input.gatewayUrl, headers },
    },
  };
  const cursor: { mcpServers: Record<string, { url: string; headers: { Authorization: string } }> } = {
    mcpServers: {
      devspace: { url: input.gatewayUrl, headers },
    },
  };
  for (const extra of input.perConnection ?? []) {
    claude.mcpServers[`devspace-${extra.slug}`] = { type: "http", url: extra.url, headers };
    cursor.mcpServers[`devspace-${extra.slug}`] = { url: extra.url, headers };
  }
  const openbot: OpenBotMcpConfig = {
    servers: [
      { name: "devspace", transport: "streamable-http", url: input.gatewayUrl, headers },
      ...(input.perConnection ?? []).map((extra) => ({
        name: `devspace-${extra.slug}`,
        transport: "streamable-http" as const,
        url: extra.url,
        headers,
      })),
    ],
  };
  const tomlLines = [`[mcp_servers.devspace]`, `url = "${input.gatewayUrl}"`, `bearer_token_env_var = "${tokenEnv}"`, ""];
  const config: AppMcpConfig = {
    appId: input.appId,
    gatewayUrl: input.gatewayUrl,
    token: input.token,
    tokenEnv,
  };
  if (input.appId === "g3-code") {
    config.claudeCode = claude;
    config.cursor = cursor;
    config.codex = { toml: tomlLines.join("\n").trim(), url: input.gatewayUrl, bearerTokenEnvVar: tokenEnv };
  } else {
    config.openbot = openbot;
  }
  return config;
}

export function assertClaudeConfig(config: ClaudeMcpConfig): void {
  const server = config.mcpServers.devspace;
  if (!server || server.type !== "http" || !server.url || !server.headers?.Authorization?.startsWith("Bearer ")) {
    throw new Error("Claude MCP config is missing the DevSpace HTTP server.");
  }
}

export function assertOpenBotConfig(config: OpenBotMcpConfig): void {
  const server = config.servers.find((item) => item.name === "devspace");
  if (!server || server.transport !== "streamable-http" || !server.url) {
    throw new Error("OpenBot MCP config is missing the DevSpace streamable-HTTP server.");
  }
}
