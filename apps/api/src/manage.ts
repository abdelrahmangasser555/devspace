import type { FastifyReply } from "fastify";
import type { Pool } from "pg";
import { canManageUser, canSeeUserRegion, loadEffectiveAccess } from "./access.js";
import type { Permission } from "./permissions.js";
import { env } from "./env.js";
import { decryptSecret, hashRecoveryCode, verifyTotp } from "./totp.js";

export async function proveCurrentFactor(
  pool: Pool,
  userId: string,
  secretEncrypted: string,
  body: { code?: string; recoveryCode?: string },
): Promise<boolean> {
  if (body.recoveryCode) {
    const used = await pool.query(
      `UPDATE user_recovery_codes SET used_at = now()
       WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL
       RETURNING id`,
      [userId, hashRecoveryCode(body.recoveryCode)],
    );
    return Boolean(used.rowCount);
  }
  if (!body.code) return false;
  const secret = decryptSecret(secretEncrypted, env.authSecret);
  return verifyTotp(secret, body.code);
}

export async function refuseUnmanagedUser(
  pool: Pool,
  admin: { access: Awaited<ReturnType<typeof loadEffectiveAccess>> },
  existing: { id: string; regionId: string | null } | null,
  permission: Permission,
  reply: FastifyReply,
): Promise<boolean> {
  if (!existing || !canSeeUserRegion(admin.access, permission, existing.regionId)) {
    reply.code(404).send({ error: "User not found." });
    return true;
  }
  if (!(await canManageUser(pool, admin.access, existing.id))) {
    reply.code(403).send({ error: "You cannot change this user." });
    return true;
  }
  return false;
}
