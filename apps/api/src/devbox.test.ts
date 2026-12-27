import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import pg from "pg";
import { mintDevspaceToken } from "@devspace/db";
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

async function api(
  path: string,
  options: { method?: string; cookie?: string; token?: string; body?: unknown } = {},
) {
  const response = await fetch(`${base}${path}`, {
    method: options.method ?? "GET",
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.cookie ? { cookie: options.cookie } : {}),
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let json: Json | null = null;
  try {
    json = text ? (JSON.parse(text) as Json) : null;
  } catch {
    json = { raw: text };
  }
  return { response, json, cookie: cookieFrom(response), status: response.status };
}

async function signIn(email: string, password: string) {
  return api("/api/auth/sign-in/email", { method: "POST", body: { email, password } });
}

async function createOwner() {
  const { hashPassword } = await import("better-auth/crypto");
  const userId = "usr_owner";
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, "regionId", "isOwner", "devboxEnabled")
     VALUES ($1,'Owner','owner@devspace.test',TRUE,'owner','roushdy',TRUE,TRUE)`,
    [userId],
  );
  await pool.query(
    `INSERT INTO user_emails (id, user_id, email, is_primary) VALUES ('eml_owner',$1,'owner@devspace.test',TRUE)`,
    [userId],
  );
  await pool.query(
    `INSERT INTO account (id, "accountId", "providerId", "userId", password) VALUES ('acc_owner',$1,'credential',$1,$2)`,
    [userId, await hashPassword("owner-password")],
  );
  await pool.query(
    `INSERT INTO user_auth_methods (user_id, provider_id, enabled) VALUES ($1,'password',TRUE), ($1,'github',FALSE)`,
    [userId],
  );
}

async function ownerCookie() {
  const signed = await signIn("owner@devspace.test", "owner-password");
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  return signed.cookie;
}

async function createUser(cookie: string, body: Json) {
  const created = await api("/v1/admin/users", { method: "POST", cookie, body });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  return created.json as { user: { id: string }; setupUrl: string | null };
}

async function setupPassword(setupUrl: string, password: string) {
  const token = setupUrl.split("/").pop();
  const result = await api(`/v1/setup/${token}`, { method: "POST", body: { password } });
  assert.equal(result.status, 200, JSON.stringify(result.json));
}

async function scopedAdmin(
  owner: string,
  email: string,
  permissions: { permission: string; regionId: string | null }[],
) {
  const role = await api("/v1/admin/roles", {
    method: "POST",
    cookie: owner,
    body: { name: `role-${email}`, permissions },
  });
  assert.equal(role.status, 200, JSON.stringify(role.json));
  const adminUser = await createUser(owner, {
    name: email,
    emails: [email],
    regionId: "roushdy",
    allowPassword: true,
  });
  await setupPassword(adminUser.setupUrl!, `${email}-pass`);
  await api(`/v1/admin/users/${adminUser.user.id}/roles`, {
    method: "POST",
    cookie: owner,
    body: { roleId: (role.json as { role: { id: string } }).role.id },
  });
  const signed = await signIn(email, `${email}-pass`);
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  return { cookie: signed.cookie, userId: adminUser.user.id };
}

before(async () => {
  const databaseUrl = await resetTestDatabase(import.meta.url);
  const port = await reserveLocalPort();
  base = localBaseUrl(port);
  pool = new pg.Pool({ connectionString: databaseUrl });
  await createOwner();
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

test("admin control routes reject a missing session", async () => {
  const missing = await api("/v1/admin/features");
  assert.equal(missing.status, 401);
});

test("owner can manage apps, channels, quotas, and defaults", async () => {
  const cookie = await ownerCookie();
  const created = await createUser(cookie, {
    name: "Dev User",
    emails: ["dev-user@devspace.test"],
    regionId: "roushdy",
    devboxEnabled: true,
  });
  const access = await api(`/v1/admin/users/${created.user.id}/devbox-access`, { cookie });
  assert.equal(access.status, 200, JSON.stringify(access.json));
  const apps = (access.json?.apps as { appId: string; enabled: boolean }[]) ?? [];
  assert.equal(apps.length, 2);
  assert.ok(apps.every((item) => item.enabled));

  const disabledApp = await api(`/v1/admin/users/${created.user.id}/apps`, {
    method: "PUT",
    cookie,
    body: { apps: [{ appId: "openbot", enabled: false }] },
  });
  assert.equal(disabledApp.status, 200, JSON.stringify(disabledApp.json));
  const openbot = ((disabledApp.json?.apps as { appId: string; enabled: boolean }[]) ?? []).find(
    (item) => item.appId === "openbot",
  );
  assert.equal(openbot?.enabled, false);

  const channel = await api(`/v1/admin/users/${created.user.id}/channels`, {
    method: "PUT",
    cookie,
    body: { channels: [{ appId: "t3code", channel: "beta" }] },
  });
  assert.equal(channel.status, 200, JSON.stringify(channel.json));
  const t3 = ((channel.json?.apps as { appId: string; channel: string }[]) ?? []).find((item) => item.appId === "t3code");
  assert.equal(t3?.channel, "beta");

  const quota = await api(`/v1/admin/users/${created.user.id}/quotas`, {
    method: "PUT",
    cookie,
    body: { provider: "claude", period: "monthly", limitUnits: 1000 },
  });
  assert.equal(quota.status, 200, JSON.stringify(quota.json));
  assert.equal(((quota.json?.quotas as { limitUnits: number }[]) ?? [])[0]?.limitUnits, 1000);

  const defaults = await api("/v1/admin/devbox-defaults", { cookie });
  assert.equal(defaults.status, 200, JSON.stringify(defaults.json));
  const instance = (defaults.json?.defaults as { openbotInstance: { instanceId: string } }).openbotInstance;
  assert.equal(instance.instanceId, "default");
});

test("disabling a feature releases reserved resources", async () => {
  const cookie = await ownerCookie();
  const reserved = await api("/v1/admin/features/build-service/reservations", {
    method: "POST",
    cookie,
    body: { resourceKind: "builder" },
  });
  assert.equal(reserved.status, 200, JSON.stringify(reserved.json));
  const disabled = await api("/v1/admin/features/build-service", {
    method: "PUT",
    cookie,
    body: { enabled: false },
  });
  assert.equal(disabled.status, 200, JSON.stringify(disabled.json));
  assert.equal(disabled.json?.released, 1);
  const listed = await api("/v1/admin/features/build-service/reservations", { cookie });
  const reservation = ((listed.json?.reservations as { status: string }[]) ?? [])[0];
  assert.equal(reservation?.status, "released");
  const blocked = await api("/v1/admin/features/build-service/reservations", {
    method: "POST",
    cookie,
    body: { resourceKind: "builder" },
  });
  assert.equal(blocked.status, 409);
  await api("/v1/admin/features/build-service", { method: "PUT", cookie, body: { enabled: true } });
});

test("app releases keep the previous version for rollback", async () => {
  const cookie = await ownerCookie();
  const first = await api("/v1/admin/apps/t3code/releases", {
    method: "POST",
    cookie,
    body: { version: "1.0.0", notes: "First T3 Code release." },
  });
  assert.equal(first.status, 200, JSON.stringify(first.json));
  const second = await api("/v1/admin/apps/t3code/releases", {
    method: "POST",
    cookie,
    body: { version: "1.1.0", notes: "Second T3 Code release." },
  });
  assert.equal(second.status, 200, JSON.stringify(second.json));
  assert.equal((second.json?.current as { version: string }).version, "1.1.0");
  assert.equal((second.json?.previous as { version: string }).version, "1.0.0");
  const rolled = await api("/v1/admin/apps/t3code/rollback", { method: "POST", cookie, body: { channel: "stable" } });
  assert.equal(rolled.status, 200, JSON.stringify(rolled.json));
  assert.equal((rolled.json?.current as { version: string }).version, "1.0.0");
  assert.equal((rolled.json?.previous as { version: string }).version, "1.1.0");
});

test("app releases accept upstream-anchored fork versions and roll back", async () => {
  const cookie = await ownerCookie();
  for (const [appId, firstVersion, secondVersion] of [
    ["t3code", "0.1.18-devspace.1", "0.1.18-devspace.2"],
    ["openbot", "0.96.5-devspace.1", "0.96.5-devspace.2"],
  ]) {
    for (const version of [firstVersion, secondVersion]) {
      const created = await api("/v1/admin/apps/" + appId + "/releases", {
        method: "POST",
        cookie,
        body: { version, notes: "Fork release.", channel: "canary" },
      });
      assert.equal(created.status, 200, JSON.stringify(created.json));
      assert.equal((created.json?.current as { version: string }).version, version);
    }
    for (const version of ["latest", "v0.1.18-devspace.1", "0.1.18-devspace.0", "0.1.18-devspace.01", "01.1.18-devspace.1", "0.1.18-other.1"]) {
      const invalid = await api("/v1/admin/apps/" + appId + "/releases", {
        method: "POST",
        cookie,
        body: { version, notes: "Invalid release.", channel: "canary" },
      });
      assert.equal(invalid.status, 400, version + ": " + JSON.stringify(invalid.json));
    }
    const rolled = await api("/v1/admin/apps/" + appId + "/rollback", { method: "POST", cookie, body: { channel: "canary" } });
    assert.equal(rolled.status, 200, JSON.stringify(rolled.json));
    assert.equal((rolled.json?.current as { version: string }).version, firstVersion);
  }
});

test("region migration writes an audit row and hides other regions", async () => {
  const owner = await ownerCookie();
  await pool.query(`INSERT INTO regions (id, name) VALUES ('cairo', 'Cairo') ON CONFLICT DO NOTHING`);
  const created = await createUser(owner, {
    name: "Mover",
    emails: ["mover@devspace.test"],
    regionId: "roushdy",
    devboxEnabled: true,
  });
  const migrated = await api(`/v1/admin/users/${created.user.id}/region-migrations`, {
    method: "POST",
    cookie: owner,
    body: { toRegionId: "cairo", reason: "capacity" },
  });
  assert.equal(migrated.status, 200, JSON.stringify(migrated.json));
  assert.equal((migrated.json?.migration as { toRegionId: string }).toRegionId, "cairo");
  const history = await api(`/v1/admin/users/${created.user.id}/region-migrations`, { cookie: owner });
  assert.equal(((history.json?.migrations as unknown[]) ?? []).length, 1);

  const scoped = await scopedAdmin(owner, "roushdy-control@devspace.test", [
    { permission: "devbox.view", regionId: "roushdy" },
    { permission: "devbox.manage", regionId: "roushdy" },
    { permission: "features.view", regionId: "roushdy" },
    { permission: "features.manage", regionId: "roushdy" },
    { permission: "releases.view", regionId: "roushdy" },
    { permission: "releases.manage", regionId: "roushdy" },
    { permission: "defaults.view", regionId: "roushdy" },
    { permission: "defaults.manage", regionId: "roushdy" },
    { permission: "quotas.view", regionId: "roushdy" },
    { permission: "quotas.manage", regionId: "roushdy" },
    { permission: "users.view", regionId: "roushdy" },
  ]);
  const hidden = await api(`/v1/admin/users/${created.user.id}/devbox-access`, { cookie: scoped.cookie });
  assert.equal(hidden.status, 404);
  const globalFeature = await api("/v1/admin/features/t3code", {
    method: "PUT",
    cookie: scoped.cookie,
    body: { enabled: false },
  });
  assert.equal(globalFeature.status, 403);
  const viewFeatures = await api("/v1/admin/features", { cookie: scoped.cookie });
  assert.equal(viewFeatures.status, 200);
  const regionalDefaults = await api("/v1/admin/devbox-defaults", {
    method: "PUT",
    cookie: scoped.cookie,
    body: {
      regionId: "roushdy",
      apps: ["openbot"],
      channel: "stable",
      openbotInstance: { enabled: true, instanceId: "roushdy", displayName: "Roushdy OpenBot" },
    },
  });
  assert.equal(regionalDefaults.status, 200, JSON.stringify(regionalDefaults.json));
  const globalDefaults = await api("/v1/admin/devbox-defaults", {
    method: "PUT",
    cookie: scoped.cookie,
    body: {
      apps: ["t3code"],
      channel: "beta",
      openbotInstance: { enabled: true, instanceId: "default", displayName: "DevSpace OpenBot" },
    },
  });
  assert.equal(globalDefaults.status, 403);
});

test("a developer cannot call admin control routes", async () => {
  const owner = await ownerCookie();
  const created = await createUser(owner, {
    name: "Plain",
    emails: ["plain@devspace.test"],
    regionId: "roushdy",
    allowPassword: true,
    devboxEnabled: true,
  });
  await setupPassword(created.setupUrl!, "plain-password");
  const signed = await signIn("plain@devspace.test", "plain-password");
  const denied = await api("/v1/admin/features", { cookie: signed.cookie });
  assert.equal(denied.status, 403);
});

test("invalid apps, channels, and quota payloads return 400", async () => {
  const cookie = await ownerCookie();
  const created = await createUser(cookie, {
    name: "Payload User",
    emails: ["payload-user@devspace.test"],
    regionId: "roushdy",
  });
  const nullApps = await api(`/v1/admin/users/${created.user.id}/apps`, {
    method: "PUT",
    cookie,
    body: { apps: [null] },
  });
  assert.equal(nullApps.status, 400, JSON.stringify(nullApps.json));
  const nullChannels = await api(`/v1/admin/users/${created.user.id}/channels`, {
    method: "PUT",
    cookie,
    body: { channels: [null] },
  });
  assert.equal(nullChannels.status, 400, JSON.stringify(nullChannels.json));
  const fractional = await api(`/v1/admin/users/${created.user.id}/quotas`, {
    method: "PUT",
    cookie,
    body: { provider: "claude", period: "monthly", limitUnits: 1.5 },
  });
  assert.equal(fractional.status, 400, JSON.stringify(fractional.json));
  const tooLarge = await api(`/v1/admin/users/${created.user.id}/quotas`, {
    method: "PUT",
    cookie,
    body: { provider: "claude", period: "monthly", limitUnits: 1e20 },
  });
  assert.equal(tooLarge.status, 400, JSON.stringify(tooLarge.json));
});

test("concurrent duplicate release registration returns 409", async () => {
  const cookie = await ownerCookie();
  const body = { version: "2.0.0", notes: "Concurrent OpenBot release." };
  const [first, second] = await Promise.all([
    api("/v1/admin/apps/openbot/releases", { method: "POST", cookie, body }),
    api("/v1/admin/apps/openbot/releases", { method: "POST", cookie, body }),
  ]);
  const statuses = [first.status, second.status].sort();
  assert.deepEqual(statuses, [200, 409], JSON.stringify({ first: first.json, second: second.json }));
});

test("concurrent feature disable does not leave reserved rows", async () => {
  const cookie = await ownerCookie();
  await api("/v1/admin/features/openbot", { method: "PUT", cookie, body: { enabled: true } });
  const attempts = await Promise.all([
    api("/v1/admin/features/openbot", { method: "PUT", cookie, body: { enabled: false } }),
    ...Array.from({ length: 8 }, () =>
      api("/v1/admin/features/openbot/reservations", {
        method: "POST",
        cookie,
        body: { resourceKind: "pod" },
      }),
    ),
  ]);
  for (const attempt of attempts) {
    assert.ok([200, 409].includes(attempt.status), JSON.stringify(attempt.json));
  }
  const listed = await api("/v1/admin/features/openbot/reservations", { cookie });
  const reserved = ((listed.json?.reservations as { status: string }[]) ?? []).filter((row) => row.status === "reserved");
  assert.equal(reserved.length, 0, JSON.stringify(listed.json));
  await api("/v1/admin/features/openbot", { method: "PUT", cookie, body: { enabled: true } });
});

test("a DevSpace token with admin access can call control routes", async () => {
  const owner = await ownerCookie();
  const minted = mintDevspaceToken();
  await pool.query(
    `INSERT INTO devspace_tokens (id, user_id, name, token_prefix, token_hash)
     VALUES ('tok_owner','usr_owner','mcp',$1,$2)`,
    [minted.prefix, minted.hash],
  );
  const listed = await api("/v1/admin/features", { token: minted.token });
  assert.equal(listed.status, 200, JSON.stringify(listed.json));
  const created = await createUser(owner, {
    name: "Token Target",
    emails: ["token-target@devspace.test"],
    regionId: "roushdy",
  });
  const access = await api(`/v1/admin/users/${created.user.id}/devbox-access`, { token: minted.token });
  assert.equal(access.status, 200, JSON.stringify(access.json));
});

test("non-string admin inputs return 400 instead of 500", async () => {
  const cookie = await ownerCookie();
  const created = await createUser(cookie, {
    name: "Validation User",
    emails: ["validation-user@devspace.test"],
    regionId: "roushdy",
    devboxEnabled: true,
  });
  const id = created.user.id;
  const quota = await api(`/v1/admin/users/${id}/quotas`, {
    method: "PUT",
    cookie,
    body: { provider: 42, period: "monthly", limitUnits: 10 },
  });
  assert.equal(quota.status, 400, JSON.stringify(quota.json));
  const reservation = await api("/v1/admin/features/build-service/reservations", {
    method: "POST",
    cookie,
    body: { resourceKind: { bad: true } },
  });
  assert.equal(reservation.status, 400, JSON.stringify(reservation.json));
  const release = await api("/v1/admin/apps/t3code/releases", {
    method: "POST",
    cookie,
    body: { version: 100, notes: ["x"] },
  });
  assert.equal(release.status, 400, JSON.stringify(release.json));
  const migration = await api(`/v1/admin/users/${id}/region-migrations`, {
    method: "POST",
    cookie,
    body: { toRegionId: 7 },
  });
  assert.equal(migration.status, 400, JSON.stringify(migration.json));
});
