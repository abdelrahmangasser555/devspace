import type { Pool } from "pg";
import { newId } from "@devspace/db";
import type { LauncherAppId, LauncherState } from "@devspace/contracts";
import { redactSecrets } from "../audit.js";

export type SessionRow = {
  id: string;
  user_id: string;
  app_id: LauncherAppId;
  state: LauncherState;
  port: number | null;
  origin: string | null;
  pid: number | null;
  executor: string;
  version: string | null;
  restart_count: number;
  last_error: string | null;
  rss_bytes: number | null;
  last_activity_at: Date;
  ready_at: Date | null;
  stopped_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

export async function insertSession(
  pool: Pool,
  row: {
    id: string;
    userId: string;
    appId: LauncherAppId;
    state: LauncherState;
    port: number | null;
    origin: string | null;
    pid: number | null;
    executor: string;
    version: string | null;
  },
): Promise<SessionRow> {
  await pool.query(
    `UPDATE launcher_sessions SET state = 'stopped', stopped_at = now(), updated_at = now()
     WHERE user_id = $1 AND app_id = $2 AND state IN ('starting', 'ready', 'unhealthy', 'stopping')`,
    [row.userId, row.appId],
  );
  const result = await pool.query<SessionRow>(
    `INSERT INTO launcher_sessions (
       id, user_id, app_id, state, port, origin, pid, executor, version
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     RETURNING *`,
    [row.id, row.userId, row.appId, row.state, row.port, row.origin, row.pid, row.executor, row.version],
  );
  return result.rows[0]!;
}

export async function writeSession(
  pool: Pool,
  id: string,
  patch: {
    state: LauncherState;
    port?: number | null;
    origin?: string | null;
    pid?: number | null;
    restartCount?: number;
    lastError?: string | null;
    rssBytes?: number | null;
    readyAt?: Date | null;
    stoppedAt?: Date | null;
    touch?: boolean;
  },
): Promise<void> {
  await pool.query(
    `UPDATE launcher_sessions SET
       state = $2,
       port = COALESCE($3, port),
       origin = COALESCE($4, origin),
       pid = $5,
       restart_count = COALESCE($6, restart_count),
       last_error = $7,
       rss_bytes = COALESCE($8, rss_bytes),
       ready_at = COALESCE($9, ready_at),
       stopped_at = COALESCE($10, stopped_at),
       last_activity_at = CASE WHEN $11 THEN now() ELSE last_activity_at END,
       updated_at = now()
     WHERE id = $1`,
    [
      id,
      patch.state,
      patch.port ?? null,
      patch.origin ?? null,
      patch.pid ?? null,
      patch.restartCount ?? null,
      patch.lastError ?? null,
      patch.rssBytes ?? null,
      patch.readyAt ?? null,
      patch.stoppedAt ?? null,
      Boolean(patch.touch),
    ],
  );
}

export async function latestSessions(pool: Pool, userId: string): Promise<SessionRow[]> {
  const result = await pool.query<SessionRow>(
    `SELECT DISTINCT ON (app_id) *
     FROM launcher_sessions
     WHERE user_id = $1
     ORDER BY app_id, created_at DESC`,
    [userId],
  );
  return result.rows;
}

export async function latestLiveSession(
  pool: Pool,
  userId: string,
  appId: LauncherAppId,
): Promise<SessionRow | null> {
  const result = await pool.query<SessionRow>(
    `SELECT * FROM launcher_sessions
     WHERE user_id = $1 AND app_id = $2 AND state IN ('starting', 'ready', 'unhealthy')
     ORDER BY created_at DESC
     LIMIT 1`,
    [userId, appId],
  );
  return result.rows[0] ?? null;
}

export async function getSession(pool: Pool, id: string): Promise<SessionRow | null> {
  const result = await pool.query<SessionRow>(`SELECT * FROM launcher_sessions WHERE id = $1`, [id]);
  return result.rows[0] ?? null;
}

export async function insertHandoff(
  pool: Pool,
  row: {
    sessionId: string;
    userId: string;
    appId: LauncherAppId;
    tokenHash: string;
    origin: string;
    expiresAt: Date;
  },
): Promise<string> {
  const id = newId("lht");
  await pool.query(
    `INSERT INTO launcher_handoff_tokens (
       id, session_id, user_id, app_id, token_hash, origin, expires_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [id, row.sessionId, row.userId, row.appId, row.tokenHash, row.origin, row.expiresAt],
  );
  return id;
}

export async function consumeHandoff(pool: Pool, tokenHash: string) {
  const found = await pool.query<{
    id: string;
    session_id: string;
    user_id: string;
    app_id: LauncherAppId;
    origin: string;
    expires_at: Date;
    consumed_at: Date | null;
  }>(`SELECT * FROM launcher_handoff_tokens WHERE token_hash = $1`, [tokenHash]);
  const row = found.rows[0];
  if (!row) return { status: "missing" as const };
  if (row.consumed_at) return { status: "consumed" as const, row };
  if (row.expires_at.getTime() <= Date.now()) return { status: "expired" as const, row };
  const updated = await pool.query(
    `UPDATE launcher_handoff_tokens SET consumed_at = now()
     WHERE id = $1 AND consumed_at IS NULL AND expires_at > now()
     RETURNING id`,
    [row.id],
  );
  if (!updated.rowCount) return { status: "consumed" as const, row };
  return { status: "ok" as const, row };
}

export async function insertAudit(
  pool: Pool,
  entry: { actorUserId?: string | null; userId: string; appId: string; action: string; detail?: unknown },
): Promise<void> {
  await pool.query(
    `INSERT INTO launcher_audit (id, actor_user_id, user_id, app_id, action, detail)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [
      newId("lau"),
      entry.actorUserId ?? null,
      entry.userId,
      entry.appId,
      entry.action,
      JSON.stringify(redactSecrets(entry.detail ?? {})),
    ],
  );
}
