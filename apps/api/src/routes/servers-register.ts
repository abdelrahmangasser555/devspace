import { can } from "../access.js";
import { recordAction } from "../audit.js";
import type { AppContext } from "../context.js";
import { requireServersPermission } from "../servers-session.js";
import {
  loadServer,
  mintNodeToken,
  newServerId,
  publicServer,
  regionScopeSql,
  serverVisible,
} from "../servers-store.js";

export function registerServerRegisterRoutes({ app, pool, auth }: AppContext) {
  app.get("/v1/admin/servers", async (request, reply) => {
    const admin = await requireServersPermission(auth, pool, request, reply, "servers.view");
    if (!admin) return;
    const query = request.query as { regionId?: string };
    const params: unknown[] = [];
    const scope = regionScopeSql(admin, "servers.view", "region_id", params);
    if (!scope) return { servers: [] };
    const where = [`removed_at IS NULL`, scope];
    if (query.regionId) {
      if (!can(admin.access, "servers.view", query.regionId)) return { servers: [] };
      params.push(query.regionId);
      where.push(`region_id = $${params.length}`);
    }
    const result = await pool.query(
      `SELECT id, region_id, hostname, address, ssh_port, status, node_token_prefix,
              last_heartbeat_at, last_heartbeat_ok, last_heartbeat_message, created_at, removed_at
       FROM servers WHERE ${where.join(" AND ")} ORDER BY hostname`,
      params,
    );
    return { servers: result.rows.map(publicServer) };
  });

  app.post("/v1/admin/servers", async (request, reply) => {
    const body = (request.body ?? {}) as {
      hostname?: string;
      address?: string;
      regionId?: string;
      sshPort?: number;
    };
    const hostname = body.hostname?.trim() ?? "";
    const address = body.address?.trim() ?? "";
    const regionId = body.regionId?.trim() ?? "";
    if (!hostname || !address || !regionId) {
      return reply.code(400).send({ error: "hostname, address and regionId are required." });
    }
    const admin = await requireServersPermission(auth, pool, request, reply, "servers.add", regionId);
    if (!admin) return;
    const region = await pool.query(`SELECT id FROM regions WHERE id = $1`, [regionId]);
    if (!region.rowCount) return reply.code(400).send({ error: "Unknown region." });
    const minted = mintNodeToken();
    const id = newServerId();
    try {
      await pool.query(
        `INSERT INTO servers (id, region_id, hostname, address, ssh_port, node_token_hash, node_token_prefix)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [id, regionId, hostname, address, body.sshPort ?? 22, minted.hash, minted.prefix],
      );
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "23505") return reply.code(409).send({ error: "A server with that hostname already exists in this region." });
      throw error;
    }
    const created = await loadServer(pool, id);
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "servers.add",
      targetRegionId: regionId,
      after: { id, hostname, address, regionId },
    });
    return { server: created ? publicServer(created) : null, nodeToken: minted.token };
  });

  app.delete("/v1/admin/servers/:id", async (request, reply) => {
    const admin = await requireServersPermission(auth, pool, request, reply, "servers.remove");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadServer(pool, id);
    if (!serverVisible(admin, "servers.remove", existing)) {
      return reply.code(404).send({ error: "Server not found." });
    }
    await pool.query(
      `UPDATE servers SET status = 'removed', removed_at = now() WHERE id = $1 AND removed_at IS NULL`,
      [id],
    );
    await pool.query(`DELETE FROM user_server_pins WHERE server_id = $1`, [id]);
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "servers.remove",
      targetRegionId: existing.region_id,
      before: publicServer(existing),
    });
    return { ok: true };
  });

  app.put("/v1/admin/servers/pins", async (request, reply) => {
    const admin = await requireServersPermission(auth, pool, request, reply, "servers.add");
    if (!admin) return;
    const body = (request.body ?? {}) as { userId?: string; serverId?: string };
    if (!body.userId || !body.serverId) {
      return reply.code(400).send({ error: "userId and serverId are required." });
    }
    const server = await loadServer(pool, body.serverId);
    if (!serverVisible(admin, "servers.add", server) && !serverVisible(admin, "servers.view", server)) {
      return reply.code(404).send({ error: "Server not found." });
    }
    if (!can(admin.access, "servers.add", server.region_id) && !admin.access.isOwner) {
      return reply.code(403).send({ error: "You do not have permission to do that." });
    }
    const user = await pool.query(`SELECT id, "regionId" FROM "user" WHERE id = $1`, [body.userId]);
    if (!user.rowCount) return reply.code(404).send({ error: "User not found." });
    const userRegion = user.rows[0].regionId as string | null;
    if (!admin.access.isOwner) {
      if (!userRegion || userRegion !== server.region_id || !can(admin.access, "servers.add", userRegion)) {
        return reply.code(404).send({ error: "User not found." });
      }
    } else if (userRegion && userRegion !== server.region_id) {
      return reply.code(400).send({ error: "The user and the PC must be in the same region." });
    }
    await pool.query(
      `INSERT INTO user_server_pins (user_id, server_id, region_id)
       VALUES ($1,$2,$3)
       ON CONFLICT (user_id) DO UPDATE SET server_id = EXCLUDED.server_id, region_id = EXCLUDED.region_id, pinned_at = now()`,
      [body.userId, server.id, server.region_id],
    );
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "servers.pin",
      targetUserId: body.userId,
      targetRegionId: server.region_id,
      after: { userId: body.userId, serverId: server.id },
    });
    return { pin: { userId: body.userId, serverId: server.id, regionId: server.region_id } };
  });

  app.get("/v1/admin/servers/pins/:userId", async (request, reply) => {
    const admin = await requireServersPermission(auth, pool, request, reply, "servers.view");
    if (!admin) return;
    const { userId } = request.params as { userId: string };
    const result = await pool.query(
      `SELECT user_id, server_id, region_id, pinned_at FROM user_server_pins WHERE user_id = $1`,
      [userId],
    );
    const pin = result.rows[0];
    if (!pin) return reply.code(404).send({ error: "Pin not found." });
    if (!can(admin.access, "servers.view", pin.region_id)) {
      return reply.code(404).send({ error: "Pin not found." });
    }
    return {
      pin: {
        userId: pin.user_id,
        serverId: pin.server_id,
        regionId: pin.region_id,
        pinnedAt: pin.pinned_at,
      },
    };
  });
}
