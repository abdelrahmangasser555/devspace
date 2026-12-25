import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;
const PENDING_MS = 2 * 60 * 1000;
const PER_KEY_RUNNING = 2;
const GLOBAL_RUNNING = 8;
const PER_KEY_QUEUED = 24;
const GLOBAL_QUEUED = 40;

export const RATE_LIMITS = {
  signInIp: 5,
  signInEmail: 20,
  signInUser: 20,
  twoFactorChallenge: 5,
  twoFactorUser: 10,
  setupToken: 8,
  twoFactorReplace: 5,
} as const;

export type RateLimitSpec = { key: string; kind: string; max?: number };

export type RateLimitHold = {
  locked: boolean;
  fail: () => Promise<void>;
  succeed: () => Promise<void>;
  release: () => Promise<void>;
};

export class RateLimitBusyError extends Error {
  constructor() {
    super("Too many sign-in attempts are already in progress.");
    this.name = "RateLimitBusyError";
  }
}

type Queryable = Pool | PoolClient;

let globalRunning = 0;
let globalQueued = 0;
const keyRunning = new Map<string, number>();
const keyQueued = new Map<string, number>();
let wakeWaiters: (() => void) | null = null;
let waiterGate = new Promise<void>((resolve) => {
  wakeWaiters = resolve;
});

export function rateKey(parts: string[]): string {
  return createHash("sha256").update(parts.join("|").toLowerCase()).digest("hex");
}

function lockIds(spec: RateLimitSpec): [number, number] {
  const digest = createHash("sha256").update(`${spec.kind}\0${spec.key}`).digest();
  return [digest.readInt32BE(0), digest.readInt32BE(4)];
}

function sortSpecs(specs: RateLimitSpec[]): RateLimitSpec[] {
  return [...specs].sort((left, right) => {
    const [leftA, leftB] = lockIds(left);
    const [rightA, rightB] = lockIds(right);
    return leftA - rightA || leftB - rightB || left.kind.localeCompare(right.kind) || left.key.localeCompare(right.key);
  });
}

function gateKeys(specs: RateLimitSpec[]): string[] {
  return specs.map((spec) => `${spec.kind}:${spec.key}`);
}

function bump(map: Map<string, number>, key: string, delta: number) {
  const next = (map.get(key) ?? 0) + delta;
  if (next <= 0) map.delete(key);
  else map.set(key, next);
}

function notifyWaiters() {
  const wake = wakeWaiters;
  wakeWaiters = null;
  waiterGate = new Promise((resolve) => {
    wakeWaiters = resolve;
  });
  wake?.();
}

function canRun(keys: string[]): boolean {
  if (globalRunning >= GLOBAL_RUNNING) return false;
  return keys.every((key) => (keyRunning.get(key) ?? 0) < PER_KEY_RUNNING);
}

async function acquire(specs: RateLimitSpec[]): Promise<() => void> {
  const keys = gateKeys(specs);
  if (globalQueued >= GLOBAL_QUEUED) throw new RateLimitBusyError();
  for (const key of keys) {
    if ((keyQueued.get(key) ?? 0) >= PER_KEY_QUEUED) throw new RateLimitBusyError();
  }
  globalQueued += 1;
  for (const key of keys) bump(keyQueued, key, 1);
  while (!canRun(keys)) {
    await waiterGate;
  }
  globalRunning += 1;
  for (const key of keys) bump(keyRunning, key, 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    globalRunning -= 1;
    globalQueued -= 1;
    for (const key of keys) {
      bump(keyRunning, key, -1);
      bump(keyQueued, key, -1);
    }
    notifyWaiters();
  };
}

export function isRateLimitBusy(error: unknown): boolean {
  return error instanceof RateLimitBusyError;
}

export async function holdRateLimitOrReply(
  pool: Pool,
  specs: RateLimitSpec[],
  reply: { code: (status: number) => { send: (body: unknown) => unknown } },
): Promise<RateLimitHold | null> {
  try {
    return await holdRateLimit(pool, specs);
  } catch (error) {
    if (isRateLimitBusy(error)) {
      reply.code(503).send({ error: "Too many sign-in attempts are already in progress. Try again shortly." });
      return null;
    }
    throw error;
  }
}

async function withClient<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

async function lockSpecs(client: PoolClient, specs: RateLimitSpec[]): Promise<void> {
  for (const spec of specs) {
    const ids = lockIds(spec);
    await client.query("SELECT pg_advisory_xact_lock($1, $2)", ids);
  }
}

async function reserveAttempt(client: PoolClient, spec: RateLimitSpec): Promise<boolean> {
  const max = spec.max ?? MAX_FAILURES;
  const now = new Date();
  await client.query(
    `INSERT INTO auth_rate_limits (key, kind, failures, pending, window_started_at)
     VALUES ($1, $2, 0, 0, $3)
     ON CONFLICT (key, kind) DO NOTHING`,
    [spec.key, spec.kind, now],
  );
  const current = await client.query(
    `SELECT failures, pending, window_started_at, locked_until, pending_expires_at
     FROM auth_rate_limits WHERE key = $1 AND kind = $2 FOR UPDATE`,
    [spec.key, spec.kind],
  );
  const row = current.rows[0] as {
    failures: number;
    pending: number;
    window_started_at: Date;
    locked_until: Date | null;
    pending_expires_at: Date | null;
  };
  let failures = row.failures;
  let pending = row.pending;
  if (!row.pending_expires_at || new Date(row.pending_expires_at).getTime() <= now.getTime()) pending = 0;
  if (row.locked_until && new Date(row.locked_until).getTime() > now.getTime()) {
    await client.query(`UPDATE auth_rate_limits SET pending = $3 WHERE key = $1 AND kind = $2`, [spec.key, spec.kind, pending]);
    return false;
  }
  if (new Date(row.window_started_at).getTime() <= now.getTime() - WINDOW_MS) failures = 0;
  if (failures + pending >= max) {
    await client.query(
      `UPDATE auth_rate_limits SET failures = $3, pending = $4 WHERE key = $1 AND kind = $2`,
      [spec.key, spec.kind, failures, pending],
    );
    return false;
  }
  await client.query(
    `UPDATE auth_rate_limits
     SET failures = $3, pending = $4, pending_expires_at = $5,
         window_started_at = CASE WHEN $6 THEN $7 ELSE window_started_at END
     WHERE key = $1 AND kind = $2`,
    [spec.key, spec.kind, failures, pending + 1, new Date(now.getTime() + PENDING_MS), failures === 0, now],
  );
  return true;
}

