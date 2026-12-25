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

/**
 * Checks a DevSpace token through `POST /internal/harness/token` on apps/api.
 * User-facing harnesses require the caller's devbox (`requireDevbox` defaults to true).
 * The admin-control harness passes `{ requireDevbox: false }`.
 * Returns null when the token is rejected or the API cannot be reached.
 */
export async function verifyDevspaceToken(
  token: string,
  options: DevspaceAuthOptions = {},
): Promise<TokenIdentity | null> {
  const requireDevbox = options.requireDevbox !== false;
  let response: Response;
  try {
    response = await fetch(`${apiBase()}/internal/harness/token`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ requireDevbox }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return null;
  }
  if (!response.ok) return null;
  try {
    const body = (await response.json()) as { userId?: string; tokenId?: string } | null;
    if (!body || typeof body !== "object" || !body.userId || !body.tokenId) return null;
    return { userId: body.userId, tokenId: body.tokenId };
  } catch {
    return null;
  }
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
