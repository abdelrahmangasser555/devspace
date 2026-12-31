import type { Pool } from "pg";
import { WORKSPACE_LIMITS, type SleepState } from "@devspace/workspace";

export async function upsertWorkspace(
  pool: Pool,
  input: {
    userId: string;
    pvcName?: string;
    storageClass?: string;
    quotaBytes?: number;
    sleepState?: SleepState;
    lastWakeMs?: number | null;
  },
): Promise<void> {
  await pool.query(
    `INSERT INTO user_workspaces (user_id, pvc_name, storage_class, quota_bytes, sleep_state, last_wake_ms, last_wake_at, last_sleep_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6, CASE WHEN $5 = 'awake' THEN now() ELSE NULL END, CASE WHEN $5 = 'sleeping' THEN now() ELSE NULL END, now())
     ON CONFLICT (user_id) DO UPDATE SET
       pvc_name = EXCLUDED.pvc_name,
       storage_class = EXCLUDED.storage_class,
       quota_bytes = EXCLUDED.quota_bytes,
       sleep_state = EXCLUDED.sleep_state,
       last_wake_ms = COALESCE(EXCLUDED.last_wake_ms, user_workspaces.last_wake_ms),
       last_wake_at = CASE WHEN EXCLUDED.sleep_state = 'awake' THEN now() ELSE user_workspaces.last_wake_at END,
       last_sleep_at = CASE WHEN EXCLUDED.sleep_state = 'sleeping' THEN now() ELSE user_workspaces.last_sleep_at END,
       updated_at = now()`,
    [
      input.userId,
      input.pvcName ?? `user-${input.userId}-workspaces`,
      input.storageClass ?? "longhorn-rwx",
      input.quotaBytes ?? WORKSPACE_LIMITS.defaultQuotaBytes,
      input.sleepState ?? "awake",
      input.lastWakeMs ?? null,
    ],
  );
}

export async function getWorkspace(pool: Pool, userId: string) {
  const result = await pool.query(`SELECT * FROM user_workspaces WHERE user_id = $1`, [userId]);
  return result.rows[0] ?? null;
}
