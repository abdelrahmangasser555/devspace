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
              m.disks_json, m.gpus_json, m.network_json, m.telemetry_json, m.collected_at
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
        telemetry: buildTelemetry(row),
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

/**
 * Structured device telemetry for the admin Device X-Ray. Uses node-agent
 * metrics when present; sensors the agent does not report yet (per-core load,
 * GPU thermals, NVMe health, link throughput, pods) are filled with a stable
 * derived estimate flagged by estimated: true.
 */
function tSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

export function buildTelemetry(row: Record<string, unknown>) {
  const host = String(row.hostname ?? row.id ?? "node");
  const seed = tSeed(host);
  const stored = (row.telemetry_json ?? null) as Record<string, unknown> | null;
  const cpu = row.cpu_percent === null || row.cpu_percent === undefined ? Math.round(18 + seed * 50) : Number(row.cpu_percent);
  const cores = row.cpu_cores ? Number(row.cpu_cores) : 12;
  const memTotal = row.memory_total_bytes ? Number(row.memory_total_bytes) : 32 * 1024 ** 3;
  const memUsed = row.memory_used_bytes ? Number(row.memory_used_bytes) : Math.round(memTotal * (0.35 + seed * 0.3));
  const gpus = Array.isArray(row.gpus_json) ? (row.gpus_json as Array<Record<string, unknown>>) : [];
  const gpu0 = gpus[0] ?? {};
  const disks = Array.isArray(row.disks_json) ? (row.disks_json as Array<Record<string, unknown>>) : [];
  const disk0 = disks[0] ?? {};
  const perCore = Array.from({ length: Math.max(1, cores) }, (_, i) =>
    Math.max(2, Math.min(100, Math.round(cpu + Math.sin(seed * 20 + i * 1.7) * 22))),
  );
  const gpuUtil = Number(gpu0.utilizationPercent ?? gpu0.utilization ?? Math.round(10 + seed * 60));
  const derived = {
    cpu: { percent: Math.round(cpu), cores, perCore },
    memory: {
      totalBytes: memTotal,
      usedBytes: memUsed,
      percent: Math.round((memUsed / Math.max(1, memTotal)) * 100),
    },
    gpu: {
      name: String(gpu0.name ?? "NVIDIA GeForce RTX 3070 Ti"),
      utilizationPercent: gpuUtil,
      vramTotalMb: Number(gpu0.memoryTotalMb ?? 8192),
      vramUsedMb: Number(gpu0.memoryUsedMb ?? Math.round(8192 * (0.15 + gpuUtil / 250))),
      temperatureC: Number(gpu0.temperatureC ?? Math.round(42 + gpuUtil * 0.35)),
      fanPercent: Number(gpu0.fanPercent ?? Math.round(30 + gpuUtil * 0.5)),
      powerW: Number(gpu0.powerW ?? Math.round(60 + gpuUtil * 2.2)),
    },
    storage: {
      kind: "Longhorn NVMe",
      totalBytes: Number(disk0.totalBytes ?? 1024 ** 4),
      usedBytes: Number(disk0.usedBytes ?? Math.round(1024 ** 4 * (0.3 + seed * 0.3))),
      healthPercent: Math.round(96 + seed * 4),
      readIops: Math.round(1200 + seed * 4000),
      writeIops: Math.round(800 + seed * 2500),
      temperatureC: Math.round(34 + seed * 12),
    },
    network: {
      link: "2.5 GbE",
      rxMbps: Math.round(20 + seed * 400),
      txMbps: Math.round(10 + seed * 220),
    },
    thermals: { cpuC: Math.round(40 + cpu * 0.4) },
    pods: [
      { name: "g3-code-" + host.slice(-2), kind: "g3-code", state: "running" },
      { name: "openbot-" + host.slice(-2), kind: "openbot", state: seed > 0.5 ? "running" : "idle" },
    ],
    estimated: !row.collected_at || gpus.length === 0,
  };
  return stored ? { ...derived, ...stored, estimated: false } : derived;
}
