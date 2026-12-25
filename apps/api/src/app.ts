import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import { fromNodeHeaders } from "better-auth/node";
import { createPool, mintDevspaceToken, newId, type DbPool } from "@devspace/db";
import { createAuth, type Auth } from "./auth.js";
import { env } from "./env.js";
import {
  can,
  canManageUser,
  canSeeUserRegion,
  grantsWithinScope,
  hasAnyAdminAccess,
  holdsGrant,
  loadEffectiveAccess,
  loadRoleGrants,
  regionsFor,
  roleInScope,
} from "./access.js";
import { ALLOWED_AUTH_ROUTES, normalizeAuthPath } from "./auth-path.js";
import { recordAction } from "./audit.js";
import { isPermission, PERMISSIONS, type Permission } from "./permissions.js";
import {
  isRecentSignIn,
  loadSessionUser,
  requireAdmin,
  requirePermission,
  requireUser,
} from "./session.js";
import {
  endUserAccess,
  ensureAuthMethods,
  findUserIdByEmail,
  hashSecret,
  issueSetupLink,
  normalizeEmail,
  ownerCount,
  setPassword,
  syncPrimaryEmail,
} from "./identity.js";
import { handlePasswordSignIn, handleTwoFactorVerify } from "./signin.js";
import { finishGithubSignIn, startGithubSignIn } from "./github.js";
import { loadAdminUser } from "./users.js";
import {
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  otpauthUrl,
  verifyTotp,
} from "./totp.js";
import { clearSessionCookie } from "./cookies.js";
import { assertNotLocked, clearFailures, RATE_LIMITS, rateKey, recordFailure } from "./rate-limit.js";

export type AppDeps = {
  pool?: DbPool;
  auth?: Auth;
};

