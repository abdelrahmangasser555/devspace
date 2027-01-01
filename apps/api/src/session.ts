import type { FastifyReply, FastifyRequest } from "fastify";
import { fromNodeHeaders } from "better-auth/node";
import { hashToken } from "@devspace/db";
import type { Pool } from "pg";
import type { Auth } from "./auth.js";
import { can, hasAnyAdminAccess, loadEffectiveAccess, type EffectiveAccess } from "./access.js";
import type { Permission } from "./permissions.js";
import { readBearerToken } from "./token-check.js";

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  disabled: boolean;
  companyId: string | null;
  regionId: string | null;
  isOwner: boolean;
  twoFactorEnforced: boolean;
  twoFactorEnabled: boolean;
  devboxEnabled: boolean;
  sessionCreatedAt: Date;
};

export async function loadSessionUser(
  auth: Auth,
  pool: Pool,
  request: FastifyRequest,
): Promise<SessionUser | null> {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
  if (!session?.user?.id) return null;
  const result = await pool.query(
    `SELECT u.id, u.email, u.name, u.disabled, u."companyId", u."regionId", u."isOwner",
            u."twoFactorEnforced", u."twoFactorEnabled", u."devboxEnabled", s."createdAt" AS session_created
     FROM "user" u
     LEFT JOIN session s ON s.id = $2
     WHERE u.id = $1`,
    [session.user.id, session.session.id],
  );
  const row = result.rows[0];
  if (!row) return null;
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
    sessionCreatedAt: row.session_created ? new Date(row.session_created) : new Date(0),
  };
}

export function needsTwoFactorSetup(user: SessionUser): boolean {
  return user.twoFactorEnforced && !user.twoFactorEnabled;
}

export async function loadBearerSessionUser(pool: Pool, request: FastifyRequest): Promise<SessionUser | null> {
  const header = request.headers.authorization;
  const token = readBearerToken(Array.isArray(header) ? header[0] : header);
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

export async function requireUser(
  auth: Auth,
  pool: Pool,
  request: FastifyRequest,
  reply: FastifyReply,
  options?: { allowTwoFactorSetup?: boolean; requireDevbox?: boolean; allowBearer?: boolean },
): Promise<SessionUser | null> {
  const user =
    (await loadSessionUser(auth, pool, request)) ??
    (options?.allowBearer ? await loadBearerSessionUser(pool, request) : null);
  if (!user) {
    reply.code(401).send({ error: "Sign in required." });
    return null;
  }
  if (user.disabled) {
    reply.code(403).send({ error: "This account is disabled." });
    return null;
  }
  if (needsTwoFactorSetup(user) && !options?.allowTwoFactorSetup) {
    reply.code(403).send({ error: "Two-factor authentication setup is required.", code: "two_factor_setup_required" });
    return null;
  }
  if (options?.requireDevbox && !user.devboxEnabled) {
    reply.code(403).send({ error: "Devbox access is not enabled for this account." });
    return null;
  }
  return user;
}

export async function requireAdmin(
  auth: Auth,
  pool: Pool,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<(SessionUser & { access: EffectiveAccess }) | null> {
  const user = await requireUser(auth, pool, request, reply);
  if (!user) return null;
  const access = await loadEffectiveAccess(pool, user.id);
  if (!hasAnyAdminAccess(access)) {
    reply.code(403).send({ error: "Admin access required." });
    return null;
  }
  return { ...user, access };
}

export async function requirePermission(
  auth: Auth,
  pool: Pool,
  request: FastifyRequest,
  reply: FastifyReply,
  permission: Permission,
  regionId?: string | null,
): Promise<(SessionUser & { access: EffectiveAccess }) | null> {
  const admin = await requireAdmin(auth, pool, request, reply);
  if (!admin) return null;
  if (!can(admin.access, permission, regionId)) {
    reply.code(403).send({ error: "You do not have permission to do that." });
    return null;
  }
  return admin;
}

export function isRecentSignIn(user: SessionUser, minutes: number): boolean {
  return Date.now() - user.sessionCreatedAt.getTime() <= minutes * 60_000;
}
