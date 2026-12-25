import { createHash } from "node:crypto";
import pg from "pg";
import type { Pool, PoolClient, Client } from "pg";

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

export type RateLimitSpec = { key: string; kind: string; max?: number };

export type RateLimitHold = {
  locked: boolean;
  fail: () => Promise<void>;
  succeed: () => Promise<void>;
  release: () => Promise<void>;
};

type Queryable = Pool | PoolClient | Client;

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

function connectionStringOf(pool: Pool): string {
  const connectionString = pool.options.connectionString;
  if (!connectionString) {
    throw new Error("Rate-limit locks need a database connection string.");
  }
  return connectionString;
}

export async function holdRateLimit(pool: Pool, specs: RateLimitSpec[]): Promise<RateLimitHold> {
  // Session advisory locks must stay on one connection. Use a dedicated client so
  // the request pool cannot deadlock while the lock holder runs other queries.
  const client = new pg.Client({ connectionString: connectionStringOf(pool) });
  await client.connect();
  const ordered = sortSpecs(specs);
  const held: Array<[number, number]> = [];
  try {
    for (const spec of ordered) {
      const ids = lockIds(spec);
      await client.query("SELECT pg_advisory_lock($1, $2)", ids);
      held.push(ids);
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
      for (const ids of [...held].reverse()) {
        await client.query("SELECT pg_advisory_unlock($1, $2)", ids);
      }
      await client.end();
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
    for (const ids of [...held].reverse()) {
      try {
        await client.query("SELECT pg_advisory_unlock($1, $2)", ids);
      } catch {
        // The connection is released below even if unlock fails.
      }
    }
    await client.end();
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
