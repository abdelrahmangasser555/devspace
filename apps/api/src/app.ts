import Fastify from "fastify";
import cors from "@fastify/cors";
import { createPool, mintDevspaceToken, newId, type DbPool } from "@devspace/db";
import { createAuth, type Auth } from "./auth.js";
import { env } from "./env.js";
import { regionsFor } from "./access.js";
import { recordAction } from "./audit.js";
import { refuseUnmanagedUser } from "./manage.js";
import {
  isRecentSignIn,
  requirePermission,
  requireUser,
} from "./session.js";
import { loadAdminUser } from "./users.js";
import { registerSignInRoutes } from "./routes/signin.js";
import { registerUserRoutes } from "./routes/users.js";
import { registerRoleRoutes } from "./routes/roles.js";

export type AppDeps = {
  pool?: DbPool;
  auth?: Auth;
};

export async function buildApp(deps: AppDeps = {}) {
  const pool = deps.pool ?? createPool(env.databaseUrl);
  const auth = deps.auth ?? createAuth(pool);
  const app = Fastify({ logger: process.env.NODE_ENV !== "test" });

  await app.register(cors, {
    origin: [env.adminOrigin, env.developerOrigin, "http://localhost:3002", "http://localhost:3003"],
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
  });

  registerSignInRoutes({ app, pool, auth });

  app.get("/health", async () => ({ ok: true, service: "api" }));

  app.get("/v1/tokens", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
    if (!user) return;
    const result = await pool.query(
      `SELECT id, name, token_prefix, created_at, last_used_at, revoked_at
       FROM devspace_tokens WHERE user_id = $1 ORDER BY created_at DESC`,
      [user.id],
    );
    return { tokens: result.rows };
  });

  app.post("/v1/tokens", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
    if (!user) return;
    const body = (request.body ?? {}) as { name?: string };
    const name = (body.name ?? "default").trim() || "default";
    const minted = mintDevspaceToken();
    const id = newId("tok");
    await pool.query(
      `INSERT INTO devspace_tokens (id, user_id, name, token_prefix, token_hash)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, user.id, name, minted.prefix, minted.hash],
    );
    return { token: { id, name, token_prefix: minted.prefix, secret: minted.token } };
  });

  app.post("/v1/tokens/:id/revoke", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
    if (!user) return;
    const { id } = request.params as { id: string };
    const result = await pool.query(
      `UPDATE devspace_tokens SET revoked_at = now()
       WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
       RETURNING id`,
      [id, user.id],
    );
    if (!result.rowCount) return reply.code(404).send({ error: "Token not found." });
    return { ok: true };
  });

  app.get("/v1/usage-summary", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { requireDevbox: true });
    if (!user) return;
    const meters = await pool.query(
      `SELECT provider, meter_id, kind, label, limit_units, used_units, reserved_units, resets_at
       FROM allowances WHERE user_id = $1 ORDER BY provider, meter_id`,
      [user.id],
    );
    return {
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
  });

  registerUserRoutes({ app, pool, auth });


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
      `SELECT u.email, r.user_id, r.provider, r.units, r.input_tokens, r.output_tokens, r.status, r.created_at, u."regionId"
       FROM usage_records r JOIN "user" u ON u.id = r.user_id
       ${where}
       ORDER BY r.created_at DESC LIMIT 200`,
      params,
    );
    return { records: result.rows };
  });

  registerRoleRoutes({ app, pool, auth });


  app.get("/v1/admin/history", async (request, reply) => {
    const admin = await requirePermission(auth, pool, request, reply, "history.view");
    if (!admin) return;
    const query = request.query as {
      actorUserId?: string;
      targetUserId?: string;
      regionId?: string;
      action?: string;
      from?: string;
      to?: string;
    };
    const scope = regionsFor(admin.access, "history.view");
    const params: unknown[] = [];
    const where: string[] = [];
    if (scope !== "all") {
      if (!scope.length) return { actions: [] };
      params.push(scope);
      where.push(`(target_region_id = ANY($${params.length}))`);
    }
    if (query.actorUserId) {
      params.push(query.actorUserId);
      where.push(`actor_user_id = $${params.length}`);
    }
    if (query.targetUserId) {
      params.push(query.targetUserId);
      where.push(`target_user_id = $${params.length}`);
    }
    if (query.regionId) {
      if (scope !== "all" && !scope.includes(query.regionId)) return { actions: [] };
      params.push(query.regionId);
      where.push(`target_region_id = $${params.length}`);
    }
    if (query.action) {
      params.push(query.action);
      where.push(`action = $${params.length}`);
    }
    if (query.from) {
      params.push(query.from);
      where.push(`created_at >= $${params.length}`);
    }
    if (query.to) {
      params.push(query.to);
      where.push(`created_at <= $${params.length}`);
    }
    const result = await pool.query(
      `SELECT id, actor_user_id, action, target_user_id, target_role_id, target_region_id, before_json, after_json, created_at
       FROM admin_actions
       ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY created_at DESC
       LIMIT 200`,
      params,
    );
    return { actions: result.rows };
  });

  app.post("/v1/admin/owner/transfer", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply);
    if (!user) return;
    if (!user.isOwner) return reply.code(403).send({ error: "Only the owner can change the owner." });
    if (!isRecentSignIn(user, env.recentSignInMinutes)) {
      return reply.code(403).send({ error: "A recent sign-in is required to transfer ownership." });
    }
    const body = (request.body ?? {}) as { userId?: string; relinquish?: boolean };
    if (!body.userId) return reply.code(400).send({ error: "userId is required." });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const actor = await client.query(`SELECT id, "isOwner", disabled FROM "user" WHERE id = $1 FOR UPDATE`, [user.id]);
      if (!actor.rowCount || !actor.rows[0].isOwner || actor.rows[0].disabled) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "Only the owner can change the owner." });
      }
      const target = await client.query(`SELECT id, disabled FROM "user" WHERE id = $1 FOR UPDATE`, [body.userId]);
      if (!target.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "User not found." });
      }
      if (target.rows[0].disabled) {
        await client.query("ROLLBACK");
        return reply.code(400).send({ error: "Cannot transfer ownership to a disabled user." });
      }
      await client.query(`UPDATE "user" SET "isOwner" = TRUE, role = 'owner', "updatedAt" = now() WHERE id = $1`, [body.userId]);
      if (body.relinquish && body.userId !== user.id) {
        const owners = await client.query(`SELECT COUNT(*)::int AS n FROM "user" WHERE "isOwner" = TRUE`);
        if (owners.rows[0].n <= 1) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "The system cannot be left without an owner." });
        }
        await client.query(`UPDATE "user" SET "isOwner" = FALSE, role = 'admin', "updatedAt" = now() WHERE id = $1`, [user.id]);
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    await recordAction(pool, {
      actorUserId: user.id,
      action: "owner.transfer",
      targetUserId: body.userId,
      after: { relinquish: Boolean(body.relinquish) },
    });
    return { ok: true };
  });

  return { app, pool, auth };
}
