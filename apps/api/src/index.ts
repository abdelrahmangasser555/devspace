import { loadRootEnv } from "@devspace/db";
import { assertProductionSecrets } from "./connections-crypto.js";
import { env } from "./env.js";
import { buildApp } from "./app.js";

loadRootEnv();
assertProductionSecrets();
const { app, pool } = await buildApp();
if (process.env.DEVSPACE_SEED_DEMO === "1") {
  const { seedDemoData } = await import("./seed-demo.js");
  const { writeLocalDevManifest } = await import("@devspace/db");
  const seeded = await seedDemoData(pool, { resetUsers: false });
  const passwords = Object.fromEntries(seeded.users.filter((user) => user.password).map((user) => [user.email, user.password]));
  if (Object.keys(passwords).length) await writeLocalDevManifest(pool, process.env, { passwords });
  app.log.info("Demo data seeded (DEVSPACE_SEED_DEMO=1).");
}
try {
  const { seedCuratedSkills } = await import("./skills/seed.js");
  await seedCuratedSkills(pool);
} catch (err) {
  app.log.warn({ err }, "Curated skills sync skipped");
}
try {
  const { seedMarketplaceCatalogue } = await import("./marketplace/seed.js");
  await seedMarketplaceCatalogue(pool);
} catch (err) {
  app.log.warn({ err }, "MCP marketplace catalogue sync skipped");
}
await app.listen({ port: env.port, host: "0.0.0.0" });

async function shutdown(signal: string) {
  app.log.info({ signal }, "shutting down");
  try {
    await app.close();
  } catch (err) {
    app.log.error({ err }, "shutdown failed");
  }
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
