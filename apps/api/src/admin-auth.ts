import type { FastifyReply, FastifyRequest } from "fastify";
import { hashToken } from "@devspace/db";
import type { Pool } from "pg";
import { can, hasAllRegionGrant, hasAnyAdminAccess, loadEffectiveAccess, type EffectiveAccess } from "./access.js";
import type { Auth } from "./auth.js";
import type { Permission } from "./permissions.js";
import { loadSessionUser, needsTwoFactorSetup, type SessionUser } from "./session.js";

export type AdminActor = SessionUser & { access: EffectiveAccess };

function bearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  const value = Array.isArray(header) ? header[0] : header;
  if (!value?.toLowerCase().startsWith("bearer ")) return null;
  const token = value.slice(7).trim();
  return token || null;
}

async function loadBearerUser(pool: Pool, request: FastifyRequest): Promise<SessionUser | null> {
  const token = bearerToken(request);
  if (!token) return null;
  const result = await pool.query(
    `SELECT t.id AS token_id, t.revoked_at, u.id, u.email, u.name, u.disabled, u."companyId", u."regionId",
            u."isOwner", u."twoFactorEnforced", u."twoFactorEnabled", u."devboxEnabled"
     FROM devspace_tokens t
     JOIN "user" u ON u.id = t.user_id
     WHERE t.token_hash = $1`,
    [hashToken(token)],
  );
  const row = result.rows[0];
  if (!row || row.revoked_at) return null;
  await pool.query(`UPDATE devspace_tokens SET last_used_at = now() WHERE id = $1`, [row.token_id]);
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

export async function requireAdminActor(
  auth: Auth,
  pool: Pool,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<AdminActor | null> {
  const user = (await loadSessionUser(auth, pool, request)) ?? (await loadBearerUser(pool, request));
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

export async function requireAdminActorPermission(
  auth: Auth,
  pool: Pool,
  request: FastifyRequest,
  reply: FastifyReply,
  permission: Permission,
  regionId?: string | null,
): Promise<AdminActor | null> {
  const admin = await requireAdminActor(auth, pool, request, reply);
  if (!admin) return null;
  if (!can(admin.access, permission, regionId)) {
    reply.code(403).send({ error: "You do not have permission to do that." });
    return null;
  }
  return admin;
}

export async function requireGlobalPermission(
  auth: Auth,
  pool: Pool,
  request: FastifyRequest,
  reply: FastifyReply,
  permission: Permission,
): Promise<AdminActor | null> {
  const admin = await requireAdminActorPermission(auth, pool, request, reply, permission);
  if (!admin) return null;
  if (!hasAllRegionGrant(admin.access, permission)) {
    reply.code(403).send({ error: "You do not have permission to do that." });
    return null;
  }
  return admin;
}
