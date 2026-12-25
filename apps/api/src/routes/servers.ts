import type { AppContext } from "../context.js";
import { registerAnalyticsUsageRoutes } from "./analytics-usage.js";
import { registerServerHealthRoutes } from "./servers-health.js";
import { registerServerIngestRoutes } from "./servers-ingest.js";
import { registerServerLogRoutes } from "./servers-logs.js";
import { registerServerRegisterRoutes } from "./servers-register.js";

/** Area (b) routes. Register new endpoints here. Do not edit `app.ts`. */
export function registerServerRoutes(ctx: AppContext) {
  registerServerRegisterRoutes(ctx);
  registerServerHealthRoutes(ctx);
  registerServerLogRoutes(ctx);
  registerServerIngestRoutes(ctx);
  registerAnalyticsUsageRoutes(ctx);
}
