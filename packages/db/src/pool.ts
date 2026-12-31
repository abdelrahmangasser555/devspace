import pg from "pg";

export type DbPool = pg.Pool;

export type PoolStats = {
  totalCount: number;
  idleCount: number;
  waitingCount: number;
  max: number;
};

function envInt(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

export function createPool(connectionString = process.env.DATABASE_URL): DbPool {
  if (!connectionString) {
    throw new Error("DATABASE_URL is required");
  }
  const max = Math.min(envInt("DB_POOL_MAX", 10), 32);
  return new pg.Pool({
    connectionString,
    max,
    connectionTimeoutMillis: envInt("DB_POOL_CONNECT_MS", 2000),
    idleTimeoutMillis: envInt("DB_POOL_IDLE_MS", 30_000),
  });
}

export function poolStats(pool: DbPool): PoolStats {
  return {
    totalCount: pool.totalCount,
    idleCount: pool.idleCount,
    waitingCount: pool.waitingCount,
    max: pool.options.max ?? 10,
  };
}
