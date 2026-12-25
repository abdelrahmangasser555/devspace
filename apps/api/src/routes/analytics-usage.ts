import { can, canSeeUserRegion, regionsFor } from "../access.js";
import type { AppContext } from "../context.js";
import { requireServersPermission } from "../servers-session.js";

type AnalyticsQuery = {
  userId?: string;
  regionId?: string;
  provider?: string;
  from?: string;
  to?: string;
  groupBy?: string;
};

function usageFilters(adminRegionSql: string | null, query: AnalyticsQuery, params: unknown[]) {
  const where: string[] = [];
  if (adminRegionSql) where.push(adminRegionSql);
  if (query.userId) {
    params.push(query.userId);
    where.push(`r.user_id = $${params.length}`);
  }
  if (query.regionId) {
    params.push(query.regionId);
    where.push(`u."regionId" = $${params.length}`);
  }
  if (query.provider) {
    params.push(query.provider);
    where.push(`r.provider = $${params.length}`);
  }
  if (query.from) {
    params.push(query.from);
    where.push(`r.created_at >= $${params.length}`);
  }
  if (query.to) {
    params.push(query.to);
    where.push(`r.created_at <= $${params.length}`);
  }
  return where.length ? `WHERE ${where.join(" AND ")}` : "";
}

export function registerAnalyticsUsageRoutes({ app, pool, auth }: AppContext) {
  app.get("/v1/admin/analytics/usage", async (request, reply) => {
    const admin = await requireServersPermission(auth, pool, request, reply, "usage.view");
    if (!admin) return;
    const query = request.query as AnalyticsQuery;
    const scope = regionsFor(admin.access, "usage.view");
    if (scope !== "all" && !scope.length) {
      return { totals: emptyTotals(), groups: [], users: [] };
    }
    if (query.regionId && scope !== "all" && !scope.includes(query.regionId)) {
      return { totals: emptyTotals(), groups: [], users: [] };
    }
    const params: unknown[] = [];
    let regionSql: string | null = null;
    if (scope !== "all") {
      params.push(scope);
      regionSql = `u."regionId" = ANY($1)`;
    }
    const where = usageFilters(regionSql, query, params);
    const totals = await pool.query(
      `SELECT COALESCE(SUM(r.units),0) AS units,
              COALESCE(SUM(r.input_tokens),0) AS input_tokens,
              COALESCE(SUM(r.output_tokens),0) AS output_tokens,
              COUNT(*) AS records,
              COUNT(DISTINCT r.user_id) AS users
       FROM usage_records r
       JOIN "user" u ON u.id = r.user_id
       ${where}`,
      params,
    );
    const groupBy = query.groupBy === "region" || query.groupBy === "provider" || query.groupBy === "user" ? query.groupBy : "provider";
    const groupExpr =
      groupBy === "region" ? `COALESCE(u."regionId", '')` : groupBy === "user" ? `r.user_id` : `r.provider`;
    const groups = await pool.query(
      `SELECT ${groupExpr} AS key,
              COALESCE(SUM(r.units),0) AS units,
              COALESCE(SUM(r.input_tokens),0) AS input_tokens,
              COALESCE(SUM(r.output_tokens),0) AS output_tokens,
              COUNT(*) AS records,
              COUNT(DISTINCT r.user_id) AS users
       FROM usage_records r
       JOIN "user" u ON u.id = r.user_id
       ${where}
       GROUP BY 1
       ORDER BY units DESC`,
      params,
    );
    const users = await pool.query(
      `SELECT r.user_id, u.email, u."regionId" AS region_id,
              COALESCE(SUM(r.units),0) AS units,
              COALESCE(SUM(r.input_tokens),0) AS input_tokens,
              COALESCE(SUM(r.output_tokens),0) AS output_tokens,
              COUNT(*) AS records
       FROM usage_records r
       JOIN "user" u ON u.id = r.user_id
       ${where}
       GROUP BY r.user_id, u.email, u."regionId"
       ORDER BY units DESC
       LIMIT 200`,
      params,
    );
    const row = totals.rows[0];
    const userCount = Number(row.users);
    const units = Number(row.units);
    return {
      totals: {
        units,
        costUnits: units,
        inputTokens: Number(row.input_tokens),
        outputTokens: Number(row.output_tokens),
        records: Number(row.records),
        users: userCount,
        averageUnitsPerUser: userCount ? Math.round((units / userCount) * 100) / 100 : 0,
        averageUnitsPerRecord: Number(row.records) ? Math.round((units / Number(row.records)) * 100) / 100 : 0,
      },
      groupBy,
      groups: groups.rows.map((item) => ({
        key: item.key,
        units: Number(item.units),
        costUnits: Number(item.units),
        inputTokens: Number(item.input_tokens),
        outputTokens: Number(item.output_tokens),
        records: Number(item.records),
        users: Number(item.users),
        averageUnitsPerUser: Number(item.users) ? Math.round((Number(item.units) / Number(item.users)) * 100) / 100 : 0,
      })),
      users: users.rows.map((item) => ({
        userId: item.user_id,
        email: item.email,
        regionId: item.region_id,
        units: Number(item.units),
        costUnits: Number(item.units),
        inputTokens: Number(item.input_tokens),
        outputTokens: Number(item.output_tokens),
        records: Number(item.records),
        averageUnits: Number(item.records) ? Math.round((Number(item.units) / Number(item.records)) * 100) / 100 : 0,
      })),
    };
  });

  app.get("/v1/admin/analytics/users/:id", async (request, reply) => {
    const admin = await requireServersPermission(auth, pool, request, reply, "usage.view");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const user = await pool.query(`SELECT id, email, "regionId" FROM "user" WHERE id = $1`, [id]);
    if (!user.rowCount || !canSeeUserRegion(admin.access, "usage.view", user.rows[0].regionId)) {
      return reply.code(404).send({ error: "User not found." });
    }
    const query = request.query as AnalyticsQuery;
    if (query.regionId && !can(admin.access, "usage.view", query.regionId)) {
      return reply.code(404).send({ error: "User not found." });
    }
    const params: unknown[] = [id];
    const where = ["r.user_id = $1"];
    if (query.provider) {
      params.push(query.provider);
      where.push(`r.provider = $${params.length}`);
    }
    if (query.from) {
      params.push(query.from);
      where.push(`r.created_at >= $${params.length}`);
    }
    if (query.to) {
      params.push(query.to);
      where.push(`r.created_at <= $${params.length}`);
    }
    const totals = await pool.query(
      `SELECT COALESCE(SUM(units),0) AS units,
              COALESCE(SUM(input_tokens),0) AS input_tokens,
              COALESCE(SUM(output_tokens),0) AS output_tokens,
              COUNT(*) AS records
       FROM usage_records r WHERE ${where.join(" AND ")}`,
      params,
    );
    const byProvider = await pool.query(
      `SELECT provider, COALESCE(SUM(units),0) AS units, COUNT(*) AS records
       FROM usage_records r WHERE ${where.join(" AND ")}
       GROUP BY provider ORDER BY units DESC`,
      params,
    );
    const row = totals.rows[0];
    const units = Number(row.units);
    const records = Number(row.records);
    return {
      user: { id: user.rows[0].id, email: user.rows[0].email, regionId: user.rows[0].regionId },
      totals: {
        units,
        costUnits: units,
        inputTokens: Number(row.input_tokens),
        outputTokens: Number(row.output_tokens),
        records,
        averageUnits: records ? Math.round((units / records) * 100) / 100 : 0,
      },
      providers: byProvider.rows.map((item) => ({
        provider: item.provider,
        units: Number(item.units),
        costUnits: Number(item.units),
        records: Number(item.records),
      })),
    };
  });
}

function emptyTotals() {
  return {
    units: 0,
    costUnits: 0,
    inputTokens: 0,
    outputTokens: 0,
    records: 0,
    users: 0,
    averageUnitsPerUser: 0,
    averageUnitsPerRecord: 0,
  };
}
