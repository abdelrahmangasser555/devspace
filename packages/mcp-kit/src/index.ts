import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

export type TokenIdentity = {
  userId: string;
  tokenId: string;
};

export type DevspaceAuthOptions = {
  /** User-facing harnesses require a personal devbox. Admin MCP does not. */
  requireDevbox?: boolean;
};

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function readBearer(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  if (header?.toLowerCase().startsWith("bearer ")) return header.slice(7).trim();
  const apiKey = req.headers["x-api-key"];
  if (typeof apiKey === "string" && apiKey) return apiKey;
  return null;
}

function apiBase(): string {
  return (process.env.API_URL ?? process.env.BETTER_AUTH_URL ?? "http://127.0.0.1:3001").replace(/\/$/, "");
}

export async function verifyDevspaceToken(token: string): Promise<TokenIdentity | null> {
  const response = await fetch(`${apiBase()}/internal/harness/token`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) return null;
  const body = (await response.json()) as { userId?: string; tokenId?: string };
  if (!body.userId || !body.tokenId) return null;
  return { userId: body.userId, tokenId: body.tokenId };
}

export async function requireDevspaceAuth(
  req: IncomingMessage,
  res: ServerResponse,
  options: DevspaceAuthOptions = {},
): Promise<TokenIdentity | null> {
  const token = readBearer(req);
  if (!token) {
    res.writeHead(401, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "A valid DevSpace token is required." }));
    return null;
  }
  const identity = await verifyDevspaceToken(token, options);
  if (!identity) {
    res.writeHead(401, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "This DevSpace token is invalid or revoked." }));
    return null;
  }
  return identity;
}

export const claudeCodeMcpConfig = (url: string) => ({
  mcpServers: {
    "devspace-test": {
      type: "http",
      url,
      headers: {
        Authorization: "Bearer ${DEVSPACE_TOKEN}",
      },
    },
  },
});

export const codexMcpConfigToml = (url: string) => `
[mcp_servers.devspace-test]
url = "${url}"
bearer_token_env_var = "DEVSPACE_TOKEN"
`.trim();

export {
  compareVersions,
  featuresFromReleaseNotes,
  manifestTools,
  parseManifest,
  type HarnessFeature,
  type HarnessManifest,
  type HarnessRegistry,
  type HarnessRegistryEntry,
} from "./manifest.js";
export { generateMcpConfigs, gatewayMcpUrl, type GeneratedMcpConfigs } from "./configs.js";
export { harnessUrl, loadManifest, loadRegistry, repoRootFrom } from "./registry.js";
export {
  createHarnessMcpServer,
  McpServer,
  startHarnessHttpServer,
  StreamableHTTPServerTransport,
  type HarnessToolRegistrar,
} from "./http-server.js";
export { z } from "zod";
