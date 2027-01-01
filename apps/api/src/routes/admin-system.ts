import { performance } from "node:perf_hooks";
import { poolStats } from "@devspace/db";
import { requireAdmin } from "../session.js";
import type { AppContext } from "../context.js";

function parseSafeDbMeta(): { host: string; provider: "neon" | "local" | "postgres"; ssl: boolean } {
  const raw = process.env.DATABASE_URL ?? "";
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname || "unknown";
    const sslMode = parsed.searchParams.get("sslmode") ?? "";
    const ssl = Boolean(sslMode && sslMode !== "disable") || host.endsWith(".neon.tech");
    const provider = host.endsWith(".neon.tech")
      ? "neon"
      : host === "127.0.0.1" || host === "localhost"
        ? "local"
        : "postgres";
    return { host, provider, ssl };
  } catch {
    return { host: "unknown", provider: "postgres", ssl: false };
  }
}

export function registerAdminSystemRoutes({ app, pool, auth }: AppContext) {
  app.get("/v1/admin/system/db", async (request, reply) => {
    const admin = await requireAdmin(auth, pool, request, reply);
    if (!admin) return;

    const meta = parseSafeDbMeta();
    const stats = poolStats(pool);
    const started = performance.now();

    try {
      await pool.query("SELECT 1");
      const latencyMs = Math.round((performance.now() - started) * 10) / 10;

      const [infoRes, migCountRes, migRecentRes, userCountRes, subCountRes] = await Promise.all([
        pool.query<{ version: string; database: string; size_bytes: string }>(
          `SELECT version() AS version, current_database() AS database, pg_database_size(current_database())::text AS size_bytes`,
        ),
        pool.query<{ count: string }>(`SELECT count(*)::text AS count FROM schema_migrations`),
        pool.query<{ id: string; applied_at: string }>(
          `SELECT id, applied_at FROM schema_migrations ORDER BY id DESC LIMIT 8`,
        ),
        pool.query<{ count: string }>(`SELECT count(*)::text AS count FROM "user"`),
        pool.query<{ total: string; enabled: string }>(
          `SELECT count(*)::text AS total, count(*) FILTER (WHERE enabled)::text AS enabled FROM pooled_accounts`,
        ).catch(() => ({ rows: [{ total: "0", enabled: "0" }] })),
      ]);

      const info = infoRes.rows[0];
      const latest = migRecentRes.rows[0] ?? null;

      return {
        connected: true,
        latencyMs,
        serverVersion: info?.version ?? "unknown",
        database: info?.database ?? "unknown",
        databaseSizeBytes: Number(info?.size_bytes ?? 0),
        host: meta.host,
        provider: meta.provider,
        ssl: meta.ssl,
        migrations: {
          count: Number(migCountRes.rows[0]?.count ?? 0),
          latestId: latest?.id ?? null,
          latestAppliedAt: latest?.applied_at ?? null,
          recent: migRecentRes.rows.map((row) => ({ id: row.id, appliedAt: row.applied_at })),
        },
        pool: {
          total: stats.totalCount,
          idle: stats.idleCount,
          inUse: Math.max(0, stats.totalCount - stats.idleCount),
          waiting: stats.waitingCount,
          max: stats.max,
        },
        counts: {
          users: Number(userCountRes.rows[0]?.count ?? 0),
          pooledAccounts: Number(subCountRes.rows[0]?.total ?? 0),
          enabledPooledAccounts: Number(subCountRes.rows[0]?.enabled ?? 0),
        },
        checkedAt: new Date().toISOString(),
      };
    } catch (error) {
      const latencyMs = Math.round((performance.now() - started) * 10) / 10;
      return {
        connected: false,
        latencyMs,
        error: error instanceof Error ? error.message : "Database check failed.",
        serverVersion: null,
        database: null,
        databaseSizeBytes: 0,
        host: meta.host,
        provider: meta.provider,
        ssl: meta.ssl,
        migrations: { count: 0, latestId: null, latestAppliedAt: null, recent: [] },
        pool: {
          total: stats.totalCount,
          idle: stats.idleCount,
          inUse: Math.max(0, stats.totalCount - stats.idleCount),
          waiting: stats.waitingCount,
          max: stats.max,
        },
        counts: { users: 0, pooledAccounts: 0, enabledPooledAccounts: 0 },
        checkedAt: new Date().toISOString(),
      };
    }
  });
}
