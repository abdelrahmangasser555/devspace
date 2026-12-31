import { hotCache, newId } from "@devspace/db";
import { regionsFor } from "../access.js";
import { recordAction } from "../audit.js";
import { refuseUnmanagedUser } from "../manage.js";
import { requirePermission, requireUser } from "../session.js";
import { loadAdminUser } from "../users.js";
import type { AppContext } from "../context.js";

export function registerUsageRoutes({ app, pool, auth }: AppContext) {
  app.get("/v1/usage-summary", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
    if (!user) return;
    const cacheKey = `usage-summary:${user.id}`;
    const cached = hotCache.get<{ meters: unknown }>(cacheKey);
    if (cached) return cached;
    const meters = await pool.query(
      `SELECT provider, meter_id, kind, label, limit_units, used_units, reserved_units, resets_at
       FROM allowances WHERE user_id = $1 ORDER BY provider, meter_id`,
      [user.id],
    );
    const body = {
      meters: meters.rows.map((row) => {
        const limit = Number(row.limit_units);
        const used = Number(row.used_units);
        const usedPercent = limit <= 0 ? 100 : Math.min(100, Math.round((used / limit) * 1000) / 10);
        return {
          provider: row.provider,
          meterId: row.meter_id,
          kind: row.kind,
          label: row.label,
          usedPercent,
          remainingPercent: Math.max(0, Math.round((100 - usedPercent) * 10) / 10),
          resetsAt: row.resets_at,
        };
      }),
    };
    hotCache.set(cacheKey, body, 5_000);
    return body;
  });

  app.get("/v1/usage", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
    if (!user) return;
    const query = request.query as { provider?: string; from?: string; to?: string };
    const params: unknown[] = [user.id];
    const where = [`user_id = $1`];
    if (query.provider) {
      params.push(query.provider);
      where.push(`provider = $${params.length}`);
    }
    if (query.from) {
      params.push(query.from);
      where.push(`created_at >= $${params.length}`);
    }
    if (query.to) {
      params.push(query.to);
      where.push(`created_at <= $${params.length}`);
    }
    const sqlWhere = `WHERE ${where.join(" AND ")}`;
    const totals = await pool.query(
      `SELECT COALESCE(SUM(units),0) AS units,
              COALESCE(SUM(input_tokens),0) AS input_tokens,
              COALESCE(SUM(output_tokens),0) AS output_tokens,
              COUNT(*)::int AS requests
       FROM usage_records ${sqlWhere}`,
      params,
    );
    const byClient = await pool.query(
      `SELECT client, COALESCE(SUM(units),0) AS units, COUNT(*)::int AS requests
       FROM usage_records ${sqlWhere}
       GROUP BY client ORDER BY units DESC`,
      params,
    );
    const row = totals.rows[0];
    return {
      provider: query.provider ?? null,
      units: Number(row?.units ?? 0),
      inputTokens: Number(row?.input_tokens ?? 0),
      outputTokens: Number(row?.output_tokens ?? 0),
      requests: Number(row?.requests ?? 0),
      byClient: byClient.rows.map((item) => ({
        client: item.client as string,
        units: Number(item.units),
        requests: Number(item.requests),
      })),
    };
  });

  app.put("/v1/admin/users/:id/allowances", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "allowances.manage");
    if (!admin) return;
    const { id } = request.params as { id: string };
    const existing = await loadAdminUser(pool, id);
    if ((await refuseUnmanagedUser(pool, admin, existing, "allowances.manage", reply)) || !existing) return;
    const body = (request.body ?? {}) as {
      provider?: string;
      meterId?: string;
      kind?: string;
      label?: string;
      limitUnits?: number;
      windowDurationMins?: number | null;
      resetsAt?: string | null;
    };
    if (!body.provider || !body.meterId || body.limitUnits === undefined) {
      return reply.code(400).send({ error: "provider, meterId and limitUnits are required." });
    }
    const before = await pool.query(
      `SELECT provider, meter_id, limit_units FROM allowances WHERE user_id = $1 AND provider = $2 AND meter_id = $3`,
      [id, body.provider, body.meterId],
    );
    await pool.query(
      `INSERT INTO allowances (
          id, user_id, company_id, provider, meter_id, kind, label, limit_units, window_duration_mins, resets_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (user_id, provider, meter_id) DO UPDATE SET
          kind = EXCLUDED.kind,
          label = EXCLUDED.label,
          limit_units = EXCLUDED.limit_units,
          window_duration_mins = EXCLUDED.window_duration_mins,
          resets_at = EXCLUDED.resets_at,
          company_id = EXCLUDED.company_id,
          updated_at = now()`,
      [
        newId("alw"),
        id,
        existing.companyId,
        body.provider,
        body.meterId,
        body.kind ?? "monthly",
        body.label ?? body.meterId,
        body.limitUnits,
        body.windowDurationMins ?? null,
        body.resetsAt ?? null,
      ],
    );
    hotCache.invalidatePrefix(`usage-summary:${id}`);
    await recordAction(pool, {
      actorUserId: admin.id,
      action: "allowances.manage",
      targetUserId: id,
      targetRegionId: existing.regionId,
      before: before.rows[0] ?? null,
      after: { provider: body.provider, meterId: body.meterId, limitUnits: body.limitUnits },
    });
    return { ok: true };
  });

  app.get("/v1/admin/usage", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "usage.view");
    if (!admin) return;
    const scope = regionsFor(admin.access, "usage.view");
    const params: unknown[] = [];
    let where = "";
    if (scope !== "all") {
      if (!scope.length) return { records: [] };
      params.push(scope);
      where = `WHERE u."regionId" = ANY($1)`;
    }
    const result = await pool.query(
      `SELECT u.email, r.user_id, r.provider, r.units, r.input_tokens, r.output_tokens, r.status, r.estimated, r.created_at, u."regionId"
       FROM usage_records r JOIN "user" u ON u.id = r.user_id
       ${where}
       ORDER BY r.created_at DESC LIMIT 200`,
      params,
    );
    return { records: result.rows };
  });
}
