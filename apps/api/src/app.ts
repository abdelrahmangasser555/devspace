import Fastify from "fastify";
import cors from "@fastify/cors";
import { createPool, type DbPool } from "@devspace/db";
import { createAuth, type Auth } from "./auth.js";
import { env } from "./env.js";
import { regionsFor } from "./access.js";
import { recordAction } from "./audit.js";
import {
  isRecentSignIn,
  requirePermission,
  requireUser,
} from "./session.js";
import { registerSignInRoutes } from "./routes/signin.js";
import { registerUserRoutes } from "./routes/users.js";
import { registerRoleRoutes } from "./routes/roles.js";
import { registerTokenRoutes } from "./routes/tokens.js";
import { registerUsageRoutes } from "./routes/usage.js";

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

  registerTokenRoutes({ app, pool, auth });


  registerUsageRoutes({ app, pool, auth });

  registerUserRoutes({ app, pool, auth });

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