async function finishAttempt(pool: Pool, specs: RateLimitSpec[], outcome: "fail" | "succeed" | "drop"): Promise<void> {
  await withClient(pool, async (client) => {
    await client.query("BEGIN");
    try {
      await lockSpecs(client, specs);
      const now = new Date();
      for (const spec of specs) {
        await client.query(
          `UPDATE auth_rate_limits
           SET pending = GREATEST(pending - 1, 0)
           WHERE key = $1 AND kind = $2`,
          [spec.key, spec.kind],
        );
        if (outcome === "fail") {
          await recordFailure(client, spec.key, spec.kind, spec.max ?? MAX_FAILURES);
        } else if (outcome === "succeed") {
          await client.query(
            `UPDATE auth_rate_limits
             SET failures = 0, locked_until = NULL, window_started_at = $3
             WHERE key = $1 AND kind = $2`,
            [spec.key, spec.kind, now],
          );
        }
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  });
}

export async function holdRateLimit(pool: Pool, specs: RateLimitSpec[]): Promise<RateLimitHold> {
  const releaseGate = await acquire(specs);
  const ordered = sortSpecs(specs);
  let reserved = false;
  try {
    const locked = await withClient(pool, async (client) => {
      await client.query("BEGIN");
      try {
        await lockSpecs(client, ordered);
        for (const spec of ordered) {
          if (!(await reserveAttempt(client, spec))) {
            await client.query("ROLLBACK");
            return true;
          }
        }
        await client.query("COMMIT");
        return false;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    });
    reserved = !locked;
    let settled = false;
    let released = false;
    return {
      locked,
      fail: async () => {
        if (!reserved || settled) return;
        settled = true;
        await finishAttempt(pool, ordered, "fail");
      },
      succeed: async () => {
        if (!reserved || settled) return;
        settled = true;
        await finishAttempt(pool, ordered, "succeed");
      },
      release: async () => {
        if (released) return;
        released = true;
        try {
          if (reserved && !settled) await finishAttempt(pool, ordered, "drop");
        } finally {
          releaseGate();
        }
      },
    };
  } catch (error) {
    releaseGate();
    throw error;
  }
}

export async function assertNotLocked(db: Queryable, key: string, kind: string): Promise<boolean> {
  const result = await db.query(`SELECT locked_until FROM auth_rate_limits WHERE key = $1 AND kind = $2`, [key, kind]);
  const lockedUntil = result.rows[0]?.locked_until as Date | null | undefined;
  return !(lockedUntil && new Date(lockedUntil).getTime() > Date.now());
}

export async function recordFailure(db: Queryable, key: string, kind: string, maxFailures = MAX_FAILURES): Promise<void> {
  const now = new Date();
  await db.query(
    `INSERT INTO auth_rate_limits (key, kind, failures, window_started_at, locked_until)
     VALUES ($1, $2, 1, $3, CASE WHEN 1 >= $4 THEN $3::timestamptz + ($5 * interval '1 millisecond') ELSE NULL END)
     ON CONFLICT (key, kind) DO UPDATE SET
       failures = CASE
         WHEN auth_rate_limits.locked_until IS NOT NULL AND auth_rate_limits.locked_until > $3 THEN auth_rate_limits.failures
         WHEN auth_rate_limits.window_started_at <= $3::timestamptz - ($6 * interval '1 millisecond') THEN 1
         ELSE auth_rate_limits.failures + 1
       END,
       window_started_at = CASE
         WHEN auth_rate_limits.locked_until IS NOT NULL AND auth_rate_limits.locked_until > $3 THEN auth_rate_limits.window_started_at
         WHEN auth_rate_limits.window_started_at <= $3::timestamptz - ($6 * interval '1 millisecond') THEN $3
         ELSE auth_rate_limits.window_started_at
       END,
       locked_until = CASE
         WHEN auth_rate_limits.locked_until IS NOT NULL AND auth_rate_limits.locked_until > $3 THEN auth_rate_limits.locked_until
         WHEN (
           CASE
             WHEN auth_rate_limits.window_started_at <= $3::timestamptz - ($6 * interval '1 millisecond') THEN 1
             ELSE auth_rate_limits.failures + 1
           END
         ) >= $4 THEN $3::timestamptz + ($5 * interval '1 millisecond')
         ELSE NULL
       END`,
    [key, kind, now, maxFailures, LOCK_MS, WINDOW_MS],
  );
}

export async function clearFailures(db: Queryable, key: string, kind: string): Promise<void> {
  await db.query(`DELETE FROM auth_rate_limits WHERE key = $1 AND kind = $2`, [key, kind]);
}
