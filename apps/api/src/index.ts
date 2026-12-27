import { loadRootEnv } from "@devspace/db";
import { assertProductionSecrets } from "./connections-crypto.js";
import { env } from "./env.js";
import { buildApp } from "./app.js";

loadRootEnv();
assertProductionSecrets();
const { app, pool } = await buildApp();
if (process.env.DEVSPACE_SEED_DEMO === "1") {
  const { seedDemoData } = await import("./seed-demo.js");
  await seedDemoData(pool, { resetUsers: false });
  app.log.info("Demo data seeded (DEVSPACE_SEED_DEMO=1).");
}
await app.listen({ port: env.port, host: "0.0.0.0" });
