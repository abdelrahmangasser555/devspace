import { requireAdminActorPermission, requireGlobalPermission } from "../admin-auth.js";
import { newReservationId, releaseFeatureReservations, withTransaction } from "../admin-control.js";
import { recordAction } from "../audit.js";
import type { AppContext } from "../context.js";

function mapFeature(row: Record<string, unknown>) {
  return {
    id: row.id,
    name: row.name,
    enabled: Boolean(row.enabled),
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  };
}

function mapReservation(row: Record<string, unknown>) {
  return {
    id: row.id,
    featureId: row.feature_id,
    userId: row.user_id ?? null,
    regionId: row.region_id ?? null,
    resourceKind: row.resource_kind,
    status: row.status,
    reservedAt: row.reserved_at instanceof Date ? row.reserved_at.toISOString() : String(row.reserved_at),
    releasedAt: row.released_at
      ? row.released_at instanceof Date
        ? row.released_at.toISOString()
        : String(row.released_at)
      : null,
  };
}

export function registerAdminFeatureRoutes({ app, pool, auth }: AppContext) {
  app.get("/v1/admin/features", async (request, reply) => {
    const admin = await requireAdminActorPermission(auth, pool, request, reply, "features.view");
    if (!admin) return;
    const result = await pool.query(`SELECT id, name, enabled, updated_at FROM feature_switches ORDER BY id`);
    return { features: result.rows.map(mapFeature) };
  });

  app.put("/v1/admin/features/:id", async (request, reply) => {
    const admin = await requireGlobalPermission(auth, pool, request, reply, "features.manage");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { enabled?: boolean };
    if (typeof body.enabled !== "boolean") return reply.code(400).send({ error: "enabled is required." });
    let released = 0;
    const missing = await withTransaction(pool, async (client) => {
      const existing = await client.query(`SELECT id, name, enabled FROM feature_switches WHERE id = $1 FOR UPDATE`, [id]);
      if (!existing.rowCount) return true;
      await client.query(
        `UPDATE feature_switches SET enabled = $2, updated_at = now(), updated_by = $3 WHERE id = $1`,
        [id, body.enabled, admin.id],
      );
      if (!body.enabled) released = await releaseFeatureReservations(client, id);
      await recordAction(client, {
        actorUserId: admin.id,
        action: body.enabled ? "features.enable" : "features.disable",
        before: { enabled: existing.rows[0].enabled },
        after: { enabled: body.enabled, released },
      });
      return false;
    });
    if (missing) return reply.code(404).send({ error: "Feature not found." });
    const feature = await pool.query(`SELECT id, name, enabled, updated_at FROM feature_switches WHERE id = $1`, [id]);
    return { feature: mapFeature(feature.rows[0]), released };
  });

  app.get("/v1/admin/features/:id/reservations", async (request, reply) => {
    const admin = await requireAdminActorPermission(auth, pool, request, reply, "features.view");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const feature = await pool.query(`SELECT id FROM feature_switches WHERE id = $1`, [id]);
    if (!feature.rowCount) return reply.code(404).send({ error: "Feature not found." });
    const rows = await pool.query(
      `SELECT * FROM feature_reservations WHERE feature_id = $1 ORDER BY reserved_at DESC`,
      [id],
    );
    return { reservations: rows.rows.map(mapReservation) };
  });

  app.post("/v1/admin/features/:id/reservations", async (request, reply) => {
    const admin = await requireGlobalPermission(auth, pool, request, reply, "features.manage");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { userId?: string; resourceKind?: string };
    if (typeof body.resourceKind !== "string" || !body.resourceKind.trim()) return reply.code(400).send({ error: "resourceKind is required." });
    const resourceKind = body.resourceKind.trim();
    const reservationId = newReservationId();
    const outcome = await withTransaction(pool, async (client) => {
      const feature = await client.query(`SELECT id, enabled FROM feature_switches WHERE id = $1 FOR UPDATE`, [id]);
      if (!feature.rowCount) return { status: 404 as const, error: "Feature not found." };
      if (!feature.rows[0].enabled) {
        return { status: 409 as const, error: "This feature is disabled, so resources are not reserved." };
      }
      let regionId: string | null = null;
      if (body.userId) {
        const user = await client.query(`SELECT id, "regionId" FROM "user" WHERE id = $1`, [body.userId]);
        if (!user.rowCount) return { status: 404 as const, error: "User not found." };
        regionId = user.rows[0].regionId;
      }
      await client.query(
        `INSERT INTO feature_reservations (id, feature_id, user_id, region_id, resource_kind, status)
         VALUES ($1,$2,$3,$4,$5,'reserved')`,
        [reservationId, id, body.userId ?? null, regionId, resourceKind],
      );
      await recordAction(client, {
        actorUserId: admin.id,
        action: "features.reserve",
        targetUserId: body.userId ?? null,
        targetRegionId: regionId,
        after: { featureId: id, resourceKind: resourceKind },
      });
      const row = await client.query(`SELECT * FROM feature_reservations WHERE id = $1`, [reservationId]);
      return { status: 200 as const, reservation: mapReservation(row.rows[0]) };
    });
    if (outcome.status !== 200) return reply.code(outcome.status).send({ error: outcome.error });
    return { reservation: outcome.reservation };
  });
}
