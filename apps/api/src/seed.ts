import { createPool, loadRootEnv, migrationConnectionString, writeLocalDevManifest } from "@devspace/db";
import { seedDemoData } from "./seed-demo.js";

loadRootEnv();

const databaseUrl = migrationConnectionString();
if (!databaseUrl) {
  console.error("DATABASE_URL or DATABASE_URL_DIRECT is required");
  process.exit(1);
}

const pool = createPool(databaseUrl);
const seeded = await seedDemoData(pool, { resetUsers: true });
const passwords = Object.fromEntries(seeded.users.map((user) => [user.email, user.password]));

const users = await pool.query(
  `SELECT e.email, u.name, u.role, u."regionId", u."devboxEnabled", u.disabled, u."twoFactorEnforced", u."twoFactorEnabled"
   FROM "user" u
   JOIN user_emails e ON e.user_id = u.id AND e.is_primary = TRUE
   ORDER BY u."createdAt" ASC NULLS LAST, e.email ASC`,
);
const servers = await pool.query(`SELECT count(*)::int AS n FROM servers`);
const releases = await pool.query(`SELECT count(*)::int AS n FROM app_releases`);

console.log(`Reseeded demo data (users wiped, new passwords, 2FA off).`);
console.log(`Users: ${users.rowCount}`);
for (const row of users.rows) {
  const password = passwords[row.email] ?? "(see .dev/local.json)";
  console.log(
    `  ${row.email}  ${row.name}  role=${row.role}  region=${row.regionId ?? "-"}  2fa=off  password=${password}`,
  );
}
console.log(`Servers: ${servers.rows[0].n}`);
console.log(`Releases: ${releases.rows[0].n}`);
const manifestPath = await writeLocalDevManifest(pool, process.env, { passwords });
console.log(`Local logins: ${manifestPath}`);

await pool.end();
