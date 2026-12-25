import { harnessUrl } from "./registry.js";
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

export function generateMcpConfigs(registry: HarnessRegistry, host = "127.0.0.1"): GeneratedMcpConfigs {
  const tokenEnv = registry.tokenEnv || "DEVSPACE_TOKEN";
  const claudeServers: GeneratedMcpConfigs["claudeCode"]["mcpServers"] = {};
  const cursorServers: GeneratedMcpConfigs["cursor"]["mcpServers"] = {};
  const openbotServers: GeneratedMcpConfigs["openbot"]["servers"] = [];
  const toml: string[] = [];

  for (const harness of registry.harnesses) {
    const name = `devspace-${harness.id}`;
    const url = harnessUrl(harness.port, host);
    claudeServers[name] = {
      type: "http",
      url,
      headers: { Authorization: `Bearer \${${tokenEnv}}` },
    };
    cursorServers[name] = {
      url,
      headers: { Authorization: `Bearer \${env:${tokenEnv}}` },
    };
    openbotServers.push({
      name,
      transport: "streamable-http",
      url,
      headers: { Authorization: `Bearer \${${tokenEnv}}` },
    });
    toml.push(`[mcp_servers.${name}]`);
    toml.push(`url = "${url}"`);
    toml.push(`bearer_token_env_var = "${tokenEnv}"`);
    toml.push("");
  }

  return {
    claudeCode: { mcpServers: claudeServers },
    cursor: { mcpServers: cursorServers },
    openbot: { servers: openbotServers },
    codexToml: toml.join("\n").trim(),
  };
}
