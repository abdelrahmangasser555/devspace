import { newId } from "@devspace/db";
import { can, canSeeUserRegion } from "../access.js";
import { requireAdminActorPermission } from "../admin-auth.js";
import { loadUserDevboxAccess, withTransaction } from "../admin-control.js";
import { recordAction } from "../audit.js";
import { refuseUnmanagedUser } from "../manage.js";
import { loadAdminUser } from "../users.js";
import type { AppContext } from "../context.js";

function mapMigration(row: Record<string, unknown>) {
  return {
    id: row.id,
    userId: row.user_id,
    fromRegionId: row.from_region_id ?? null,
    toRegionId: row.to_region_id,
    status: row.status,
    reason: row.reason,
    actorUserId: row.actor_user_id ?? null,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

export function registerAdminRegionRoutes({ app, pool, auth }: AppContext) {
  app.get("/v1/admin/users/:id/region-migrations", async (request, reply) => {
    const admin = await requireAdminActorPermission(auth, pool, request, reply, "devbox.view");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if (!existing || !canSeeUserRegion(admin.access, "devbox.view", existing.regionId)) {
      return reply.code(404).send({ error: "User not found." });
    }
    const rows = await pool.query(
      `SELECT * FROM region_migrations WHERE user_id = $1 ORDER BY created_at DESC`,
      [id],
    );
    return { migrations: rows.rows.map(mapMigration) };
  });

  app.post("/v1/admin/users/:id/region-migrations", async (request, reply) => {
    const admin = await requireAdminActorPermission(auth, pool, request, reply, "devbox.manage");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(pool, admin, existing, "devbox.manage", reply)) || !existing) return;
    const body = (request.body ?? {}) as { toRegionId?: string; reason?: string };
    const toRegionId = typeof body.toRegionId === "string" ? body.toRegionId.trim() : "";
    if (!toRegionId) return reply.code(400).send({ error: "toRegionId is required." });
    if (existing.regionId === toRegionId) {
      return reply.code(409).send({ error: "The user is already assigned to that region." });
    }
    if (!can(admin.access, "devbox.manage", toRegionId)) {
      return reply.code(403).send({ error: "You do not have permission to do that." });
    }
    const region = await pool.query(`SELECT id FROM regions WHERE id = $1`, [toRegionId]);
    if (!region.rowCount) return reply.code(400).send({ error: "Unknown region." });
    const migrationId = newId("rgm");
    await withTransaction(pool, async (client) => {
      await client.query(`UPDATE "user" SET "regionId" = $2, "updatedAt" = now() WHERE id = $1`, [id, toRegionId]);
      await client.query(
        `INSERT INTO region_migrations (id, user_id, from_region_id, to_region_id, status, reason, actor_user_id)
         VALUES ($1,$2,$3,$4,'completed',$5,$6)`,
        [migrationId, id, existing.regionId, toRegionId, typeof body.reason === "string" ? body.reason.trim() : "", admin.id],
      );
      await recordAction(client, {
        actorUserId: admin.id,
        action: "devbox.region_migrate",
        targetUserId: id,
        targetRegionId: toRegionId,
        before: { regionId: existing.regionId },
        after: { regionId: toRegionId, reason: typeof body.reason === "string" ? body.reason.trim() : "" },
      });
    });
    const row = await pool.query(`SELECT * FROM region_migrations WHERE id = $1`, [migrationId]);
    return { migration: mapMigration(row.rows[0]), access: await loadUserDevboxAccess(pool, id) };
  });
}
