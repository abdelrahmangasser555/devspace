import assert from "node:assert/strict";
import test from "node:test";
import { createLru, redisEnabled } from "./lru.js";

test("lru hits, expires, and invalidates by prefix", () => {
  const cache = createLru({ max: 4 });
  cache.set("me:a", { id: "a" }, 60_000);
  cache.set("perm:a", ["x"], 60_000);
  assert.deepEqual(cache.get("me:a"), { id: "a" });
  cache.invalidatePrefix("me:");
  assert.equal(cache.get("me:a"), null);
  assert.deepEqual(cache.get("perm:a"), ["x"]);
  cache.set("k1", 1, -1);
  assert.equal(cache.get("k1"), null);
  assert.equal(redisEnabled(), Boolean(process.env.REDIS_URL?.trim()));
  const stats = cache.stats();
  assert.ok(stats.hits >= 1);
  assert.ok(stats.misses >= 1);
  assert.ok(stats.invalidations >= 1);
});
