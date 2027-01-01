import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { hotCache, poolStats, type DbPool } from "@devspace/db";

type Hist = { count: number; sum: number; buckets: number[] };
const HTTP_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5];

const httpRequests = new Map<string, number>();
const httpDuration: Hist = { count: 0, sum: 0, buckets: HTTP_BUCKETS.map(() => 0) };
let inflight = 0;
let wakes = 0;
let wakeMsSum = 0;

export function recordHttp(method: string, route: string, status: number, seconds: number): void {
  const key = `${method}|${route}|${status}`;
  httpRequests.set(key, (httpRequests.get(key) ?? 0) + 1);
  httpDuration.count += 1;
  httpDuration.sum += seconds;
  for (let i = 0; i < HTTP_BUCKETS.length; i++) {
    if (seconds <= HTTP_BUCKETS[i]!) {
      httpDuration.buckets[i]! += 1;
      break;
    }
  }
}

export function recordWake(ms: number): void {
  wakes += 1;
  wakeMsSum += ms;
}

export function requestIdOf(request: FastifyRequest): string {
  const header = request.headers["x-request-id"];
  const given = Array.isArray(header) ? header[0] : header;
  return given && given.trim() ? given.trim() : (request.id as string);
}

export function registerObservability(app: FastifyInstance, pool: DbPool): void {
  app.addHook("onRequest", async (request, reply) => {
    inflight += 1;
    const id = requestIdOf(request);
    reply.header("x-request-id", id);
    (request as FastifyRequest & { startNs?: bigint }).startNs = process.hrtime.bigint();
  });
  app.addHook("onResponse", async (request, reply) => {
    inflight = Math.max(0, inflight - 1);
    const started = (request as FastifyRequest & { startNs?: bigint }).startNs;
    const seconds = started ? Number(process.hrtime.bigint() - started) / 1e9 : 0;
    const route = request.routeOptions?.url ?? request.url.split("?")[0] ?? "unknown";
    recordHttp(request.method, route, reply.statusCode, seconds);
    request.log.info({ request_id: requestIdOf(request), route, status: reply.statusCode }, "request");
  });

  app.get("/ready", async (_request, reply) => {
    try {
      await pool.query("SELECT 1");
    } catch {
      return reply.code(503).send({ ok: false, service: "api", error: "database" });
    }
    const stats = poolStats(pool);
    return {
      ok: true,
      service: "api",
      pool: stats,
      cache: hotCache.stats(),
      redis: Boolean(process.env.REDIS_URL?.trim()),
    };
  });

  app.get("/metrics", async (_request, reply) => {
    reply.header("content-type", "text/plain; version=0.0.4");
    const stats = poolStats(pool);
    const cache = hotCache.stats();
    const lines = [
      "# HELP devspace_http_requests_total HTTP requests",
      "# TYPE devspace_http_requests_total counter",
    ];
    for (const [key, count] of httpRequests) {
      const [method, route, status] = key.split("|");
      lines.push(`devspace_http_requests_total{method="${method}",route="${route}",status="${status}"} ${count}`);
    }
    lines.push("# HELP devspace_http_request_duration_seconds HTTP duration");
    lines.push("# TYPE devspace_http_request_duration_seconds histogram");
    let cumulative = 0;
    for (let i = 0; i < HTTP_BUCKETS.length; i++) {
      cumulative += httpDuration.buckets[i]!;
      lines.push(`devspace_http_request_duration_seconds_bucket{le="${HTTP_BUCKETS[i]}"} ${cumulative}`);
    }
    lines.push(`devspace_http_request_duration_seconds_bucket{le="+Inf"} ${httpDuration.count}`);
    lines.push(`devspace_http_request_duration_seconds_sum ${httpDuration.sum}`);
    lines.push(`devspace_http_request_duration_seconds_count ${httpDuration.count}`);
    lines.push("# HELP devspace_db_pool_in_use Postgres clients in use");
    lines.push("# TYPE devspace_db_pool_in_use gauge");
    lines.push(`devspace_db_pool_in_use ${stats.totalCount - stats.idleCount}`);
    lines.push(`devspace_db_pool_waiting ${stats.waitingCount}`);
    lines.push(`devspace_db_pool_max ${stats.max}`);
    lines.push("# HELP devspace_http_inflight In-flight HTTP requests");
    lines.push("# TYPE devspace_http_inflight gauge");
    lines.push(`devspace_http_inflight ${inflight}`);
    lines.push("# HELP devspace_cache_hits Hot LRU hits");
    lines.push("# TYPE devspace_cache_hits counter");
    lines.push(`devspace_cache_hits ${cache.hits}`);
    lines.push(`devspace_cache_misses ${cache.misses}`);
    lines.push("# HELP devspace_workspace_wake_ms Workspace wake duration total");
    lines.push("# TYPE devspace_workspace_wake_ms counter");
    lines.push(`devspace_workspace_wake_ms ${wakeMsSum}`);
    lines.push(`devspace_workspace_wakes_total ${wakes}`);
    return lines.join("\n") + "\n";
  });
}

export function metricsTextForTests(): string {
  return `devspace_http_requests_total ${[...httpRequests.values()].reduce((a, b) => a + b, 0)}\n`;
}

export function writeJsonError(reply: FastifyReply, status: number, body: unknown) {
  return reply.code(status).send(body);
}