export async function buildApp(deps: AppDeps = {}) {
  const pool = deps.pool ?? createPool(env.databaseUrl);
  const auth = deps.auth ?? createAuth(pool);
  const app = Fastify({ logger: process.env.NODE_ENV !== "test" });

  await app.register(cors, {
    origin: [env.adminOrigin, env.developerOrigin, "http://localhost:3002", "http://localhost:3003"],
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
  });

  app.route({
    method: ["GET", "POST"],
    url: "/api/auth/*",
    async handler(request, reply) {
      const path = normalizeAuthPath(request.url);
      if (!path) return reply.code(403).send({ error: "This auth endpoint is not available." });
      if (request.method === "POST" && path === "/api/auth/sign-in/email") {
        return handlePasswordSignIn(pool, request, reply);
      }
      if (path === "/api/auth/sign-up/email" || path.startsWith("/api/auth/sign-up")) {
        return reply.code(403).send({ error: "Public sign-up is disabled." });
      }
      if (!ALLOWED_AUTH_ROUTES.has(`${request.method} ${path}`)) {
        return reply.code(403).send({ error: "This auth endpoint is not available." });
      }
      const url = new URL(path, env.authUrl);
      const headers = fromNodeHeaders(request.headers);
      const req = new Request(url.toString(), {
        method: request.method,
        headers,
        ...(request.body ? { body: JSON.stringify(request.body) } : {}),
      });
      const response = await auth.handler(req);
      if (path === "/api/auth/get-session") {
        const sessionUser = await loadSessionUser(auth, pool, request);
        if (sessionUser?.disabled) {
          return reply.code(401).send(null);
        }
      }
      reply.status(response.status);
      response.headers.forEach((value, key) => reply.header(key, value));
      return reply.send(response.body ? await response.text() : null);
    },
  });

  async function proveCurrentFactor(
    userId: string,
    secretEncrypted: string,
    body: { code?: string; recoveryCode?: string },
  ): Promise<boolean> {
    if (body.recoveryCode) {
      const used = await pool.query(
        `SELECT id FROM user_recovery_codes WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL`,
        [userId, hashRecoveryCode(body.recoveryCode)],
      );
      return Boolean(used.rowCount);
    }
    if (!body.code) return false;
    const secret = decryptSecret(secretEncrypted, env.authSecret);
    return verifyTotp(secret, body.code);
  }

  async function refuseUnmanagedUser(
    admin: { access: Awaited<ReturnType<typeof loadEffectiveAccess>> },
    existing: { id: string; regionId: string | null } | null,
    permission: Parameters<typeof canSeeUserRegion>[1],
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

  app.get("/health", async () => ({ ok: true, service: "api" }));

  app.get("/v1/auth/github/start", async (request, reply) => startGithubSignIn(pool, request, reply));
  app.get("/v1/auth/github/callback", async (request, reply) => finishGithubSignIn(pool, request, reply));
  app.post("/v1/auth/2fa/verify", async (request, reply) => handleTwoFactorVerify(pool, request, reply));

  app.post("/v1/setup/:token", async (request, reply) => {
    const { token } = request.params as { token: string };
    const body = (request.body ?? {}) as { password?: string };
    const ip = request.ip;
    const key = rateKey([token, ip, "setup"]);
    const tokenKey = rateKey([token, "setup-token"]);
    if (!(await assertNotLocked(pool, key, "setup")) || !(await assertNotLocked(pool, tokenKey, "setup_token"))) {
      return reply.code(429).send({ error: "Too many attempts. Try again later." });
    }
    if (!body.password || body.password.length < 8) {
      return reply.code(400).send({ error: "A password of at least 8 characters is required." });
    }
    const link = await pool.query(
      `SELECT id, user_id, expires_at, used_at FROM setup_links WHERE token_hash = $1`,
      [hashSecret(token)],
    );
    const row = link.rows[0];
    if (!row || row.used_at || new Date(row.expires_at).getTime() < Date.now()) {
      await recordFailure(pool, key, "setup");
      await recordFailure(pool, tokenKey, "setup_token", RATE_LIMITS.setupToken);
      return reply.code(400).send({ error: "This setup link is invalid or has expired." });
    }
    const user = await pool.query(`SELECT disabled FROM "user" WHERE id = $1`, [row.user_id]);
    if (!user.rowCount || user.rows[0].disabled) {
      return reply.code(400).send({ error: "This setup link is invalid or has expired." });
    }
    await setPassword(pool, row.user_id, body.password);
    await pool.query(`UPDATE setup_links SET used_at = now() WHERE id = $1`, [row.id]);
    await pool.query(
      `INSERT INTO identity_links (id, user_id, provider, subject)
       VALUES ($1,$2,'credential',$3)
       ON CONFLICT (provider, subject) DO NOTHING`,
      [newId("idn"), row.user_id, row.user_id],
    );
    return { ok: true };
  });

  app.get("/v1/me", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { allowTwoFactorSetup: true });
    if (!user) return;
    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        disabled: user.disabled,
        companyId: user.companyId,
        regionId: user.regionId,
        isOwner: user.isOwner,
        twoFactorEnforced: user.twoFactorEnforced,
        twoFactorEnabled: user.twoFactorEnabled,
        twoFactorSetupRequired: user.twoFactorEnforced && !user.twoFactorEnabled,
        devboxEnabled: user.devboxEnabled,
      },
    };
  });

  app.get("/v1/me/permissions", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply);
    if (!user) return;
    const access = await loadEffectiveAccess(pool, user.id);
    return {
      isOwner: access.isOwner,
      admin: hasAnyAdminAccess(access),
      devboxEnabled: user.devboxEnabled,
      regionId: user.regionId,
      permissions: access.grants,
    };
  });

  app.post("/v1/2fa/setup", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { allowTwoFactorSetup: true });
    if (!user) return;
    const body = (request.body ?? {}) as { code?: string; recoveryCode?: string };
    const confirmed = await pool.query(
      `SELECT secret_encrypted FROM user_totp WHERE user_id = $1 AND confirmed_at IS NOT NULL`,
      [user.id],
    );
    if (confirmed.rowCount) {
      const replaceKey = rateKey([user.id, "2fa-replace"]);
      if (!(await assertNotLocked(pool, replaceKey, "two_factor_replace"))) {
        return reply.code(429).send({ error: "Too many attempts. Try again later." });
      }
      const proved = await proveCurrentFactor(user.id, confirmed.rows[0].secret_encrypted, body);
      if (!proved) {
        await recordFailure(pool, replaceKey, "two_factor_replace", RATE_LIMITS.twoFactorReplace);
        return reply.code(403).send({ error: "The current two-factor code is required to replace 2FA." });
      }
    }
    const secret = generateTotpSecret();
    await pool.query(
      `INSERT INTO user_totp (user_id, secret_encrypted, confirmed_at)
       VALUES ($1,$2,NULL)
       ON CONFLICT (user_id) DO UPDATE SET secret_encrypted = EXCLUDED.secret_encrypted, confirmed_at = NULL, created_at = now()`,
      [user.id, encryptSecret(secret, env.authSecret)],
    );
    return { secret, otpauthUrl: otpauthUrl(secret, user.email) };
  });

  app.post("/v1/2fa/confirm", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { allowTwoFactorSetup: true });
    if (!user) return;
    const confirmKey = rateKey([user.id, "2fa-confirm"]);
    if (!(await assertNotLocked(pool, confirmKey, "two_factor_confirm"))) {
      return reply.code(429).send({ error: "Too many attempts. Try again later." });
    }
    const body = (request.body ?? {}) as { code?: string };
    const row = await pool.query(`SELECT secret_encrypted FROM user_totp WHERE user_id = $1`, [user.id]);
    if (!row.rowCount) return reply.code(400).send({ error: "Start two-factor setup first." });
    const secret = decryptSecret(row.rows[0].secret_encrypted, env.authSecret);
    if (!body.code || !verifyTotp(secret, body.code)) {
      await recordFailure(pool, confirmKey, "two_factor_confirm", RATE_LIMITS.twoFactorUser);
      return reply.code(400).send({ error: "Verification failed." });
    }
    const codes = generateRecoveryCodes();
    await pool.query(`UPDATE user_totp SET confirmed_at = now() WHERE user_id = $1`, [user.id]);
    await pool.query(`DELETE FROM user_recovery_codes WHERE user_id = $1`, [user.id]);
    for (const code of codes) {
      await pool.query(
        `INSERT INTO user_recovery_codes (id, user_id, code_hash) VALUES ($1,$2,$3)`,
        [newId("rcv"), user.id, hashRecoveryCode(code)],
      );
    }
    await pool.query(`UPDATE "user" SET "twoFactorEnabled" = TRUE, "updatedAt" = now() WHERE id = $1`, [user.id]);
    await clearFailures(pool, confirmKey, "two_factor_confirm");
    return { ok: true, recoveryCodes: codes };
  });

  app.get("/v1/tokens", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
    if (!user) return;
    const result = await pool.query(
      `SELECT id, name, token_prefix, created_at, last_used_at, revoked_at
       FROM devspace_tokens WHERE user_id = $1 ORDER BY created_at DESC`,
      [user.id],
    );
    return { tokens: result.rows };
  });

  app.post("/v1/tokens", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
    if (!user) return;
    const body = (request.body ?? {}) as { name?: string };
    const name = (body.name ?? "default").trim() || "default";
    const minted = mintDevspaceToken();
    const id = newId("tok");
    await pool.query(
      `INSERT INTO devspace_tokens (id, user_id, name, token_prefix, token_hash)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, user.id, name, minted.prefix, minted.hash],
    );
    return { token: { id, name, token_prefix: minted.prefix, secret: minted.token } };
  });

  app.post("/v1/tokens/:id/revoke", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
    if (!user) return;
    const { id } = request.params as { id: string };
    const result = await pool.query(
      `UPDATE devspace_tokens SET revoked_at = now()
       WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
       RETURNING id`,
      [id, user.id],
    );
    if (!result.rowCount) return reply.code(404).send({ error: "Token not found." });
    return { ok: true };
  });

  app.get("/v1/usage-summary", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
    if (!user) return;
    const meters = await pool.query(
      `SELECT provider, meter_id, kind, label, limit_units, used_units, reserved_units, resets_at
       FROM allowances WHERE user_id = $1 ORDER BY provider, meter_id`,
      [user.id],
    );
    return {
      meters: meters.rows.map((row) => {
        const limit = Number(row.limit_units);
        const used = Number(row.used_units);
        const usedPercent = limit <= 0 ? 100 : Math.min(100, Math.round((used / limit) * 1000) / 10);
        return {
          provider: row.provider,
          meterId: row.meter_id,
          kind: row.kind,
          label: row.label,
          usedPercent,
          remainingPercent: Math.max(0, Math.round((100 - usedPercent) * 10) / 10),
          resetsAt: row.resets_at,
        };
      }),
    };
  });

  app.get("/v1/admin/permissions", async (request, reply) => {
    const admin = await requireAdmin(auth, pool, request, reply);
    if (!admin) return;
    return { permissions: PERMISSIONS };
  });

  app.get("/v1/admin/regions", async (request, reply) => {
    const admin = await requireAdmin(auth, pool, request, reply);
    if (!admin) return;
    const result = await pool.query(`SELECT id, name FROM regions ORDER BY name`);
    const visible = result.rows.filter((row) => {
      if (admin.access.isOwner) return true;
      return PERMISSIONS.some((permission) => can(admin.access, permission, row.id));
    });
    return { regions: visible };
  });

  app.get("/v1/admin/users", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "users.view");
    if (!admin) return;
    const q = String((request.query as { q?: string }).q ?? "").trim().toLowerCase();
    const scope = regionsFor(admin.access, "users.view");
    const params: unknown[] = [];
    const where: string[] = [];
    if (scope !== "all") {
      if (scope.length === 0) return { users: [] };
      params.push(scope);
      where.push(`u."regionId" = ANY($${params.length})`);
    }
    if (q) {
      params.push(`%${q}%`);
      where.push(`(lower(u.name) LIKE $${params.length} OR EXISTS (
        SELECT 1 FROM user_emails e WHERE e.user_id = u.id AND e.email LIKE $${params.length}
      ))`);
    }
    const users = await pool.query(
      `SELECT u.id, u.email, u.name, u.disabled, u."companyId", u."regionId", u."isOwner",
              u."twoFactorEnforced", u."twoFactorEnabled", u."devboxEnabled", u."createdAt"
       FROM "user" u
       ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY u."createdAt" DESC`,
      params,
    );
    return { users: users.rows };
  });

  app.post("/v1/admin/users", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "users.create");
    if (!admin) return;
    const body = (request.body ?? {}) as {
      name?: string;
      emails?: string[];
      email?: string;
      regionId?: string | null;
      allowPassword?: boolean;
      allowGithub?: boolean;
      twoFactorEnforced?: boolean;
      devboxEnabled?: boolean;
      companyId?: string | null;
    };
    const emails = [...new Set((body.emails ?? (body.email ? [body.email] : [])).map(normalizeEmail).filter(Boolean))];
    if (!emails.length) return reply.code(400).send({ error: "At least one email is required." });
    const regionId = body.regionId ?? null;
    if (!can(admin.access, "users.create", regionId)) {
      return reply.code(403).send({ error: "You do not have permission to do that." });
    }
    if (regionId) {
      const region = await pool.query(`SELECT id FROM regions WHERE id = $1`, [regionId]);
      if (!region.rowCount) return reply.code(400).send({ error: "Unknown region." });
    }
    if (body.devboxEnabled && !can(admin.access, "devbox.manage", regionId)) {
      return reply.code(403).send({ error: "You do not have permission to do that." });
    }
    for (const email of emails) {
      if (await findUserIdByEmail(pool, email)) {
        return reply.code(409).send({ error: "That email is already registered." });
      }
    }
    const userId = newId("usr");
    const name = body.name?.trim() || emails[0];
    const allowPassword = body.allowPassword !== false;
    const allowGithub = Boolean(body.allowGithub);
    await pool.query(
      `INSERT INTO "user" (id, name, email, "emailVerified", role, disabled, "companyId", "regionId",
                           "isOwner", "twoFactorEnforced", "twoFactorEnabled", "devboxEnabled")
       VALUES ($1,$2,$3,TRUE,'developer',FALSE,$4,$5,FALSE,$6,FALSE,$7)`,
      [
        userId,
        name,
        emails[0],
        body.companyId ?? null,
        regionId,
        Boolean(body.twoFactorEnforced),
        Boolean(body.devboxEnabled),
      ],
    );
    for (const [index, email] of emails.entries()) {
      await pool.query(
        `INSERT INTO user_emails (id, user_id, email, is_primary) VALUES ($1,$2,$3,$4)`,
        [newId("eml"), userId, email, index === 0],
      );
    }
    await ensureAuthMethods(pool, userId, allowPassword, allowGithub);
    let setup: { setupUrl: string; expiresAt: Date } | null = null;
    if (allowPassword) setup = await issueSetupLink(pool, userId, admin.id);
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "users.create",
      targetUserId: userId,
      targetRegionId: regionId,
      after: { name, emails, regionId, allowPassword, allowGithub, twoFactorEnforced: Boolean(body.twoFactorEnforced) },
    });
    return {
      user: await loadAdminUser(pool, userId),
      setupUrl: setup?.setupUrl ?? null,
      setupExpiresAt: setup?.expiresAt ?? null,
    };
  });

  app.get("/v1/admin/users/:id", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "users.view");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const user = await loadAdminUser(pool, id);
    if (!user || !canSeeUserRegion(admin.access, "users.view", user.regionId)) {
      return reply.code(404).send({ error: "User not found." });
    }
    const allowances = can(admin.access, "allowances.view", user.regionId)
      ? (
          await pool.query(
            `SELECT provider, meter_id, kind, label, limit_units, used_units, reserved_units, resets_at
             FROM allowances WHERE user_id = $1 ORDER BY provider, meter_id`,
            [id],
          )
        ).rows
      : [];
    const usage = can(admin.access, "usage.view", user.regionId)
      ? (
          await pool.query(
            `SELECT provider, COALESCE(SUM(units),0) AS units, COALESCE(SUM(input_tokens),0) AS input_tokens,
                    COALESCE(SUM(output_tokens),0) AS output_tokens
             FROM usage_records WHERE user_id = $1 GROUP BY provider`,
            [id],
          )
        ).rows
      : [];
    const tokens = can(admin.access, "devbox.view", user.regionId)
      ? (
          await pool.query(
            `SELECT id, name, token_prefix, created_at, last_used_at, revoked_at
             FROM devspace_tokens WHERE user_id = $1 ORDER BY created_at DESC`,
            [id],
          )
        ).rows
      : [];
    return { user, allowances, usage, tokens };
  });

  app.patch("/v1/admin/users/:id", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "users.edit");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(admin, existing, "users.edit", reply)) || !existing) return;
    const body = (request.body ?? {}) as { name?: string };
    const name = body.name?.trim();
    if (!name) return reply.code(400).send({ error: "name is required." });
    await pool.query(`UPDATE "user" SET name = $2, "updatedAt" = now() WHERE id = $1`, [id, name]);
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "users.edit",
      targetUserId: id,
      targetRegionId: existing.regionId,
      before: { name: existing.name },
      after: { name },
    });
    return { user: await loadAdminUser(pool, id) };
  });

  async function setDisabled(request: FastifyRequest, reply: FastifyReply, disabled: boolean) {
    const admin = await requirePermission(auth, pool, request, reply, "users.disable");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(admin, existing, "users.disable", reply)) || !existing) return;
    if (disabled && existing.isOwner && (await ownerCount(pool)) <= 1) {
      return reply.code(409).send({ error: "The last owner cannot be disabled." });
    }
    await pool.query(`UPDATE "user" SET disabled = $2, "updatedAt" = now() WHERE id = $1`, [id, disabled]);
    if (disabled) await endUserAccess(pool, id);
    await recordAction(pool, {
      actorUserId: admin.id,
      action: disabled ? "users.disable" : "users.enable",
      targetUserId: id,
      targetRegionId: existing.regionId,
      before: { disabled: existing.disabled },
      after: { disabled },
    });
    return { user: await loadAdminUser(pool, id) };
  }

  app.post("/v1/admin/users/:id/disable", async (request, reply) => {
    const body = (request.body ?? {}) as { disabled?: boolean };
    return setDisabled(request, reply, body.disabled !== false);
  });
  app.post("/v1/admin/users/:id/enable", async (request, reply) => setDisabled(request, reply, false));

  app.post("/v1/admin/users/:id/emails", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "users.edit");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(admin, existing, "users.edit", reply)) || !existing) return;
    const body = (request.body ?? {}) as { email?: string; primary?: boolean };
    const email = normalizeEmail(body.email ?? "");
    if (!email) return reply.code(400).send({ error: "email is required." });
    if (await findUserIdByEmail(pool, email)) {
      return reply.code(409).send({ error: "That email is already registered." });
    }
    if (body.primary) {
      await pool.query(`UPDATE user_emails SET is_primary = FALSE WHERE user_id = $1`, [id]);
    }
    const emailId = newId("eml");
    await pool.query(
      `INSERT INTO user_emails (id, user_id, email, is_primary) VALUES ($1,$2,$3,$4)`,
      [emailId, id, email, Boolean(body.primary) || existing.emails.length === 0],
    );
    await syncPrimaryEmail(pool, id);
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "users.emails.add",
      targetUserId: id,
      targetRegionId: existing.regionId,
      after: { email, primary: Boolean(body.primary) },
    });
    return { user: await loadAdminUser(pool, id) };
  });

  app.delete("/v1/admin/users/:id/emails/:emailId", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "users.edit");
    if (!admin) return;
    const { id, emailId } = request.params as { id: string; emailId: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(admin, existing, "users.edit", reply)) || !existing) return;
    if (existing.emails.length <= 1) {
      return reply.code(400).send({ error: "A user must keep at least one email." });
    }
    const target = existing.emails.find((row: { id: string }) => row.id === emailId);
    if (!target) return reply.code(404).send({ error: "Email not found." });
    await pool.query(`DELETE FROM user_emails WHERE id = $1 AND user_id = $2`, [emailId, id]);
    if (target.is_primary) {
      await pool.query(
        `UPDATE user_emails SET is_primary = TRUE WHERE id = (
           SELECT id FROM user_emails WHERE user_id = $1 ORDER BY created_at ASC LIMIT 1
         )`,
        [id],
      );
    }
    await syncPrimaryEmail(pool, id);
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "users.emails.remove",
      targetUserId: id,
      targetRegionId: existing.regionId,
      before: { email: target.email },
    });
    return { user: await loadAdminUser(pool, id) };
  });

  app.put("/v1/admin/users/:id/sign-in-methods", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "users.edit");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(admin, existing, "users.edit", reply)) || !existing) return;
    const body = (request.body ?? {}) as { password?: boolean; github?: boolean };
    const password = body.password ?? existing.signInMethods.password;
    const github = body.github ?? existing.signInMethods.github;
    if (!password && !github) {
      return reply.code(400).send({ error: "At least one sign-in method must stay enabled." });
    }
    await ensureAuthMethods(pool, id, Boolean(password), Boolean(github));
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "users.signin_methods",
      targetUserId: id,
      targetRegionId: existing.regionId,
      before: existing.signInMethods,
      after: { password, github },
    });
    return { user: await loadAdminUser(pool, id) };
  });

  app.put("/v1/admin/users/:id/2fa-policy", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "users.2fa");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(admin, existing, "users.2fa", reply)) || !existing) return;
    const body = (request.body ?? {}) as { enforced?: boolean };
    if (typeof body.enforced !== "boolean") return reply.code(400).send({ error: "enforced is required." });
    await pool.query(`UPDATE "user" SET "twoFactorEnforced" = $2, "updatedAt" = now() WHERE id = $1`, [id, body.enforced]);
    if (body.enforced && !existing.twoFactorEnabled) await endUserAccess(pool, id);
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "users.2fa.policy",
      targetUserId: id,
      targetRegionId: existing.regionId,
      before: { enforced: existing.twoFactorEnforced },
      after: { enforced: body.enforced },
    });
    return { user: await loadAdminUser(pool, id) };
  });

  app.post("/v1/admin/users/:id/2fa-reset", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "users.2fa");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(admin, existing, "users.2fa", reply)) || !existing) return;
    await pool.query(`DELETE FROM user_totp WHERE user_id = $1`, [id]);
    await pool.query(`DELETE FROM user_recovery_codes WHERE user_id = $1`, [id]);
    await pool.query(`UPDATE "user" SET "twoFactorEnabled" = FALSE, "updatedAt" = now() WHERE id = $1`, [id]);
    await endUserAccess(pool, id);
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "users.2fa.reset",
      targetUserId: id,
      targetRegionId: existing.regionId,
      before: { twoFactorEnabled: existing.twoFactorEnabled },
      after: { twoFactorEnabled: false },
    });
    return { user: await loadAdminUser(pool, id) };
  });

  app.post("/v1/admin/users/:id/setup-link", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "users.setup_links");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(admin, existing, "users.setup_links", reply)) || !existing) return;
    if (!existing.signInMethods.password) {
      return reply.code(400).send({ error: "Password sign-in is not enabled for this user." });
    }
    const setup = await issueSetupLink(pool, id, admin.id);
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "users.setup_link",
      targetUserId: id,
      targetRegionId: existing.regionId,
      after: { expiresAt: setup.expiresAt },
    });
    return { setupUrl: setup.setupUrl, expiresAt: setup.expiresAt };
  });

  app.put("/v1/admin/users/:id/devbox", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "devbox.manage");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(admin, existing, "devbox.manage", reply)) || !existing) return;
    const body = (request.body ?? {}) as { enabled?: boolean; regionId?: string | null };
    const enabled = body.enabled ?? existing.devboxEnabled;
    const regionId = body.regionId === undefined ? existing.regionId : body.regionId;
    if (!can(admin.access, "devbox.manage", regionId)) {
      return reply.code(403).send({ error: "You do not have permission to do that." });
    }
    if (regionId) {
      const region = await pool.query(`SELECT id FROM regions WHERE id = $1`, [regionId]);
      if (!region.rowCount) return reply.code(400).send({ error: "Unknown region." });
    }
    await pool.query(
      `UPDATE "user" SET "devboxEnabled" = $2, "regionId" = $3, "updatedAt" = now() WHERE id = $1`,
      [id, Boolean(enabled), regionId],
    );
    if (!enabled) await endUserAccess(pool, id);
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "devbox.update",
      targetUserId: id,
      targetRegionId: regionId,
      before: { enabled: existing.devboxEnabled, regionId: existing.regionId },
      after: { enabled, regionId },
    });
    return { user: await loadAdminUser(pool, id) };
  });

  app.put("/v1/admin/users/:id/allowances", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "allowances.manage");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(admin, existing, "allowances.manage", reply)) || !existing) return;
    const body = (request.body ?? {}) as {
      provider?: string;
      meterId?: string;
      kind?: string;
      label?: string;
      limitUnits?: number;
      windowDurationMins?: number | null;
      resetsAt?: string | null;
    };
    if (!body.provider || !body.meterId || body.limitUnits === undefined) {
      return reply.code(400).send({ error: "provider, meterId and limitUnits are required." });
    }
    const before = await pool.query(
      `SELECT provider, meter_id, limit_units FROM allowances WHERE user_id = $1 AND provider = $2 AND meter_id = $3`,
      [id, body.provider, body.meterId],
    );
    await pool.query(
      `INSERT INTO allowances (
          id, user_id, company_id, provider, meter_id, kind, label, limit_units, window_duration_mins, resets_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (user_id, provider, meter_id) DO UPDATE SET
          kind = EXCLUDED.kind,
          label = EXCLUDED.label,
          limit_units = EXCLUDED.limit_units,
          window_duration_mins = EXCLUDED.window_duration_mins,
          resets_at = EXCLUDED.resets_at,
          company_id = EXCLUDED.company_id,
          updated_at = now()`,
      [
        newId("alw"),
        id,
        existing.companyId,
        body.provider,
        body.meterId,
        body.kind ?? "monthly",
        body.label ?? body.meterId,
        body.limitUnits,
        body.windowDurationMins ?? null,
        body.resetsAt ?? null,
      ],
    );
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "allowances.manage",
      targetUserId: id,
      targetRegionId: existing.regionId,
      before: before.rows[0] ?? null,
      after: { provider: body.provider, meterId: body.meterId, limitUnits: body.limitUnits },
    });
    return { ok: true };
  });

  app.get("/v1/admin/usage", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "usage.view");
    if (!admin) return;
    const scope = regionsFor(admin.access, "usage.view");
    const params: unknown[] = [];
    let where = "";
    if (scope !== "all") {
      if (!scope.length) return { records: [] };
      params.push(scope);
      where = `WHERE u."regionId" = ANY($1)`;
    }
    const result = await pool.query(
      `SELECT u.email, r.user_id, r.provider, r.units, r.input_tokens, r.output_tokens, r.status, r.created_at, u."regionId"
       FROM usage_records r JOIN "user" u ON u.id = r.user_id
       ${where}
       ORDER BY r.created_at DESC LIMIT 200`,
      params,
    );
    return { records: result.rows };
  });

  app.get("/v1/admin/roles", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "roles.view");
    if (!admin) return;
    const roles = await pool.query(`SELECT id, name, description, built_in, created_at FROM roles ORDER BY name`);
    const permissions = await pool.query(`SELECT role_id, permission, region_id FROM role_permissions`);
    const visible = [];
    for (const role of roles.rows) {
      const grants = permissions.rows
        .filter((row) => row.role_id === role.id)
        .map((row) => ({ permission: row.permission as string, regionId: (row.region_id as string | null) ?? null }));
      if (!admin.access.isOwner && !grantsWithinScope(admin.access, grants)) continue;
      visible.push({ ...role, permissions: grants });
    }
    return { roles: visible };
  });

  app.post("/v1/admin/roles", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "roles.manage");
    if (!admin) return;
    const body = (request.body ?? {}) as {
      name?: string;
      description?: string;
      permissions?: { permission: string; regionId?: string | null }[];
    };
    if (!body.name?.trim()) return reply.code(400).send({ error: "name is required." });
    const grants = body.permissions ?? [];
    const denied = grants.find((grant) => !isPermission(grant.permission) || !holdsGrant(admin.access, grant.permission, grant.regionId ?? null));
    if (denied) return reply.code(403).send({ error: "You cannot grant a permission or region you do not hold." });
    const roleId = newId("role");
    try {
      await pool.query(
        `INSERT INTO roles (id, name, description, created_by) VALUES ($1,$2,$3,$4)`,
        [roleId, body.name.trim(), body.description ?? "", admin.id],
      );
    } catch {
      return reply.code(409).send({ error: "A role with that name already exists." });
    }
    for (const grant of grants) {
      await pool.query(
        `INSERT INTO role_permissions (id, role_id, permission, region_id) VALUES ($1,$2,$3,$4)`,
        [newId("rp"), roleId, grant.permission, grant.regionId ?? null],
      );
    }
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "roles.create",
      targetRoleId: roleId,
      after: { name: body.name.trim(), permissions: grants },
    });
    return { role: { id: roleId, name: body.name.trim(), permissions: grants } };
  });

  app.get("/v1/admin/roles/:id", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "roles.view");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const role = await pool.query(`SELECT id, name, description, built_in, created_at FROM roles WHERE id = $1`, [id]);
    if (!role.rowCount || !(await roleInScope(pool, admin.access, id))) {
      return reply.code(404).send({ error: "Role not found." });
    }
    const grants = await loadRoleGrants(pool, id);
    return {
      role: {
        ...role.rows[0],
        permissions: grants,
      },
    };
  });

  app.patch("/v1/admin/roles/:id", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "roles.manage");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const role = await pool.query(`SELECT id, name, description, built_in FROM roles WHERE id = $1`, [id]);
    if (!role.rowCount || !(await roleInScope(pool, admin.access, id))) {
      return reply.code(404).send({ error: "Role not found." });
    }
    if (role.rows[0].built_in && !admin.isOwner) {
      return reply.code(403).send({ error: "Only the owner can change a built-in role." });
    }
    const body = (request.body ?? {}) as { name?: string; description?: string };
    const name = body.name?.trim() || role.rows[0].name;
    const description = body.description ?? role.rows[0].description;
    await pool.query(`UPDATE roles SET name = $2, description = $3, updated_at = now() WHERE id = $1`, [id, name, description]);
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "roles.edit",
      targetRoleId: id,
      before: { name: role.rows[0].name, description: role.rows[0].description },
      after: { name, description },
    });
    return { role: { id, name, description } };
  });

  app.put("/v1/admin/roles/:id/permissions", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "roles.manage");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const role = await pool.query(`SELECT id, built_in FROM roles WHERE id = $1`, [id]);
    if (!role.rowCount || !(await roleInScope(pool, admin.access, id))) {
      return reply.code(404).send({ error: "Role not found." });
    }
    if (role.rows[0].built_in && !admin.isOwner) {
      return reply.code(403).send({ error: "Only the owner can change a built-in role." });
    }
    const body = (request.body ?? {}) as { permissions?: { permission: string; regionId?: string | null }[] };
    const grants = body.permissions ?? [];
    const denied = grants.find((grant) => !isPermission(grant.permission) || !holdsGrant(admin.access, grant.permission as Permission, grant.regionId ?? null));
    if (denied) return reply.code(403).send({ error: "You cannot grant a permission or region you do not hold." });
    const before = await pool.query(`SELECT permission, region_id FROM role_permissions WHERE role_id = $1`, [id]);
    await pool.query(`DELETE FROM role_permissions WHERE role_id = $1`, [id]);
    for (const grant of grants) {
      await pool.query(
        `INSERT INTO role_permissions (id, role_id, permission, region_id) VALUES ($1,$2,$3,$4)`,
        [newId("rp"), id, grant.permission, grant.regionId ?? null],
      );
    }
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "roles.permissions",
      targetRoleId: id,
      before: before.rows,
      after: grants,
    });
    return { ok: true };
  });

  app.delete("/v1/admin/roles/:id", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "roles.manage");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const role = await pool.query(`SELECT id, name, built_in FROM roles WHERE id = $1`, [id]);
    if (!role.rowCount || !(await roleInScope(pool, admin.access, id))) {
      return reply.code(404).send({ error: "Role not found." });
    }
    if (role.rows[0].built_in) return reply.code(400).send({ error: "Built-in roles cannot be deleted." });
    await pool.query(`DELETE FROM roles WHERE id = $1`, [id]);
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "roles.delete",
      targetRoleId: id,
      before: { name: role.rows[0].name },
    });
    return { ok: true };
  });

  app.post("/v1/admin/users/:id/roles", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "roles.assign");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(admin, existing, "roles.assign", reply)) || !existing) return;
    const body = (request.body ?? {}) as { roleId?: string };
    if (!body.roleId) return reply.code(400).send({ error: "roleId is required." });
    const role = await pool.query(`SELECT id FROM roles WHERE id = $1`, [body.roleId]);
    if (!role.rowCount || !(await roleInScope(pool, admin.access, body.roleId))) {
      return reply.code(404).send({ error: "Role not found." });
    }
    const grants = await loadRoleGrants(pool, body.roleId);
    if (!grantsWithinScope(admin.access, grants)) {
      return reply.code(403).send({ error: "You cannot grant a permission or region you do not hold." });
    }
    await pool.query(
      `INSERT INTO user_roles (user_id, role_id, assigned_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
      [id, body.roleId, admin.id],
    );
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "roles.assign",
      targetUserId: id,
      targetRoleId: body.roleId,
      targetRegionId: existing.regionId,
      after: { roleId: body.roleId },
    });
    return { user: await loadAdminUser(pool, id) };
  });

  app.delete("/v1/admin/users/:id/roles/:roleId", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "roles.assign");
    if (!admin) return;
    const { id, roleId } = request.params as { id: string; roleId: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(admin, existing, "roles.assign", reply)) || !existing) return;
    const role = await pool.query(`SELECT id FROM roles WHERE id = $1`, [roleId]);
    if (!role.rowCount || !(await roleInScope(pool, admin.access, roleId))) {
      return reply.code(404).send({ error: "Role not found." });
    }
    await pool.query(`DELETE FROM user_roles WHERE user_id = $1 AND role_id = $2`, [id, roleId]);
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "roles.unassign",
      targetUserId: id,
      targetRoleId: roleId,
      targetRegionId: existing.regionId,
      before: { roleId },
    });
    return { user: await loadAdminUser(pool, id) };
  });

  app.get("/v1/admin/history", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "history.view");
    if (!admin) return;
    const query = request.query as {
      actorUserId?: string;
      targetUserId?: string;
      regionId?: string;
      action?: string;
      from?: string;
      to?: string;
    };
    const scope = regionsFor(admin.access, "history.view");
    const params: unknown[] = [];
    const where: string[] = [];
    if (scope !== "all") {
      if (!scope.length) return { actions: [] };
      params.push(scope);
      where.push(`(target_region_id = ANY($${params.length}))`);
    }
    if (query.actorUserId) {
      params.push(query.actorUserId);
      where.push(`actor_user_id = $${params.length}`);
    }
    if (query.targetUserId) {
      params.push(query.targetUserId);
      where.push(`target_user_id = $${params.length}`);
    }
    if (query.regionId) {
      if (scope !== "all" && !scope.includes(query.regionId)) return { actions: [] };
      params.push(query.regionId);
      where.push(`target_region_id = $${params.length}`);
    }
    if (query.action) {
      params.push(query.action);
      where.push(`action = $${params.length}`);
    }
    if (query.from) {
      params.push(query.from);
      where.push(`created_at >= $${params.length}`);
    }
    if (query.to) {
      params.push(query.to);
      where.push(`created_at <= $${params.length}`);
    }
    const result = await pool.query(
      `SELECT id, actor_user_id, action, target_user_id, target_role_id, target_region_id, before_json, after_json, created_at
       FROM admin_actions
       ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY created_at DESC
       LIMIT 200`,
      params,
    );
    return { actions: result.rows };
  });

  app.post("/v1/admin/owner/transfer", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply);
    if (!user) return;
    if (!user.isOwner) return reply.code(403).send({ error: "Only the owner can change the owner." });
    if (!isRecentSignIn(user, env.recentSignInMinutes)) {
      return reply.code(403).send({ error: "A recent sign-in is required to transfer ownership." });
    }
    const body = (request.body ?? {}) as { userId?: string; relinquish?: boolean };
    if (!body.userId) return reply.code(400).send({ error: "userId is required." });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const actor = await client.query(`SELECT id, "isOwner", disabled FROM "user" WHERE id = $1 FOR UPDATE`, [user.id]);
      if (!actor.rowCount || !actor.rows[0].isOwner || actor.rows[0].disabled) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "Only the owner can change the owner." });
      }
      const target = await client.query(`SELECT id, disabled FROM "user" WHERE id = $1 FOR UPDATE`, [body.userId]);
      if (!target.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "User not found." });
      }
      if (target.rows[0].disabled) {
        await client.query("ROLLBACK");
        return reply.code(400).send({ error: "Cannot transfer ownership to a disabled user." });
      }
      await client.query(`UPDATE "user" SET "isOwner" = TRUE, role = 'owner', "updatedAt" = now() WHERE id = $1`, [body.userId]);
      if (body.relinquish && body.userId !== user.id) {
        const owners = await client.query(`SELECT COUNT(*)::int AS n FROM "user" WHERE "isOwner" = TRUE`);
        if (owners.rows[0].n <= 1) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "The system cannot be left without an owner." });
        }
        await client.query(`UPDATE "user" SET "isOwner" = FALSE, role = 'admin', "updatedAt" = now() WHERE id = $1`, [user.id]);
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    await recordAction(pool, {
      actorUserId: user.id,
      action: "owner.transfer",
      targetUserId: body.userId,
      after: { relinquish: Boolean(body.relinquish) },
    });
    return { ok: true };
  });

  app.post("/v1/auth/sign-out", async (request, reply) => {
    const user = await loadSessionUser(auth, pool, request);
    if (user) {
      const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
      if (session?.session?.id) await pool.query(`DELETE FROM session WHERE id = $1`, [session.session.id]);
    }
    clearSessionCookie(reply);
    return { ok: true };
  });

  return { app, pool, auth };
}
