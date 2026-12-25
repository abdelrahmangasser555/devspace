import { newId } from "@devspace/db";
import { can, hasAllRegionGrant } from "../access.js";
import { requireAdminActorPermission } from "../admin-auth.js";
import { isAppId, isChannel, loadDevboxDefaults, withTransaction } from "../admin-control.js";
import { recordAction } from "../audit.js";
import type { AppContext } from "../context.js";

export function registerAdminDefaultRoutes({ app, pool, auth }: AppContext) {
  app.get("/v1/admin/devbox-defaults", async (request, reply) => {
    const admin = await requireAdminActorPermission(auth, pool, request, reply, "defaults.view");
    if (!admin) return;
    const regionId = ((request.query as { regionId?: string }).regionId ?? "").trim() || null;
    if (regionId && !can(admin.access, "defaults.view", regionId)) {
      return reply.code(404).send({ error: "Region not found." });
    }
    if (!regionId && !hasAllRegionGrant(admin.access, "defaults.view") && !admin.access.isOwner) {
      const scoped = admin.regionId;
      if (!scoped || !can(admin.access, "defaults.view", scoped)) {
        return reply.code(403).send({ error: "You do not have permission to do that." });
      }
      return { defaults: await loadDevboxDefaults(pool, scoped) };
    }
    return { defaults: await loadDevboxDefaults(pool, regionId) };
  });

  app.put("/v1/admin/devbox-defaults", async (request, reply) => {
    const admin = await requireAdminActorPermission(auth, pool, request, reply, "defaults.manage");
    if (!admin) return;
    const body = (request.body ?? {}) as {
      regionId?: string | null;
      apps?: string[];
      channel?: string;
      openbotInstance?: { enabled?: boolean; instanceId?: string; displayName?: string };
    };
    const regionId = body.regionId === undefined ? null : body.regionId;
    if (regionId) {
      if (!can(admin.access, "defaults.manage", regionId)) {
        return reply.code(403).send({ error: "You do not have permission to do that." });
      }
      const region = await pool.query(`SELECT id FROM regions WHERE id = $1`, [regionId]);
      if (!region.rowCount) return reply.code(400).send({ error: "Unknown region." });
    } else if (!hasAllRegionGrant(admin.access, "defaults.manage")) {
      return reply.code(403).send({ error: "You do not have permission to do that." });
    }
    const apps = [...new Set((body.apps ?? []).filter(isAppId))];
    if (!apps.length) return reply.code(400).send({ error: "apps must include t3code or openbot." });
    const channel = body.channel ?? "stable";
    if (!isChannel(channel)) return reply.code(400).send({ error: "Unknown channel." });
    const instance = body.openbotInstance ?? {};
    const openbotInstance = {
      enabled: instance.enabled !== false,
      instanceId: instance.instanceId?.trim() || "default",
      displayName: instance.displayName?.trim() || "DevSpace OpenBot",
    };
    const before = await loadDevboxDefaults(pool, regionId);
    await withTransaction(pool, async (client) => {
      if (regionId) {
        await client.query(
          `INSERT INTO devbox_defaults (id, region_id, apps, channel, openbot_instance, updated_by)
           VALUES ($1,$2,$3::jsonb,$4,$5::jsonb,$6)
           ON CONFLICT (region_id) WHERE region_id IS NOT NULL DO UPDATE SET
             apps = EXCLUDED.apps,
             channel = EXCLUDED.channel,
             openbot_instance = EXCLUDED.openbot_instance,
             updated_at = now(),
             updated_by = EXCLUDED.updated_by`,
          [newId("def"), regionId, JSON.stringify(apps), channel, JSON.stringify(openbotInstance), admin.id],
        );
      } else {
        await client.query(
          `UPDATE devbox_defaults
           SET apps = $1::jsonb, channel = $2, openbot_instance = $3::jsonb, updated_at = now(), updated_by = $4
           WHERE region_id IS NULL`,
          [JSON.stringify(apps), channel, JSON.stringify(openbotInstance), admin.id],
        );
      }
      await recordAction(client, {
        actorUserId: admin.id,
        action: "defaults.update",
        targetRegionId: regionId,
        before,
        after: { regionId, apps, channel, openbotInstance },
      });
    });
    return { defaults: await loadDevboxDefaults(pool, regionId) };
  });
}
