type Entry<T> = { value: T; expiresAt: number };

export type LruStats = {
  size: number;
  hits: number;
  misses: number;
  sets: number;
  invalidations: number;
};

export function createLru(options: { max?: number } = {}) {
  const max = options.max ?? 256;
  const store = new Map<string, Entry<unknown>>();
  const stats: LruStats = { size: 0, hits: 0, misses: 0, sets: 0, invalidations: 0 };

  function evict(now: number): void {
    for (const [key, entry] of store) {
      if (entry.expiresAt <= now) store.delete(key);
    }
    while (store.size >= max) {
      const oldest = store.keys().next().value;
      if (oldest === undefined) break;
      store.delete(oldest);
    }
    stats.size = store.size;
  }

  return {
    get<T>(key: string): T | null {
      const now = Date.now();
      const entry = store.get(key);
      if (!entry) {
        stats.misses += 1;
        return null;
      }
      if (entry.expiresAt <= now) {
        store.delete(key);
        stats.misses += 1;
        stats.size = store.size;
        return null;
      }
      store.delete(key);
      store.set(key, entry);
      stats.hits += 1;
      return entry.value as T;
    },
    set<T>(key: string, value: T, ttlMs: number): void {
      evict(Date.now());
      if (store.has(key)) store.delete(key);
      store.set(key, { value, expiresAt: Date.now() + ttlMs });
      stats.sets += 1;
      stats.size = store.size;
    },
    invalidatePrefix(prefix: string): void {
      for (const key of store.keys()) {
        if (key.startsWith(prefix)) {
          store.delete(key);
          stats.invalidations += 1;
        }
      }
      stats.size = store.size;
    },
    clear(): void {
      store.clear();
      stats.size = 0;
    },
    stats(): LruStats {
      return { ...stats, size: store.size };
    },
  };
}

export type LruCache = ReturnType<typeof createLru>;

/** Process-local hot-read cache. Redis stays optional via REDIS_URL (unset = off). */
export const hotCache = createLru({ max: 512 });

export function redisEnabled(): boolean {
  return Boolean(process.env.REDIS_URL?.trim());
}
