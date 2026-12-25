import { createHash, randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import type { Pool, PoolClient } from "pg";
import { newId } from "@devspace/db";
import { env } from "./env.js";
import { sendSetupEmail } from "./email-sender.js";

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function hashSecret(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export async function findUserIdByEmail(pool: Pool, email: string): Promise<string | null> {
  const result = await pool.query(`SELECT user_id FROM user_emails WHERE email = $1`, [normalizeEmail(email)]);
  return result.rows[0]?.user_id ?? null;
}

export async function loadUserAuth(pool: Pool, userId: string) {
  const user = await pool.query(
    `SELECT id, email, name, disabled, "regionId", "isOwner", "twoFactorEnforced", "twoFactorEnabled", "devboxEnabled"
     FROM "user" WHERE id = $1`,
    [userId],
  );
  if (!user.rowCount) return null;
  const methods = await pool.query(
    `SELECT provider_id, enabled FROM user_auth_methods WHERE user_id = $1`,
    [userId],
  );
  const enabled = new Set(methods.rows.filter((row) => row.enabled).map((row) => row.provider_id as string));
  return { ...user.rows[0], methods: enabled };
}

export async function passwordHashFor(pool: Pool, userId: string): Promise<string | null> {
  const result = await pool.query(
    `SELECT password FROM account WHERE "userId" = $1 AND "providerId" = 'credential' LIMIT 1`,
    [userId],
  );
  return result.rows[0]?.password ?? null;
}

export async function setPassword(pool: Pool, userId: string, password: string): Promise<void> {
  const hashed = await hashPassword(password);
  const existing = await pool.query(
    `SELECT id FROM account WHERE "userId" = $1 AND "providerId" = 'credential' LIMIT 1`,
    [userId],
  );
  if (existing.rowCount) {
    await pool.query(`UPDATE account SET password = $2, "updatedAt" = now() WHERE id = $1`, [
      existing.rows[0].id,
      hashed,
    ]);
    return;
  }
  await pool.query(
    `INSERT INTO account (id, "accountId", "providerId", "userId", password)
     VALUES ($1,$2,'credential',$3,$4)`,
    [newId("acc"), userId, userId, hashed],
  );
}

export async function createSession(pool: Pool, userId: string, ip?: string, userAgent?: string): Promise<string> {
  const token = randomToken(32);
  await pool.query(
    `INSERT INTO session (id, "expiresAt", token, "ipAddress", "userAgent", "userId")
     VALUES ($1, now() + interval '7 days', $2, $3, $4, $5)`,
    [newId("ses"), token, ip ?? null, userAgent ?? null, userId],
  );
  return token;
}

export async function endUserAccess(pool: Pool | PoolClient, userId: string): Promise<void> {
  await pool.query(`DELETE FROM session WHERE "userId" = $1`, [userId]);
  await pool.query(
    `UPDATE devspace_tokens SET revoked_at = COALESCE(revoked_at, now()) WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId],
  );
  await pool.query(`UPDATE auth_challenges SET consumed_at = COALESCE(consumed_at, now()) WHERE user_id = $1`, [userId]);
}

export async function issueSetupLink(
  pool: Pool,
  userId: string,
  createdBy: string | null,
): Promise<{ setupUrl: string; expiresAt: Date }> {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + env.setupLinkTtlMinutes * 60_000);
  await pool.query(
    `UPDATE setup_links SET used_at = COALESCE(used_at, now()) WHERE user_id = $1 AND used_at IS NULL`,
    [userId],
  );
  await pool.query(
    `INSERT INTO setup_links (id, user_id, token_hash, purpose, expires_at, created_by)
     VALUES ($1,$2,$3,'password_setup',$4,$5)`,
    [newId("stp"), userId, hashSecret(token), expiresAt, createdBy],
  );
  const setupUrl = `${env.authUrl}/v1/setup/${token}`;
  const email = await pool.query(`SELECT email FROM user_emails WHERE user_id = $1 AND is_primary = TRUE`, [userId]);
  await sendSetupEmail({
    to: email.rows[0]?.email ?? "",
    userId,
    setupUrl,
    expiresAt,
  });
  return { setupUrl, expiresAt };
}

export async function ensureAuthMethods(pool: Pool | PoolClient, userId: string, password: boolean, github: boolean) {
  await pool.query(
    `INSERT INTO user_auth_methods (user_id, provider_id, enabled) VALUES ($1,'password',$2)
     ON CONFLICT (user_id, provider_id) DO UPDATE SET enabled = EXCLUDED.enabled`,
    [userId, password],
  );
  await pool.query(
    `INSERT INTO user_auth_methods (user_id, provider_id, enabled) VALUES ($1,'github',$2)
     ON CONFLICT (user_id, provider_id) DO UPDATE SET enabled = EXCLUDED.enabled`,
    [userId, github],
  );
}

export async function primaryEmail(pool: Pool, userId: string): Promise<string | null> {
  const result = await pool.query(
    `SELECT email FROM user_emails WHERE user_id = $1 ORDER BY is_primary DESC, created_at ASC LIMIT 1`,
    [userId],
  );
  return result.rows[0]?.email ?? null;
}

export async function syncPrimaryEmail(pool: Pool | PoolClient, userId: string): Promise<void> {
  const email = await pool.query(
    `SELECT email FROM user_emails WHERE user_id = $1 AND is_primary = TRUE`,
    [userId],
  );
  if (!email.rowCount) return;
  await pool.query(`UPDATE "user" SET email = $2, "updatedAt" = now() WHERE id = $1`, [userId, email.rows[0].email]);
}

export async function ownerCount(pool: Pool): Promise<number> {
  const result = await pool.query(`SELECT COUNT(*)::int AS n FROM "user" WHERE "isOwner" = TRUE`);
  return result.rows[0].n as number;
}
