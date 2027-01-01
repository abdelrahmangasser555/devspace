import type { FastifyRequest } from "fastify";
import type { Pool } from "pg";
import type { SecretBlob } from "@devspace/mcp-marketplace";
import type { MarketplaceAuth } from "@devspace/contracts";
import { can, hasAllRegionGrant, loadEffectiveAccess } from "../access.js";
import type { Auth } from "../auth.js";
import { checkConnectionUrl } from "../connection-url.js";
import { loadSessionUser } from "../session.js";
import { hashToken } from "@devspace/db";
import { readBearerToken } from "../token-check.js";
import { decryptBlob, type ConnectionRow } from "./store.js";

export async function assertRemoteUrl(
  rawUrl: string,
  options: { allowPrivate: boolean },
): Promise<{ ok: true; url: string } | { ok: false; reason: string }> {
  if (options.allowPrivate) {
    try {
      const url = new URL(rawUrl);
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        return { ok: false, reason: "A valid http or https MCP URL is required." };
      }
      if (url.hostname === "169.254.169.254" || url.hostname === "metadata.google.internal") {
        return { ok: false, reason: "Cloud metadata URLs are blocked by SSRF protection." };
      }
      return { ok: true, url: url.toString() };
    } catch {
      return { ok: false, reason: "A valid http or https MCP URL is required." };
    }
  }
  return checkConnectionUrl(rawUrl);
}

async function loadUser(auth: Auth, pool: Pool, request: FastifyRequest) {
  const session = await loadSessionUser(auth, pool, request);
  if (session) return session;
  const token = readBearerToken(
    Array.isArray(request.headers.authorization) ? request.headers.authorization[0] : request.headers.authorization,
  );
  if (!token) return null;
  const result = await pool.query(
    `SELECT u.id, u.disabled, u."isOwner" FROM "user" u
     JOIN devspace_tokens t ON t.user_id = u.id
     WHERE t.token_hash = $1 AND t.revoked_at IS NULL`,
    [hashToken(token)],
  );
  return result.rows[0] ?? null;
}

export async function userMayAllowPrivate(auth: Auth, pool: Pool, request: FastifyRequest): Promise<boolean> {
  const user = await loadUser(auth, pool, request);
  if (!user || user.disabled) return false;
  const access = await loadEffectiveAccess(pool, user.id);
  if (access.isOwner) return true;
  return can(access, "marketplace.manage", null) && hasAllRegionGrant(access, "marketplace.manage");
}

export function authorizationHeaders(row: ConnectionRow): {
  authorization: string | null;
  extraHeaders: Record<string, string>;
  extraEnv: Record<string, string>;
  aws?: SecretBlob["aws"];
} {
  const blob = decryptBlob(row.oauth_tokens_ciphertext) ?? decryptBlob(row.secret_ciphertext);
  const extraHeaders: Record<string, string> = {};
  const extraEnv: Record<string, string> = {};
  if (!blob) return { authorization: null, extraHeaders, extraEnv };
  if (blob.authorization) return { authorization: blob.authorization, extraHeaders, extraEnv, aws: blob.aws };
  if (blob.accessToken) {
    const type = blob.tokenType && blob.tokenType.toLowerCase() !== "bearer" ? blob.tokenType : "Bearer";
    return { authorization: `${type} ${blob.accessToken}`, extraHeaders, extraEnv, aws: blob.aws };
  }
  if (blob.apiKey) {
    extraEnv.API_KEY = blob.apiKey;
    return { authorization: `Bearer ${blob.apiKey}`, extraHeaders, extraEnv, aws: blob.aws };
  }
  if (blob.aws) {
    if (blob.aws.accessKeyId) extraEnv.AWS_ACCESS_KEY_ID = blob.aws.accessKeyId;
    if (blob.aws.secretAccessKey) extraEnv.AWS_SECRET_ACCESS_KEY = blob.aws.secretAccessKey;
    if (blob.aws.region) extraEnv.AWS_REGION = blob.aws.region;
    if (blob.aws.sessionToken) extraEnv.AWS_SESSION_TOKEN = blob.aws.sessionToken;
    return { authorization: null, extraHeaders, extraEnv, aws: blob.aws };
  }
  if (blob.extra) {
    for (const [key, value] of Object.entries(blob.extra)) extraEnv[key] = value;
  }
  return { authorization: null, extraHeaders, extraEnv, aws: blob.aws };
}

export function authKindFrom(auth: MarketplaceAuth | undefined, hasSecret: boolean): string {
  if (!auth || auth.type === "none") return hasSecret ? "bearer" : "none";
  return auth.type;
}
