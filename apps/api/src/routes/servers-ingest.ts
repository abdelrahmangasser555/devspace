import { newId } from "@devspace/db";
import type { Pool } from "pg";
import type { AppContext } from "../context.js";
import { authenticateNode } from "../servers-store.js";
import { nodeBearer } from "../servers-session.js";

async function lastLogSeq(pool: Pool, serverId: string): Promise<number> {
  const result = await pool.query(`SELECT COALESCE(MAX(seq), 0) AS seq FROM server_logs WHERE server_id = $1`, [serverId]);
  return Number(result.rows[0]?.seq ?? 0);
}

type MetricsBody = {
  heartbeat?: {
    ok?: boolean;
    message?: string;
    cpu_percent?: number;
    cpuPercent?: number;
    memory_used_bytes?: number;
    memoryUsedBytes?: number;
    memory_total_bytes?: number;
    memoryTotalBytes?: number;
    disk_used_bytes?: number;
    diskUsedBytes?: number;
    disk_total_bytes?: number;
    diskTotalBytes?: number;
    gpu_count?: number;
    gpuCount?: number;
  };
  metrics?: {
    cpu?: { usage_percent?: number; usagePercent?: number; cores?: number };
    memory?: {
      total_bytes?: number;
      totalBytes?: number;
      used_bytes?: number;
      usedBytes?: number;
      available_bytes?: number;
      availableBytes?: number;
    };
    disks?: unknown;
    gpus?: unknown;
    network?: unknown;
  };
};

function num(...values: Array<number | undefined>): number {
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return 0;
}

export function registerServerIngestRoutes({ app, pool }: AppContext) {
  app.post("/v1/nodes/:id/heartbeat", async (request, reply) => {
    const { id } = request.params as { id: string };
    const server = await authenticateNode(pool, id, nodeBearer(request));
    if (!server) return reply.code(401).send({ error: "A valid node token is required." });
    const body = (request.body ?? {}) as MetricsBody;
    const heartbeat = body.heartbeat ?? {};
    const metrics = body.metrics ?? {};
    const ok = heartbeat.ok !== false;
    const message = heartbeat.message ?? (ok ? "ok" : "unhealthy");
    const cpuPercent = num(metrics.cpu?.usage_percent, metrics.cpu?.usagePercent, heartbeat.cpu_percent, heartbeat.cpuPercent);
    const memoryUsed = num(
      metrics.memory?.used_bytes,
      metrics.memory?.usedBytes,
      heartbeat.memory_used_bytes,
      heartbeat.memoryUsedBytes,
    );
    const memoryTotal = num(
      metrics.memory?.total_bytes,
      metrics.memory?.totalBytes,
      heartbeat.memory_total_bytes,
      heartbeat.memoryTotalBytes,
    );
    const memoryAvailable = num(metrics.memory?.available_bytes, metrics.memory?.availableBytes, memoryTotal - memoryUsed);
    await pool.query(
      `INSERT INTO server_heartbeats (
          id, server_id, ok, message, cpu_percent, memory_used_bytes, memory_total_bytes,
          disk_used_bytes, disk_total_bytes, gpu_count
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        newId("hbt"),
        id,
        ok,
        message,
        cpuPercent,
        memoryUsed,
        memoryTotal,
        num(heartbeat.disk_used_bytes, heartbeat.diskUsedBytes),
        num(heartbeat.disk_total_bytes, heartbeat.diskTotalBytes),
        num(heartbeat.gpu_count, heartbeat.gpuCount, Array.isArray(metrics.gpus) ? metrics.gpus.length : 0),
      ],
    );
    await pool.query(
      `INSERT INTO server_metrics (
          id, server_id, cpu_percent, cpu_cores, memory_total_bytes, memory_used_bytes, memory_available_bytes,
          disks_json, gpus_json, network_json
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        newId("met"),
        id,
        cpuPercent,
        num(metrics.cpu?.cores, 1),
        memoryTotal,
        memoryUsed,
        memoryAvailable,
        JSON.stringify(metrics.disks ?? []),
        JSON.stringify(metrics.gpus ?? []),
        JSON.stringify(metrics.network ?? []),
      ],
    );
    await pool.query(
      `UPDATE servers
       SET last_heartbeat_at = now(), last_heartbeat_ok = $2, last_heartbeat_message = $3,
           status = CASE WHEN $2 THEN 'online' ELSE 'offline' END
       WHERE id = $1`,
      [id, ok, message],
    );
    return { ok: true, lastLogSeq: await lastLogSeq(pool, id) };
  });

  app.post("/v1/nodes/:id/logs", async (request, reply) => {
    const { id } = request.params as { id: string };
    const server = await authenticateNode(pool, id, nodeBearer(request));
    if (!server) return reply.code(401).send({ error: "A valid node token is required." });
    const body = (request.body ?? {}) as {
      lines?: Array<{
        seq?: number;
        source?: string;
        level?: string;
        message?: string;
        logged_at_unix_ms?: number;
        loggedAtUnixMs?: number;
      }>;
    };
    const lines = Array.isArray(body.lines) ? body.lines.slice(0, 500) : [];
    let accepted = 0;
    for (const line of lines) {
      if (!line.message) continue;
      const source = line.source ?? "agent";
      const level = line.level ?? "info";
      const loggedAtMs = line.logged_at_unix_ms ?? line.loggedAtUnixMs ?? Date.now();
      let seq = line.seq ?? Date.now();
      const inserted = await pool.query(
        `INSERT INTO server_logs (id, server_id, seq, source, level, message, logged_at)
         VALUES ($1,$2,$3,$4,$5,$6, COALESCE(to_timestamp($7 / 1000.0), now()))
         ON CONFLICT (server_id, seq) DO NOTHING
         RETURNING seq`,
        [newId("log"), id, seq, source, level, line.message, loggedAtMs],
      );
      if (!inserted.rowCount) {
        const existing = await pool.query(
          `SELECT source, message, logged_at FROM server_logs WHERE server_id = $1 AND seq = $2`,
          [id, seq],
        );
        const row = existing.rows[0] as { source: string; message: string; logged_at: Date } | undefined;
        const sameRetry =
          row &&
          row.source === source &&
          row.message === line.message &&
          Math.abs(new Date(row.logged_at).getTime() - loggedAtMs) < 1000;
        if (!sameRetry) {
          const duplicate = await pool.query(
            `SELECT seq FROM server_logs
             WHERE server_id = $1 AND source = $2 AND message = $3
               AND abs(extract(epoch from logged_at) * 1000 - $4) < 1000
             LIMIT 1`,
            [id, source, line.message, loggedAtMs],
          );
          if (!duplicate.rowCount) {
            seq = (await lastLogSeq(pool, id)) + 1;
            await pool.query(
              `INSERT INTO server_logs (id, server_id, seq, source, level, message, logged_at)
               VALUES ($1,$2,$3,$4,$5,$6, COALESCE(to_timestamp($7 / 1000.0), now()))
               ON CONFLICT (server_id, seq) DO NOTHING`,
              [newId("log"), id, seq, source, level, line.message, loggedAtMs],
            );
          }
        }
      }
      accepted += 1;
    }
    return { ok: true, accepted, lastLogSeq: await lastLogSeq(pool, id) };
  });
}
