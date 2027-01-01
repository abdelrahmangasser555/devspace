import { hashPassword } from "better-auth/crypto";
import { createPool, loadRootEnv, migrationConnectionString, newId, writeLocalDevManifest } from "@devspace/db";
import { ensureAuthMethods, normalizeEmail, ownerCount } from "./identity.js";
import { ADMINISTRATOR_ROLE_ID } from "./permissions.js";

loadRootEnv();

const email = process.env.ADMIN_EMAIL;
const password = process.env.ADMIN_PASSWORD;
const name = process.env.ADMIN_NAME ?? "DevSpace Admin";

if (!email || !password) {
  console.error("ADMIN_EMAIL and ADMIN_PASSWORD are required");
  process.exit(1);
}
const databaseUrl = migrationConnectionString();
if (!process.env.BETTER_AUTH_SECRET || !databaseUrl) {
  console.error("BETTER_AUTH_SECRET and DATABASE_URL or DATABASE_URL_DIRECT are required");
  process.exit(1);
}

const pool = createPool(databaseUrl);
const normalized = normalizeEmail(email);
const existing = await pool.query(
  `SELECT u.id FROM user_emails e JOIN "user" u ON u.id = e.user_id WHERE e.email = $1`,
  [normalized],
);

let userId = existing.rows[0]?.id as string | undefined;
const createdUser = !userId;
if (!userId) {
  userId = newId("usr");
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, disabled, "regionId", "devboxEnabled")
     VALUES ($1,$2,$3,TRUE,'admin',FALSE,'local',TRUE)`,
    [userId, name, normalized],
  );
  await pool.query(
    `INSERT INTO user_emails (id, user_id, email, is_primary) VALUES ($1,$2,$3,TRUE)`,
    [newId("eml"), userId, normalized],
  );
}

const account = await pool.query(
  `SELECT id FROM account WHERE "userId" = $1 AND "providerId" = 'credential' LIMIT 1`,
  [userId],
);
if (!account.rowCount) {
  const hashed = await hashPassword(password);
  await pool.query(
    `INSERT INTO account (id, "accountId", "providerId", "userId", password)
     VALUES ($1,$2,'credential',$3,$4)`,
    [newId("acc"), userId, userId, hashed],
  );
}

await pool.query(
  `UPDATE "user" SET disabled = FALSE, "devboxEnabled" = TRUE, "regionId" = COALESCE("regionId", 'local'), "updatedAt" = now()
   WHERE id = $1`,
  [userId],
);
await ensureAuthMethods(pool, userId, true, false);
await pool.query(
  `INSERT INTO identity_links (id, user_id, provider, subject)
   VALUES ($1, $2, 'credential', $3)
   ON CONFLICT (provider, subject) DO NOTHING`,
  [newId("idn"), userId, userId],
);

if ((await ownerCount(pool)) === 0) {
  await pool.query(`UPDATE "user" SET "isOwner" = TRUE, role = 'owner', "updatedAt" = now() WHERE id = $1`, [userId]);
  console.log(`created owner ${normalized}`);
} else {
  const owner = await pool.query(`SELECT "isOwner" FROM "user" WHERE id = $1`, [userId]);
  if (!owner.rows[0]?.isOwner) {
    await pool.query(
      `INSERT INTO user_roles (user_id, role_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
      [userId, ADMINISTRATOR_ROLE_ID],
    );
    await pool.query(`UPDATE "user" SET role = 'admin', "updatedAt" = now() WHERE id = $1`, [userId]);
  }
  console.log(createdUser ? `created admin ${normalized}` : `admin already exists: ${normalized}`);
}

try {
  const manifestPath = await writeLocalDevManifest(pool);
  console.log(`Local dev credentials: ${manifestPath}`);
} catch (error) {
  console.warn(
    "Could not write .dev/local.json:",
    error instanceof Error ? error.message : error,
  );
}

await pool.end();
