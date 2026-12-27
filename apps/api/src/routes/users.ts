import type { FastifyReply, FastifyRequest } from "fastify";
import { newId } from "@devspace/db";
import { can, canSeeUserRegion, regionsFor } from "../access.js";
import { recordAction } from "../audit.js";
import { refuseUnmanagedUser } from "../manage.js";
import { PERMISSIONS } from "../permissions.js";
import { requireAdmin, requirePermission } from "../session.js";
import {
  endUserAccess,
  ensureAuthMethods,
  findUserIdByEmail,
  issueSetupLink,
  normalizeEmail,
  ownerCount,
  syncPrimaryEmail,
} from "../identity.js";
import { loadAdminUser, loadVisibleAdminUser } from "../users.js";
import type { AppContext } from "../context.js";

export function registerUserRoutes({ app, pool, auth }: AppContext) {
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
      user: await loadVisibleAdminUser(pool, admin.access, userId),
      setupUrl: setup?.setupUrl ?? null,
      setupExpiresAt: setup?.expiresAt ?? null,
    };
  });

  app.get("/v1/admin/users/:id", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "users.view");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const user = await loadVisibleAdminUser(pool, admin.access, id);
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
    const sessions = (
      await pool.query(
        `SELECT id, "createdAt", "updatedAt", "expiresAt", "ipAddress", "userAgent"
         FROM session WHERE "userId" = $1 ORDER BY "updatedAt" DESC LIMIT 20`,
        [id],
      )
    ).rows;
    const emails = (
      await pool.query(`SELECT id, email, is_primary, created_at FROM user_emails WHERE user_id = $1 ORDER BY is_primary DESC, created_at`, [id])
    ).rows;
    const workspaces = can(admin.access, "devbox.view", user.regionId)
      ? (
          await pool.query(
            `SELECT id, name, repo_url, branch, dirty_files, container_state, last_opened_at, updated_at
             FROM devbox_workspaces WHERE user_id = $1 ORDER BY updated_at DESC`,
            [id],
          ).catch(() => ({ rows: [] }))
        ).rows
      : [];
    const apps = can(admin.access, "devbox.view", user.regionId)
      ? (
          await pool.query(`SELECT app_id, enabled, channel, updated_at FROM user_devbox_apps WHERE user_id = $1 ORDER BY app_id`, [id]).catch(() => ({
            rows: [],
          }))
        ).rows
      : [];
    const pins = can(admin.access, "servers.view", user.regionId)
      ? (
          await pool.query(
            `SELECT p.server_id, p.region_id, p.pinned_at, s.hostname, s.status
             FROM user_server_pins p JOIN servers s ON s.id = p.server_id WHERE p.user_id = $1`,
            [id],
          ).catch(() => ({ rows: [] }))
        ).rows
      : [];
    const audit = can(admin.access, "history.view", user.regionId)
      ? (
          await pool.query(
            `SELECT id, actor_user_id, action, target_user_id, target_region_id, created_at
             FROM admin_actions WHERE target_user_id = $1 OR actor_user_id = $1
             ORDER BY created_at DESC LIMIT 40`,
            [id],
          )
        ).rows
      : [];
    const quotas = (
      await pool.query(`SELECT provider, period, limit_units, used_units FROM provider_quotas WHERE user_id = $1 ORDER BY provider, period`, [id]).catch(
        () => ({ rows: [] }),
      )
    ).rows;
    return { user, allowances, usage, tokens, sessions, emails, workspaces, apps, pins, audit, quotas };
  });

  app.patch("/v1/admin/users/:id", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "users.edit");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(pool, admin, existing, "users.edit", reply)) || !existing) return;
    const body = (request.body ?? {}) as {
      name?: string;
      regionId?: string | null;
      devboxEnabled?: boolean;
      twoFactorEnforced?: boolean;
      active?: boolean;
    };
    const name = body.name?.trim();
    const desktopFields =
      body.regionId !== undefined || body.devboxEnabled !== undefined || body.twoFactorEnforced !== undefined || body.active !== undefined;
    if (!name && !desktopFields) return reply.code(400).send({ error: "name is required." });
    if (body.regionId) {
      const region = await pool.query(`SELECT id FROM regions WHERE id = $1`, [body.regionId]);
      if (!region.rowCount) return reply.code(400).send({ error: "Unknown region." });
    }
    if (body.regionId !== undefined && body.regionId !== existing.regionId && !can(admin.access, "devbox.manage", body.regionId)) {
      return reply.code(403).send({ error: "You do not have permission to do that.", code: "forbidden" });
    }
    if (desktopFields) {
      await pool.query(
        `UPDATE "user" SET
           "regionId" = CASE WHEN $2::boolean THEN $3 ELSE "regionId" END,
           "devboxEnabled" = COALESCE($4::boolean, "devboxEnabled"),
           "twoFactorEnforced" = COALESCE($5::boolean, "twoFactorEnforced"),
           disabled = COALESCE($6::boolean, disabled),
           "updatedAt" = now()
         WHERE id = $1`,
        [
          id,
          body.regionId !== undefined,
          body.regionId ?? null,
          body.devboxEnabled ?? null,
          body.twoFactorEnforced ?? null,
          body.active === undefined ? null : !body.active,
        ],
      );
    }
    if (name) await pool.query(`UPDATE "user" SET name = $2, "updatedAt" = now() WHERE id = $1`, [id, name]);
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "users.edit",
      targetUserId: id,
      targetRegionId: existing.regionId,
      before: { name: existing.name, regionId: existing.regionId },
      after: { name: name ?? existing.name, ...body },
    });
    return { user: await loadVisibleAdminUser(pool, admin.access, id) };
  });

  async function setDisabled(request: FastifyRequest, reply: FastifyReply, disabled: boolean) {
    const admin = await requirePermission(auth, pool, request, reply, "users.disable");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(pool, admin, existing, "users.disable", reply)) || !existing) return;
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
    return { user: await loadVisibleAdminUser(pool, admin.access, id) };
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
    if ((await refuseUnmanagedUser(pool, admin, existing, "users.edit", reply)) || !existing) return;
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
    return { user: await loadVisibleAdminUser(pool, admin.access, id) };
  });

  app.delete("/v1/admin/users/:id/emails/:emailId", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "users.edit");
    if (!admin) return;
    const { id, emailId } = request.params as { id: string; emailId: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(pool, admin, existing, "users.edit", reply)) || !existing) return;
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
    return { user: await loadVisibleAdminUser(pool, admin.access, id) };
  });

  app.put("/v1/admin/users/:id/sign-in-methods", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "users.edit");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(pool, admin, existing, "users.edit", reply)) || !existing) return;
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
    return { user: await loadVisibleAdminUser(pool, admin.access, id) };
  });

  app.put("/v1/admin/users/:id/2fa-policy", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "users.2fa");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(pool, admin, existing, "users.2fa", reply)) || !existing) return;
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
    return { user: await loadVisibleAdminUser(pool, admin.access, id) };
  });

  app.post("/v1/admin/users/:id/2fa-reset", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "users.2fa");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(pool, admin, existing, "users.2fa", reply)) || !existing) return;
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
    return { user: await loadVisibleAdminUser(pool, admin.access, id) };
  });

  app.post("/v1/admin/users/:id/setup-link", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "users.setup_links");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(pool, admin, existing, "users.setup_links", reply)) || !existing) return;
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
    if ((await refuseUnmanagedUser(pool, admin, existing, "devbox.manage", reply)) || !existing) return;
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
    return { user: await loadVisibleAdminUser(pool, admin.access, id) };
  });
}
