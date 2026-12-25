import { createHash } from "node:crypto";
import type { Pool } from "pg";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;

export const RATE_LIMITS = {
  signInIp: 5,
  signInEmail: 20,
  signInUser: 20,
  twoFactorChallenge: 5,
  twoFactorUser: 10,
  setupToken: 8,
  twoFactorReplace: 5,
} as const;

export function rateKey(parts: string[]): string {
  return createHash("sha256").update(parts.join("|").toLowerCase()).digest("hex");
}

export async function assertNotLocked(pool: Pool, key: string, kind: string): Promise<boolean> {
  const result = await pool.query(
    `SELECT locked_until FROM auth_rate_limits WHERE key = $1 AND kind = $2`,
    [key, kind],
  );
  const lockedUntil = result.rows[0]?.locked_until as Date | null | undefined;
  return !(lockedUntil && new Date(lockedUntil).getTime() > Date.now());
}

export async function recordFailure(pool: Pool, key: string, kind: string, maxFailures = MAX_FAILURES): Promise<void> {
  const now = new Date();
  const existing = await pool.query(
    `SELECT failures, window_started_at FROM auth_rate_limits WHERE key = $1 AND kind = $2`,
    [key, kind],
  );
  if (!existing.rowCount) {
    await pool.query(
      `INSERT INTO auth_rate_limits (key, kind, failures, window_started_at) VALUES ($1,$2,1,$3)`,
      [key, kind, now],
    );
    return;
  }
  const windowStarted = new Date(existing.rows[0].window_started_at).getTime();
  const failures = now.getTime() - windowStarted > WINDOW_MS ? 1 : Number(existing.rows[0].failures) + 1;
  const lockedUntil = failures >= maxFailures ? new Date(now.getTime() + LOCK_MS) : null;
  await pool.query(
    `UPDATE auth_rate_limits
     SET failures = $3,
         window_started_at = CASE WHEN $4 THEN $5 ELSE window_started_at END,
         locked_until = $6
     WHERE key = $1 AND kind = $2`,
    [key, kind, failures, now.getTime() - windowStarted > WINDOW_MS, now, lockedUntil],
  );
}

export async function clearFailures(pool: Pool, key: string, kind: string): Promise<void> {
  await pool.query(`DELETE FROM auth_rate_limits WHERE key = $1 AND kind = $2`, [key, kind]);
}
