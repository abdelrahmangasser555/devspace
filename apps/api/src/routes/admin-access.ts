import { can, canSeeUserRegion } from "../access.js";
import { requireAdminActorPermission } from "../admin-auth.js";
import {
  ensureUserDevboxApps,
  isAppId,
  isChannel,
  loadUserDevboxAccess,
  withTransaction,
} from "../admin-control.js";
import { recordAction } from "../audit.js";
import { refuseUnmanagedUser } from "../manage.js";
import { loadAdminUser } from "../users.js";
import type { AppContext } from "../context.js";
import { newId } from "@devspace/db";

const QUOTA_PERIODS = new Set(["session", "weekly", "monthly", "other"]);
const BIGINT_MAX = 9223372036854775807n;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object";
}

function isQuotaLimit(value: unknown): value is number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) return false;
  return BigInt(value) <= BIGINT_MAX;
}

export function registerAdminAccessRoutes({ app, pool, auth }: AppContext) {
  app.get("/v1/admin/users/:id/devbox-access", async (request, reply) => {
    const admin = await requireAdminActorPermission(auth, pool, request, reply, "devbox.view");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if (!existing || !canSeeUserRegion(admin.access, "devbox.view", existing.regionId)) {
      return reply.code(404).send({ error: "User not found." });
    }
    return loadUserDevboxAccess(pool, id);
  });

  app.put("/v1/admin/users/:id/apps", async (request, reply) => {
    const admin = await requireAdminActorPermission(auth, pool, request, reply, "devbox.manage");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(pool, admin, existing, "devbox.manage", reply)) || !existing) return;
    const body = (request.body ?? {}) as { apps?: unknown };
    if (!Array.isArray(body.apps) || body.apps.length === 0) {
      return reply.code(400).send({ error: "apps is required." });
    }
    for (const item of body.apps) {
      if (!isRecord(item) || typeof item.appId !== "string" || !isAppId(item.appId) || typeof item.enabled !== "boolean") {
        return reply.code(400).send({ error: "Each app needs appId and enabled." });
      }
    }
    const before = await loadUserDevboxAccess(pool, id);
    await withTransaction(pool, async (client) => {
      await ensureUserDevboxApps(client, id, existing.regionId);
      for (const item of body.apps as { appId: string; enabled: boolean }[]) {
        await client.query(
          `UPDATE user_devbox_apps SET enabled = $3, updated_at = now()
           WHERE user_id = $1 AND app_id = $2`,
          [id, item.appId, item.enabled],
        );
      }
      await recordAction(client, {
        actorUserId: admin.id,
        action: "devbox.apps",
        targetUserId: id,
        targetRegionId: existing.regionId,
        before: before?.apps,
        after: body.apps,
      });
    });
    return loadUserDevboxAccess(pool, id);
  });

  app.put("/v1/admin/users/:id/channels", async (request, reply) => {
    const admin = await requireAdminActorPermission(auth, pool, request, reply, "devbox.manage");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(pool, admin, existing, "devbox.manage", reply)) || !existing) return;
    const body = (request.body ?? {}) as { channels?: unknown };
    if (!Array.isArray(body.channels) || body.channels.length === 0) {
      return reply.code(400).send({ error: "channels is required." });
    }
    for (const item of body.channels) {
      if (
        !isRecord(item) ||
        typeof item.appId !== "string" ||
        !isAppId(item.appId) ||
        typeof item.channel !== "string" ||
        !isChannel(item.channel)
      ) {
        return reply.code(400).send({ error: "Each channel needs a known appId and channel." });
      }
    }
    const before = await loadUserDevboxAccess(pool, id);
    await withTransaction(pool, async (client) => {
      await ensureUserDevboxApps(client, id, existing.regionId);
      for (const item of body.channels as { appId: string; channel: string }[]) {
        await client.query(
          `UPDATE user_devbox_apps SET channel = $3, updated_at = now()
           WHERE user_id = $1 AND app_id = $2`,
          [id, item.appId, item.channel],
        );
      }
      await recordAction(client, {
        actorUserId: admin.id,
        action: "devbox.channels",
        targetUserId: id,
        targetRegionId: existing.regionId,
        before: before?.apps,
        after: body.channels,
      });
    });
    return loadUserDevboxAccess(pool, id);
  });

  app.put("/v1/admin/users/:id/devbox-region", async (request, reply) => {
    const admin = await requireAdminActorPermission(auth, pool, request, reply, "devbox.manage");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(pool, admin, existing, "devbox.manage", reply)) || !existing) return;
    const body = (request.body ?? {}) as { regionId?: string | null };
    if (body.regionId === undefined) return reply.code(400).send({ error: "regionId is required." });
    const regionId = body.regionId;
    if (!can(admin.access, "devbox.manage", regionId)) {
      return reply.code(403).send({ error: "You do not have permission to do that." });
    }
    if (regionId) {
      const region = await pool.query(`SELECT id FROM regions WHERE id = $1`, [regionId]);
      if (!region.rowCount) return reply.code(400).send({ error: "Unknown region." });
    }
    await withTransaction(pool, async (client) => {
      await client.query(`UPDATE "user" SET "regionId" = $2, "updatedAt" = now() WHERE id = $1`, [id, regionId]);
      await recordAction(client, {
        actorUserId: admin.id,
        action: "devbox.region",
        targetUserId: id,
        targetRegionId: regionId,
        before: { regionId: existing.regionId },
        after: { regionId },
      });
    });
    return loadUserDevboxAccess(pool, id);
  });

  app.put("/v1/admin/users/:id/quotas", async (request, reply) => {
    const admin = await requireAdminActorPermission(auth, pool, request, reply, "quotas.manage");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(pool, admin, existing, "quotas.manage", reply)) || !existing) return;
    const body = (request.body ?? {}) as { provider?: string; period?: string; limitUnits?: number };
    if (typeof body.provider !== "string" || !body.provider.trim() || !body.period || body.limitUnits === undefined) {
      return reply.code(400).send({ error: "provider, period and limitUnits are required." });
    }
    const provider = body.provider.trim();
    if (!QUOTA_PERIODS.has(body.period) || !isQuotaLimit(body.limitUnits)) {
      return reply.code(400).send({ error: "Unknown period or invalid limitUnits." });
    }
    const before = await pool.query(
      `SELECT provider, period, limit_units FROM provider_quotas
       WHERE user_id = $1 AND provider = $2 AND period = $3`,
      [id, provider, body.period],
    );
    await withTransaction(pool, async (client) => {
      await client.query(
        `INSERT INTO provider_quotas (id, user_id, provider, period, limit_units)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (user_id, provider, period) DO UPDATE SET
           limit_units = EXCLUDED.limit_units,
           updated_at = now()`,
        [newId("pqa"), id, provider, body.period, body.limitUnits],
      );
      const proxyProvider = provider === "anthropic" ? "claude" : provider === "openai" ? "codex" : provider;
      if (proxyProvider === "claude" || proxyProvider === "codex" || proxyProvider === "grok") {
        await client.query(
          `INSERT INTO allowances (id, user_id, provider, meter_id, kind, label, limit_units)
           VALUES ($1,$2,$3,$4,$4,$5,$6)
           ON CONFLICT (user_id, provider, meter_id) DO UPDATE SET
             limit_units = EXCLUDED.limit_units,
             updated_at = now()`,
          [newId("alw"), id, proxyProvider, body.period, `${proxyProvider} ${body.period}`, body.limitUnits],
        );
      }
      await recordAction(client, {
        actorUserId: admin.id,
        action: "quotas.update",
        targetUserId: id,
        targetRegionId: existing.regionId,
        before: before.rows[0] ?? null,
        after: { provider: body.provider, period: body.period, limitUnits: body.limitUnits },
      });
    });
    return loadUserDevboxAccess(pool, id);
  });
}
