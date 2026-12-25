import type { Pool, PoolClient } from "pg";
import { newId, type DbPool } from "@devspace/db";

export const APP_IDS = ["t3code", "openbot"] as const;
export const CHANNELS = ["stable", "beta", "canary"] as const;
export type DevboxAppId = (typeof APP_IDS)[number];
export type ReleaseChannel = (typeof CHANNELS)[number];

export type OpenBotInstanceDefault = {
  enabled: boolean;
  instanceId: string;
  displayName: string;
};

export type DevboxDefaults = {
  id: string;
  regionId: string | null;
  apps: DevboxAppId[];
  channel: ReleaseChannel;
  openbotInstance: OpenBotInstanceDefault;
  updatedAt: string;
};

export type UserDevboxAccess = {
  userId: string;
  regionId: string | null;
  devboxEnabled: boolean;
  apps: { appId: DevboxAppId; enabled: boolean; channel: ReleaseChannel; updatedAt: string }[];
  quotas: {
    id: string;
    userId: string;
    provider: string;
    period: string;
    limitUnits: number;
    usedUnits: number;
    updatedAt: string;
  }[];
};

export function isAppId(value: string): value is DevboxAppId {
  return (APP_IDS as readonly string[]).includes(value);
}

export function isChannel(value: string): value is ReleaseChannel {
  return (CHANNELS as readonly string[]).includes(value);
}

export async function withTransaction<T>(pool: DbPool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function asIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value ?? "");
}

export function mapDefaults(row: Record<string, unknown>): DevboxDefaults {
  const apps = Array.isArray(row.apps) ? (row.apps as string[]).filter(isAppId) : [];
  const instance = (row.openbot_instance ?? {}) as Partial<OpenBotInstanceDefault>;
  return {
    id: String(row.id),
    regionId: (row.region_id as string | null) ?? null,
    apps,
    channel: isChannel(String(row.channel)) ? (row.channel as ReleaseChannel) : "stable",
    openbotInstance: {
      enabled: instance.enabled !== false,
      instanceId: instance.instanceId || "default",
      displayName: instance.displayName || "DevSpace OpenBot",
    },
    updatedAt: asIso(row.updated_at),
  };
}

export async function loadDevboxDefaults(db: Pool | PoolClient, regionId: string | null): Promise<DevboxDefaults> {
  if (regionId) {
    const regional = await db.query(`SELECT * FROM devbox_defaults WHERE region_id = $1`, [regionId]);
    if (regional.rowCount) return mapDefaults(regional.rows[0]);
  }
  const global = await db.query(`SELECT * FROM devbox_defaults WHERE region_id IS NULL LIMIT 1`);
  if (!global.rowCount) {
    return {
      id: "defaults_global",
      regionId: null,
      apps: ["t3code", "openbot"],
      channel: "stable",
      openbotInstance: { enabled: true, instanceId: "default", displayName: "DevSpace OpenBot" },
      updatedAt: new Date(0).toISOString(),
    };
  }
  return mapDefaults(global.rows[0]);
}

export async function ensureUserDevboxApps(
  db: Pool | PoolClient,
  userId: string,
  regionId: string | null,
): Promise<void> {
  const existing = await db.query(`SELECT app_id FROM user_devbox_apps WHERE user_id = $1`, [userId]);
  if (existing.rowCount) return;
  const defaults = await loadDevboxDefaults(db, regionId);
  for (const appId of APP_IDS) {
    await db.query(
      `INSERT INTO user_devbox_apps (user_id, app_id, enabled, channel)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (user_id, app_id) DO NOTHING`,
      [userId, appId, defaults.apps.includes(appId), defaults.channel],
    );
  }
}

export async function loadUserDevboxAccess(db: Pool | PoolClient, userId: string): Promise<UserDevboxAccess | null> {
  const user = await db.query(
    `SELECT id, "regionId", "devboxEnabled" FROM "user" WHERE id = $1`,
    [userId],
  );
  if (!user.rowCount) return null;
  const regionId = (user.rows[0].regionId as string | null) ?? null;
  await ensureUserDevboxApps(db, userId, regionId);
  const apps = await db.query(
    `SELECT app_id, enabled, channel, updated_at FROM user_devbox_apps WHERE user_id = $1 ORDER BY app_id`,
    [userId],
  );
  const quotas = await db.query(
    `SELECT id, user_id, provider, period, limit_units, used_units, updated_at
     FROM provider_quotas WHERE user_id = $1 ORDER BY provider, period`,
    [userId],
  );
  return {
    userId,
    regionId,
    devboxEnabled: Boolean(user.rows[0].devboxEnabled),
    apps: apps.rows.map((row) => ({
      appId: row.app_id,
      enabled: Boolean(row.enabled),
      channel: row.channel,
      updatedAt: asIso(row.updated_at),
    })),
    quotas: quotas.rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      provider: row.provider,
      period: row.period,
      limitUnits: Number(row.limit_units),
      usedUnits: Number(row.used_units),
      updatedAt: asIso(row.updated_at),
    })),
  };
}

export async function releaseFeatureReservations(
  db: Pool | PoolClient,
  featureId: string,
): Promise<number> {
  const result = await db.query(
    `UPDATE feature_reservations
     SET status = 'released', released_at = now()
     WHERE feature_id = $1 AND status = 'reserved'`,
    [featureId],
  );
  return result.rowCount ?? 0;
}

export function newReservationId(): string {
  return newId("rsv");
}
