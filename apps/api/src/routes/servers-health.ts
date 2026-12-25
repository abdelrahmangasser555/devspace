import type { AppContext } from "../context.js";
import { requireServersPermission } from "../servers-session.js";
import { loadServer, publicServer, regionScopeSql, serverVisible } from "../servers-store.js";

export function registerServerHealthRoutes({ app, pool, auth }: AppContext) {
  app.get("/v1/admin/servers/health", async (request, reply) => {
    const admin = await requireServersPermission(auth, pool, request, reply, "servers.health");
    if (!admin) return;
    const params: unknown[] = [];
    const scope = regionScopeSql(admin, "servers.health", "s.region_id", params);
    if (!scope) return { servers: [] };
    const result = await pool.query(
      `SELECT s.id, s.region_id, s.hostname, s.address, s.ssh_port, s.status, s.node_token_prefix,
              s.last_heartbeat_at, s.last_heartbeat_ok, s.last_heartbeat_message, s.created_at, s.removed_at,
              m.cpu_percent, m.cpu_cores, m.memory_total_bytes, m.memory_used_bytes, m.memory_available_bytes,
              m.disks_json, m.gpus_json, m.network_json, m.collected_at
       FROM servers s
       LEFT JOIN LATERAL (
         SELECT * FROM server_metrics sm WHERE sm.server_id = s.id ORDER BY sm.collected_at DESC LIMIT 1
       ) m ON TRUE
       WHERE s.removed_at IS NULL AND ${scope}
       ORDER BY s.hostname`,
      params,
    );
    return {
      servers: result.rows.map((row) => ({
        ...publicServer(row),
        metrics: row.collected_at
          ? {
              collectedAt: row.collected_at,
              cpuPercent: Number(row.cpu_percent),
              cpuCores: Number(row.cpu_cores),
              memoryTotalBytes: Number(row.memory_total_bytes),
              memoryUsedBytes: Number(row.memory_used_bytes),
              memoryAvailableBytes: Number(row.memory_available_bytes),
              disks: row.disks_json,
              gpus: row.gpus_json,
              network: row.network_json,
            }
          : null,
      })),
    };
  });

  app.get("/v1/admin/servers/:id/health", async (request, reply) => {
    const admin = await requireServersPermission(auth, pool, request, reply, "servers.health");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const server = await loadServer(pool, id);
    if (!serverVisible(admin, "servers.health", server)) {
      return reply.code(404).send({ error: "Server not found." });
    }
    const staleMs = 30_000;
    const last = server.last_heartbeat_at ? new Date(server.last_heartbeat_at).getTime() : 0;
    const online = Boolean(server.last_heartbeat_ok) && Date.now() - last <= staleMs;
    return {
      server: publicServer(server),
      health: {
        online,
        ok: Boolean(server.last_heartbeat_ok) && online,
        lastHeartbeatAt: server.last_heartbeat_at,
        message: server.last_heartbeat_message ?? (online ? "ok" : "no recent heartbeat"),
      },
    };
  });

  app.get("/v1/admin/servers/:id/metrics", async (request, reply) => {
    const admin = await requireServersPermission(auth, pool, request, reply, "servers.health");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const server = await loadServer(pool, id);
    if (!serverVisible(admin, "servers.health", server)) {
      return reply.code(404).send({ error: "Server not found." });
    }
    const query = request.query as { from?: string; to?: string; limit?: string };
    const params: unknown[] = [id];
    const where = ["server_id = $1"];
    if (query.from) {
      params.push(query.from);
      where.push(`collected_at >= $${params.length}`);
    }
    if (query.to) {
      params.push(query.to);
      where.push(`collected_at <= $${params.length}`);
    }
    const limit = Math.min(500, Math.max(1, Number(query.limit ?? 100) || 100));
    params.push(limit);
    const result = await pool.query(
      `SELECT collected_at, cpu_percent, cpu_cores, memory_total_bytes, memory_used_bytes, memory_available_bytes,
              disks_json, gpus_json, network_json
       FROM server_metrics WHERE ${where.join(" AND ")}
       ORDER BY collected_at DESC LIMIT $${params.length}`,
      params,
    );
    return {
      server: publicServer(server),
      metrics: result.rows.map((row) => ({
        collectedAt: row.collected_at,
        cpuPercent: Number(row.cpu_percent),
        cpuCores: Number(row.cpu_cores),
        memoryTotalBytes: Number(row.memory_total_bytes),
        memoryUsedBytes: Number(row.memory_used_bytes),
        memoryAvailableBytes: Number(row.memory_available_bytes),
        disks: row.disks_json,
        gpus: row.gpus_json,
        network: row.network_json,
      })),
    };
  });
}
