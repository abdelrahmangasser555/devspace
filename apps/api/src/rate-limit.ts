import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;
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

export async function holdRateLimit(pool: Pool, specs: RateLimitSpec[]): Promise<RateLimitHold> {
  const releaseGate = await acquire(specs);
  const ordered = sortSpecs(specs);
  let client: PoolClient;
  try {
    client = await pool.connect();
  } catch (error) {
    releaseGate();
    throw error;
  }
  try {
    await client.query("BEGIN");
    for (const spec of ordered) {
      const ids = lockIds(spec);
      await client.query("SELECT pg_advisory_xact_lock($1, $2)", ids);
    }
    let locked = false;
    for (const spec of ordered) {
      if (!(await assertNotLocked(client, spec.key, spec.kind))) {
        locked = true;
        break;
      }
    }
    let released = false;
    const release = async () => {
      if (released) return;
      released = true;
      try {
        await client.query("COMMIT");
      } catch {
        try {
          await client.query("ROLLBACK");
        } catch {
          // The connection is released below even if rollback fails.
        }
      } finally {
        client.release();
        releaseGate();
      }
    };
    return {
      locked,
      fail: async () => {
        for (const spec of ordered) {
          await recordFailure(client, spec.key, spec.kind, spec.max ?? MAX_FAILURES);
        }
      },
      succeed: async () => {
        for (const spec of ordered) {
          await clearFailures(client, spec.key, spec.kind);
        }
      },
      release,
    };
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // The connection is released below even if rollback fails.
    }
    client.release();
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
