import { hashToken } from "@devspace/db";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { can, hasAnyAdminAccess, loadEffectiveAccess, type EffectiveAccess } from "./access.js";
import type { Auth } from "./auth.js";
import type { Permission } from "./permissions.js";
import { loadSessionUser, needsTwoFactorSetup, type SessionUser } from "./session.js";

export type AdminCaller = SessionUser & { access: EffectiveAccess };

function bearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (typeof header === "string" && header.toLowerCase().startsWith("bearer ")) {
    return header.slice(7).trim();
  }
  return null;
}

async function loadTokenUser(pool: Pool, token: string): Promise<SessionUser | null> {
  const result = await pool.query(
    `SELECT u.id, u.email, u.name, u.disabled, u."companyId", u."regionId", u."isOwner",
            u."twoFactorEnforced", u."twoFactorEnabled", u."devboxEnabled"
     FROM devspace_tokens t
     JOIN "user" u ON u.id = t.user_id
     WHERE t.token_hash = $1 AND t.revoked_at IS NULL`,
    [hashToken(token)],
  );
  const row = result.rows[0];
  if (!row) return null;
  await pool.query(`UPDATE devspace_tokens SET last_used_at = now() WHERE token_hash = $1`, [hashToken(token)]);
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
    sessionCreatedAt: new Date(),
  };
}

export async function requireServersAdmin(
  auth: Auth,
  pool: Pool,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<AdminCaller | null> {
  const token = bearerToken(request);
  const user = token ? await loadTokenUser(pool, token) : await loadSessionUser(auth, pool, request);
  if (!user) {
    reply.code(401).send({ error: "Sign in required." });
    return null;
  }
  if (user.disabled) {
    reply.code(403).send({ error: "This account is disabled." });
    return null;
  }
  if (needsTwoFactorSetup(user)) {
    reply.code(403).send({ error: "Two-factor authentication setup is required.", code: "two_factor_setup_required" });
    return null;
  }
  const access = await loadEffectiveAccess(pool, user.id);
  if (!hasAnyAdminAccess(access)) {
    reply.code(403).send({ error: "Admin access required." });
    return null;
  }
  return { ...user, access };
}

export async function requireServersPermission(
  auth: Auth,
  pool: Pool,
  request: FastifyRequest,
  reply: FastifyReply,
  permission: Permission,
  regionId?: string | null,
): Promise<AdminCaller | null> {
  const admin = await requireServersAdmin(auth, pool, request, reply);
  if (!admin) return null;
  if (!can(admin.access, permission, regionId)) {
    reply.code(403).send({ error: "You do not have permission to do that." });
    return null;
  }
  return admin;
}

export function nodeBearer(request: FastifyRequest): string | null {
  return bearerToken(request);
}
