import { createPool, loadRootEnv, migrationConnectionString, writeLocalDevManifest } from "@devspace/db";
import { seedDemoData } from "./seed-demo.js";

loadRootEnv();

const databaseUrl = migrationConnectionString();
if (!databaseUrl) {
  console.error("DATABASE_URL or DATABASE_URL_DIRECT is required");
  process.exit(1);
}

const pool = createPool(databaseUrl);
await seedDemoData(pool);

const users = await pool.query(
  `SELECT e.email, u.name, u.role, u."regionId", u."devboxEnabled", u.disabled
   FROM "user" u
   JOIN user_emails e ON e.user_id = u.id AND e.is_primary = TRUE
   ORDER BY u."createdAt" ASC NULLS LAST, e.email ASC`,
);
const servers = await pool.query(`SELECT count(*)::int AS n FROM servers`);
const releases = await pool.query(`SELECT count(*)::int AS n FROM app_releases`);

console.log(`Seeded demo data.`);
console.log(`Users: ${users.rowCount}`);
for (const row of users.rows) {
  console.log(
    `  ${row.email}  ${row.name}  role=${row.role}  region=${row.regionId ?? "-"}  devbox=${row.devboxEnabled ? "on" : "off"}`,
  );
}
console.log(`Servers: ${servers.rows[0].n}`);
console.log(`Releases: ${releases.rows[0].n}`);
console.log(`Demo password: ${process.env.DEVSPACE_DEMO_PASSWORD ?? "devspace-demo"}`);
console.log(`Owner login remains ADMIN_EMAIL / ADMIN_PASSWORD from .env.`);
const manifestPath = await writeLocalDevManifest(pool);
console.log(`Local dev credentials: ${manifestPath}`);

await pool.end();
