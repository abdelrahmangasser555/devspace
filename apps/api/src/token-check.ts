import { hashToken } from "@devspace/db";
import type { Pool } from "pg";

export type TokenIdentity = {
  userId: string;
  tokenId: string;
  appId: "g3-code" | "openbot" | null;
};

export function readBearerToken(header: string | undefined): string | null {
  if (!header) return null;
  if (header.toLowerCase().startsWith("bearer ")) {
    const token = header.slice(7).trim();
    return token || null;
  }
  return null;
}

export async function verifyDevspaceToken(
  pool: Pool,
  token: string,
  options: { requireDevbox?: boolean } = {},
): Promise<TokenIdentity | null> {
  const result = await pool.query(
    `SELECT t.id, t.user_id, t.revoked_at, t.app_id, u.disabled, u."devboxEnabled",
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
  const appId = row.app_id === "g3-code" || row.app_id === "openbot" ? row.app_id : null;
  return { userId: row.user_id, tokenId: row.id, appId };
}
