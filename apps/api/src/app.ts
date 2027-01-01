import Fastify from "fastify";
import cors from "@fastify/cors";
import { createPool, type DbPool } from "@devspace/db";
import { createAuth, type Auth } from "./auth.js";
import { env } from "./env.js";
import { registerSignInRoutes } from "./routes/signin.js";
import { registerUserRoutes } from "./routes/users.js";
import { registerRoleRoutes } from "./routes/roles.js";
import { registerTokenRoutes } from "./routes/tokens.js";
import { registerUsageRoutes } from "./routes/usage.js";
import { registerHistoryRoutes } from "./routes/history.js";
import { registerOwnerRoutes } from "./routes/owner.js";
import { registerDevboxRoutes } from "./routes/devbox.js";
import { registerAdminAccessRoutes } from "./routes/admin-access.js";
import { registerAdminSubscriptionRoutes } from "./routes/admin-subscriptions.js";
import { registerAdminSystemRoutes } from "./routes/admin-system.js";
import { registerUserSubscriptionRoutes } from "./routes/user-subscriptions.js";
import { registerAdminFeatureRoutes } from "./routes/admin-features.js";
import { registerAdminDefaultRoutes } from "./routes/admin-defaults.js";
import { registerAdminRegionRoutes } from "./routes/admin-region.js";
import { registerServerRoutes } from "./routes/servers.js";
import { registerConnectionRoutes } from "./routes/connections.js";
import { registerConnectionsCrudRoutes } from "./routes/connections-crud.js";
import { registerConnectionsInternalRoutes } from "./routes/connections-internal.js";
import { registerHarnessTokenRoutes } from "./routes/harness-token.js";
import { registerDesktopRoutes } from "./routes/desktop.js";
import { registerDevboxFsRoutes } from "./routes/devbox-fs.js";
import { registerSkillRoutes } from "./routes/skills.js";
import { registerMarketplaceRoutes } from "./routes/marketplace.js";
import { registerBrainRoutes } from "./routes/brain.js";
import { registerPlatformReleaseRoutes } from "./routes/platform-release.js";
import { registerWorkspaceRoutes } from "./routes/workspace.js";
import { registerObservability } from "./observability.js";
import { localAppOrigins } from "./origins.js";
import { rewriteLauncherVhostUrl } from "./launcher/apps.js";

export type AppDeps = {
  pool?: DbPool;
  auth?: Auth;
};

export async function buildApp(deps: AppDeps = {}) {
  const pool = deps.pool ?? createPool(env.databaseUrl);
  const auth = deps.auth ?? createAuth(pool);
  const app = Fastify({
    logger: process.env.NODE_ENV !== "test",
    genReqId: (req) => {
      const header = req.headers["x-request-id"];
      const given = Array.isArray(header) ? header[0] : header;
      return given && String(given).trim() ? String(given).trim() : `req_${Math.random().toString(36).slice(2, 10)}`;
    },
    requestIdHeader: "x-request-id",
    rewriteUrl: (req) => rewriteLauncherVhostUrl(req.headers.host, req.url),
  });
  registerObservability(app, pool);

  await app.register(cors, {
    origin: localAppOrigins(env.adminOrigin, env.developerOrigin),
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With", "X-Request-Id", "Idempotency-Key"],
  });

  registerSignInRoutes({ app, pool, auth });

  app.get("/health", async () => ({ ok: true, service: "api" }));

  registerTokenRoutes({ app, pool, auth });
  registerUsageRoutes({ app, pool, auth });
  registerUserRoutes({ app, pool, auth });
  registerRoleRoutes({ app, pool, auth });
  registerHistoryRoutes({ app, pool, auth });
  registerOwnerRoutes({ app, pool, auth });
  registerDevboxRoutes({ app, pool, auth });
  registerAdminAccessRoutes({ app, pool, auth });
  registerAdminSubscriptionRoutes({ app, pool, auth });
  registerAdminSystemRoutes({ app, pool, auth });
  registerUserSubscriptionRoutes({ app, pool, auth });
  registerAdminFeatureRoutes({ app, pool, auth });
  registerAdminDefaultRoutes({ app, pool, auth });
  registerAdminRegionRoutes({ app, pool, auth });
  registerServerRoutes({ app, pool, auth });
  registerConnectionRoutes({ app, pool, auth });
  registerConnectionsCrudRoutes({ app, pool, auth });
  registerConnectionsInternalRoutes({ app, pool, auth });
  registerHarnessTokenRoutes({ app, pool, auth });
  registerDesktopRoutes({ app, pool, auth });
  registerDevboxFsRoutes({ app, pool, auth });
  registerSkillRoutes({ app, pool, auth });
  registerMarketplaceRoutes({ app, pool, auth });
  registerBrainRoutes({ app, pool, auth });
  registerPlatformReleaseRoutes({ app, pool, auth });
  registerWorkspaceRoutes({ app, pool, auth });

  // Studio, launcher and admin release routes load on demand (cluster idle-RSS work).
  const ctx = { app, pool, auth };
  const [
    { registerStudioRoutes },
    { registerStudioExtraRoutes },
    { registerLauncherRoutes },
    { registerAdminReleaseRoutes },
    { startStudioDispatcher },
  ] = await Promise.all([
    import("./routes/studio.js"),
    import("./routes/studio-extra.js"),
    import("./routes/launcher.js"),
    import("./routes/admin-releases.js"),
    import("./studio/jobs.js"),
  ]);
  registerStudioRoutes(ctx);
  registerStudioExtraRoutes(ctx);
  registerLauncherRoutes(ctx);
  registerAdminReleaseRoutes(ctx);
  const dispatcher = startStudioDispatcher(pool);
  app.addHook("onClose", async () => {
    dispatcher.stop();
    const { stopLauncherSupervisor } = await import("./launcher/supervisor.js");
    stopLauncherSupervisor();
    if (!deps.pool) await pool.end();
  });

  return { app, pool, auth };
}
