import type { Pool } from "pg";
import { roleInScope, type EffectiveAccess } from "./access.js";

export async function loadAdminUser(pool: Pool, userId: string) {
  const user = await pool.query(
    `SELECT id, email, name, disabled, "companyId", "regionId", "isOwner",
            "twoFactorEnforced", "twoFactorEnabled", "devboxEnabled", allowed_providers AS "allowedProviders", "createdAt", "updatedAt"
     FROM "user" WHERE id = $1`,
    [userId],
  );
  if (!user.rowCount) return null;
  const emails = await pool.query(
    `SELECT id, email, is_primary, created_at FROM user_emails WHERE user_id = $1 ORDER BY is_primary DESC, created_at`,
    [userId],
  );
  const methods = await pool.query(
    `SELECT provider_id, enabled FROM user_auth_methods WHERE user_id = $1 ORDER BY provider_id`,
    [userId],
  );
  const roles = await pool.query(
    `SELECT r.id, r.name, r.description
     FROM user_roles ur JOIN roles r ON r.id = ur.role_id
     WHERE ur.user_id = $1 ORDER BY r.name`,
    [userId],
  );
  return {
    ...user.rows[0],
    emails: emails.rows,
    signInMethods: Object.fromEntries(methods.rows.map((row) => [row.provider_id, row.enabled])),
    roles: roles.rows,
  };
}

export async function loadVisibleAdminUser(pool: Pool, access: EffectiveAccess, userId: string) {
  const user = await loadAdminUser(pool, userId);
  if (!user) return null;
  if (access.isOwner) return user;
  const roles = [];
  for (const role of user.roles) {
    if (await roleInScope(pool, access, role.id)) roles.push(role);
  }
  return { ...user, roles };
}

export function publicUser(row: Record<string, unknown>) {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    disabled: row.disabled,
    companyId: row.companyId,
    regionId: row.regionId,
    isOwner: row.isOwner,
    twoFactorEnforced: row.twoFactorEnforced,
    twoFactorEnabled: row.twoFactorEnabled,
    devboxEnabled: row.devboxEnabled,
    allowedProviders: row.allowedProviders ?? null,
    createdAt: row.createdAt,
  };
}
