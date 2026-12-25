import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import pg from "pg";
import { newId } from "@devspace/db";
import { localBaseUrl, reserveLocalPort, resetTestDatabase } from "./test-harness.js";

process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-test";

type Json = Record<string, unknown>;

let base = "";
let pool: pg.Pool;
let closeApp: () => Promise<void>;

function cookieFrom(response: Response): string {
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  const session = cookies.find((value) => value.startsWith("better-auth.session_token="));
  return session ? session.split(";")[0] : "";
}

async function api(path: string, options: { method?: string; cookie?: string; body?: unknown } = {}) {
  const response = await fetch(`${base}${path}`, {
    method: options.method ?? "GET",
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.cookie ? { cookie: options.cookie } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const json = (await response.json()) as Json;
  return { json, cookie: cookieFrom(response), status: response.status };
}

before(async () => {
  const databaseUrl = await resetTestDatabase(import.meta.url);
  const port = await reserveLocalPort();
  base = localBaseUrl(port);
  pool = new pg.Pool({ connectionString: databaseUrl });
  const { hashPassword } = await import("better-auth/crypto");
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, "regionId", "isOwner", "devboxEnabled")
     VALUES ('usr_owner','Owner','owner@devspace.test',TRUE,'owner','roushdy',TRUE,TRUE)`,
  );
  await pool.query(
    `INSERT INTO user_emails (id, user_id, email, is_primary) VALUES ('eml_owner','usr_owner','owner@devspace.test',TRUE)`,
  );
  await pool.query(
    `INSERT INTO account (id, "accountId", "providerId", "userId", password) VALUES ('acc_owner','usr_owner','credential','usr_owner',$1)`,
    [await hashPassword("owner-password")],
  );
  await pool.query(`INSERT INTO user_auth_methods (user_id, provider_id, enabled) VALUES ('usr_owner','password',TRUE)`);
  await pool.query(`INSERT INTO regions (id, name) VALUES ('cairo', 'Cairo') ON CONFLICT DO NOTHING`);
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, "regionId", "devboxEnabled")
     VALUES ('usr_roushdy','R User','r@devspace.test',TRUE,'developer','roushdy',TRUE),
            ('usr_cairo','C User','c@devspace.test',TRUE,'developer','cairo',TRUE)`,
  );
  await pool.query(
    `INSERT INTO usage_records (id, user_id, provider, units, input_tokens, output_tokens, created_at)
     VALUES ($1,'usr_roushdy','claude',40,10,30, now() - interval '1 hour'),
            ($2,'usr_roushdy','codex',10,4,6, now()),
            ($3,'usr_cairo','claude',90,20,70, now())`,
    [newId("use"), newId("use"), newId("use")],
  );
  const { buildApp } = await import("./app.js");
  const built = await buildApp({ pool });
  await built.app.listen({ port, host: "127.0.0.1" });
  closeApp = async () => {
    await built.app.close();
    await pool.end();
  };
});

after(async () => {
  await closeApp?.();
});

async function ownerCookie() {
  const signed = await api("/api/auth/sign-in/email", {
    method: "POST",
    body: { email: "owner@devspace.test", password: "owner-password" },
  });
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  return signed.cookie;
}

test("analytics totals, filters, and per-user cost", async () => {
  const cookie = await ownerCookie();
  const all = await api("/v1/admin/analytics/usage?groupBy=provider", { cookie });
  assert.equal(all.status, 200, JSON.stringify(all.json));
  const totals = all.json.totals as { units: number; costUnits: number; averageUnitsPerUser: number };
  assert.equal(totals.units, 140);
  assert.equal(totals.costUnits, 140);
  assert.equal(totals.averageUnitsPerUser, 70);

  const claude = await api("/v1/admin/analytics/usage?provider=claude&regionId=roushdy", { cookie });
  assert.equal((claude.json.totals as { units: number }).units, 40);

  const user = await api("/v1/admin/analytics/users/usr_roushdy", { cookie });
  assert.equal(user.status, 200);
  assert.equal((user.json.totals as { units: number }).units, 50);
  assert.equal((user.json.totals as { averageUnits: number }).averageUnits, 25);
});

test("region scoped analytics hides another region's usage", async () => {
  const owner = await ownerCookie();
  const role = await api("/v1/admin/roles", {
    method: "POST",
    cookie: owner,
    body: {
      name: "Roushdy usage",
      permissions: [
        { permission: "usage.view", regionId: "roushdy" },
        { permission: "users.create", regionId: "roushdy" },
        { permission: "roles.manage", regionId: "roushdy" },
        { permission: "roles.assign", regionId: "roushdy" },
      ],
    },
  });
  assert.equal(role.status, 200, JSON.stringify(role.json));
  const created = await api("/v1/admin/users", {
    method: "POST",
    cookie: owner,
    body: {
      name: "Usage Admin",
      emails: ["usage-admin@devspace.test"],
      regionId: "roushdy",
      allowPassword: true,
    },
  });
  const setupUrl = (created.json as { setupUrl: string }).setupUrl;
  await api(`/v1/setup/${setupUrl.split("/").pop()}`, { method: "POST", body: { password: "usage-admin-pass" } });
  await api(`/v1/admin/users/${(created.json as { user: { id: string } }).user.id}/roles`, {
    method: "POST",
    cookie: owner,
    body: { roleId: (role.json as { role: { id: string } }).role.id },
  });
  const scoped = await api("/api/auth/sign-in/email", {
    method: "POST",
    body: { email: "usage-admin@devspace.test", password: "usage-admin-pass" },
  });
  const usage = await api("/v1/admin/analytics/usage", { cookie: scoped.cookie });
  assert.equal(usage.status, 200);
  assert.equal((usage.json.totals as { units: number }).units, 50);
  const hidden = await api("/v1/admin/analytics/users/usr_cairo", { cookie: scoped.cookie });
  assert.equal(hidden.status, 404);
});

test("analytics requires a session", async () => {
  const result = await api("/v1/admin/analytics/usage");
  assert.equal(result.status, 401);
});
