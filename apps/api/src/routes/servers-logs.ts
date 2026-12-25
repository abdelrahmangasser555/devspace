import type { FastifyReply, FastifyRequest } from "fastify";
import type { AppContext } from "../context.js";
import { requireServersPermission } from "../servers-session.js";
import { loadServer, serverVisible } from "../servers-store.js";

type LogQuery = {
  q?: string;
  source?: string;
  level?: string;
  from?: string;
  to?: string;
  afterSeq?: string;
  limit?: string;
};

function logFilters(serverId: string, query: LogQuery) {
  const params: unknown[] = [serverId];
  const where = ["server_id = $1"];
  if (query.source) {
    params.push(query.source);
    where.push(`source = $${params.length}`);
  }
  if (query.level) {
    params.push(query.level);
    where.push(`level = $${params.length}`);
  }
  if (query.q) {
    params.push(`%${query.q}%`);
    where.push(`message ILIKE $${params.length}`);
  }
  if (query.from) {
    params.push(query.from);
    where.push(`logged_at >= $${params.length}`);
  }
  if (query.to) {
    params.push(query.to);
    where.push(`logged_at <= $${params.length}`);
  }
  if (query.afterSeq) {
    params.push(Number(query.afterSeq) || 0);
    where.push(`seq > $${params.length}`);
  }
  return { params, where };
}

function publicLog(row: {
  id: string;
  seq: string | number;
  source: string;
  level: string;
  message: string;
  logged_at: Date;
}) {
  return {
    id: row.id,
    seq: Number(row.seq),
    source: row.source,
    level: row.level,
    message: row.message,
    loggedAt: row.logged_at,
  };
}

export function registerServerLogRoutes({ app, pool, auth }: AppContext) {
  app.get("/v1/admin/servers/:id/logs", async (request, reply) => {
    const admin = await requireServersPermission(auth, pool, request, reply, "servers.health");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const server = await loadServer(pool, id);
    if (!serverVisible(admin, "servers.health", server)) {
      return reply.code(404).send({ error: "Server not found." });
    }
    const query = request.query as LogQuery;
    const { params, where } = logFilters(id, query);
    const limit = Math.min(1000, Math.max(1, Number(query.limit ?? 200) || 200));
    params.push(limit);
    const result = await pool.query(
      `SELECT id, seq, source, level, message, logged_at
       FROM server_logs WHERE ${where.join(" AND ")}
       ORDER BY seq DESC LIMIT $${params.length}`,
      params,
    );
    return { lines: result.rows.map(publicLog).reverse() };
  });

  app.get("/v1/admin/servers/:id/logs/live", async (request: FastifyRequest, reply: FastifyReply) => {
    const admin = await requireServersPermission(auth, pool, request, reply, "servers.health");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const server = await loadServer(pool, id);
    if (!serverVisible(admin, "servers.health", server)) {
      return reply.code(404).send({ error: "Server not found." });
    }
    const query = request.query as LogQuery;
    let afterSeq = Number(query.afterSeq ?? 0) || 0;
    reply.hijack();
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    const sendNew = async () => {
      const result = await pool.query(
        `SELECT id, seq, source, level, message, logged_at
         FROM server_logs WHERE server_id = $1 AND seq > $2
         ORDER BY seq ASC LIMIT 200`,
        [id, afterSeq],
      );
      for (const row of result.rows) {
        afterSeq = Number(row.seq);
        reply.raw.write(`data: ${JSON.stringify(publicLog(row))}\n\n`);
      }
    };
    await sendNew();
    const timer = setInterval(() => {
      void sendNew();
    }, 500);
    const stop = () => {
      clearInterval(timer);
      reply.raw.end();
    };
    request.raw.on("close", stop);
    setTimeout(stop, 15_000);
  });
}
