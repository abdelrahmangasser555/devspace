import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import pg from "pg";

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

export async function verifyDevspaceToken(
  pool: pg.Pool,
  token: string,
  options: DevspaceAuthOptions = {},
): Promise<TokenIdentity | null> {
  const result = await pool.query(
    `SELECT t.id, t.user_id, t.revoked_at, u.disabled, u."devboxEnabled",
            u."twoFactorEnforced", u."twoFactorEnabled"
     FROM devspace_tokens t
     JOIN "user" u ON u.id = t.user_id
     WHERE t.token_hash = $1`,
    [hashToken(token)],
  );
  const row = result.rows[0];
  const requireDevbox = options.requireDevbox !== false;
  if (!row || row.revoked_at || row.disabled || (requireDevbox && !row.devboxEnabled)) return null;
  if (row.twoFactorEnforced && !row.twoFactorEnabled) return null;
  await pool.query(`UPDATE devspace_tokens SET last_used_at = now() WHERE id = $1`, [row.id]);
  return { userId: row.user_id, tokenId: row.id };
}

export async function requireDevspaceAuth(
  pool: pg.Pool,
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
  const identity = await verifyDevspaceToken(pool, token, options);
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
export { generateMcpConfigs, type GeneratedMcpConfigs } from "./configs.js";
export { harnessUrl, loadManifest, loadRegistry, repoRootFrom } from "./registry.js";
export {
  createHarnessMcpServer,
  McpServer,
  startHarnessHttpServer,
  StreamableHTTPServerTransport,
  type HarnessToolRegistrar,
} from "./http-server.js";
export { z } from "zod";
