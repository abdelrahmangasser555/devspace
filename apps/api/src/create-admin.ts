import { createPool, newId } from "@devspace/db";
import { createAuth } from "./auth.js";

const email = process.env.ADMIN_EMAIL;
const password = process.env.ADMIN_PASSWORD;
const name = process.env.ADMIN_NAME ?? "DevSpace Admin";

if (!email || !password) {
  console.error("ADMIN_EMAIL and ADMIN_PASSWORD are required");
  process.exit(1);
}
if (!process.env.BETTER_AUTH_SECRET || !process.env.DATABASE_URL) {
  console.error("BETTER_AUTH_SECRET and DATABASE_URL are required");
  process.exit(1);
}

const pool = createPool();
const auth = createAuth(pool, { allowSignUp: true });

const existing = await pool.query(`SELECT id, role FROM "user" WHERE email = $1`, [email]);
if (existing.rowCount) {
  await pool.query(`UPDATE "user" SET role = 'admin', disabled = FALSE, "updatedAt" = now() WHERE email = $1`, [email]);
  console.log(`admin already exists: ${email}`);
} else {
  const created = await auth.api.signUpEmail({
    body: { email, password, name },
  });
  await pool.query(
    `UPDATE "user" SET role = 'admin', "regionId" = COALESCE("regionId", 'local'), "updatedAt" = now() WHERE id = $1`,
    [created.user.id],
  );
  await pool.query(
    `INSERT INTO identity_links (id, user_id, provider, subject)
     VALUES ($1, $2, 'credential', $3)
     ON CONFLICT (provider, subject) DO NOTHING`,
    [newId("idn"), created.user.id, created.user.id],
  );
  console.log(`created admin ${email}`);
}

await pool.end();
