import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { after, before, test } from "node:test";
import pg from "pg";
import { hashToken, migrate, newId } from "@devspace/db";
import { verifyDevspaceToken } from "@devspace/mcp-kit";
import { totpAt } from "./totp.js";

process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-test";
process.env.BETTER_AUTH_URL ??= "http://127.0.0.1:3011";
process.env.GITHUB_CLIENT_ID = "test-github-client";
process.env.GITHUB_CLIENT_SECRET = "test-github-secret";

function testDatabaseUrl(): string {
  const raw = process.env.TEST_DATABASE_URL ?? "postgres://devspace:devspace@127.0.0.1:5432/devspace_test";
  const url = new URL(raw);
  const name = url.pathname.replace(/^\//, "");
  if (!name.endsWith("_test")) {
    url.pathname = "/devspace_test";
  }
  return url.toString();
}

const TEST_DB = testDatabaseUrl();
process.env.DATABASE_URL = TEST_DB;

type Json = Record<string, unknown>;

let base = "";
let pool: pg.Pool;
let closeApp: () => Promise<void>;
let githubUrl = "";
let githubState: {
  emails: { email: string; verified: boolean }[];
  userId: number;
} = { emails: [], userId: 42 };

function cookieFrom(response: Response): string {
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  const session = cookies.find((value) => value.startsWith("better-auth.session_token="));
  return session ? session.split(";")[0] : "";
}

function allCookies(response: Response): string {
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  return cookies.map((value) => value.split(";")[0]).join("; ");
}

async function finishGithub(start: { response: Response }) {
  const authorize = start.response.headers.get("location")!;
  const back = await fetch(authorize, { redirect: "manual" });
  const callback = back.headers.get("location")!;
  return fetch(callback, { redirect: "manual", headers: { cookie: allCookies(start.response) } });
}

async function api(path: string, options: { method?: string; cookie?: string; body?: unknown; redirect?: RequestRedirect } = {}) {
  const response = await fetch(`${base}${path}`, {
    method: options.method ?? "GET",
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.cookie ? { cookie: options.cookie } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    redirect: options.redirect ?? "manual",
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

async function resetDb() {
  const admin = new pg.Pool({ connectionString: "postgres://devspace:devspace@127.0.0.1:5432/postgres" });
  const dbName = new URL(TEST_DB).pathname.replace(/^\//, "");
  if (!/^[a-z0-9_]+_test$/.test(dbName)) throw new Error("refusing to reset a non-test database");
  await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`, [dbName]);
  await admin.query(`DROP DATABASE IF EXISTS ${dbName}`);
  await admin.query(`CREATE DATABASE ${dbName} OWNER devspace`);
  await admin.end();
  await migrate(TEST_DB);
}

async function createOwner() {
  const { hashPassword } = await import("better-auth/crypto");
  const userId = "usr_owner";
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, "regionId", "isOwner", "devboxEnabled")
     VALUES ($1,'Owner','owner@devspace.test',TRUE,'owner','roushdy',TRUE,TRUE)`,
    [userId],
  );
  await pool.query(`INSERT INTO user_emails (id, user_id, email, is_primary) VALUES ('eml_owner',$1,'owner@devspace.test',TRUE)`, [userId]);
  await pool.query(
    `INSERT INTO account (id, "accountId", "providerId", "userId", password) VALUES ('acc_owner',$1,'credential',$1,$2)`,
    [userId, await hashPassword("owner-password")],
  );
  await pool.query(`INSERT INTO user_auth_methods (user_id, provider_id, enabled) VALUES ($1,'password',TRUE), ($1,'github',TRUE)`, [userId]);
}

async function startFakeGithub() {
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/login/oauth/authorize") {
      const redirect = url.searchParams.get("redirect_uri") ?? "";
      const state = url.searchParams.get("state") ?? "";
      res.writeHead(302, { Location: `${redirect}?code=fake-code&state=${encodeURIComponent(state)}` });
      res.end();
      return;
    }
    if (url.pathname === "/login/oauth/access_token") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ access_token: "gho_fake", token_type: "bearer" }));
      return;
    }
    if (url.pathname === "/user") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: githubState.userId, login: "fake" }));
      return;
    }
    if (url.pathname === "/user/emails") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(githubState.emails));
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("fake github failed");
  githubUrl = `http://127.0.0.1:${address.port}`;
  process.env.GITHUB_AUTHORIZE_URL = `${githubUrl}/login/oauth/authorize`;
  process.env.GITHUB_TOKEN_URL = `${githubUrl}/login/oauth/access_token`;
  process.env.GITHUB_API_URL = githubUrl;
  return () => new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
}

before(async () => {
  await resetDb();
  pool = new pg.Pool({ connectionString: TEST_DB });
  await createOwner();
  const closeGithub = await startFakeGithub();
  const { buildApp } = await import("./app.js");
  const built = await buildApp({ pool });
  await built.app.listen({ port: 3011, host: "127.0.0.1" });
  base = "http://127.0.0.1:3011";
  process.env.BETTER_AUTH_URL = base;
  closeApp = async () => {
    await built.app.close();
    await closeGithub();
    await pool.end();
  };
});

after(async () => {
  await closeApp?.();
});

async function ownerCookie() {
  const signed = await signIn("owner@devspace.test", "owner-password");
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  assert.ok(signed.cookie);
  return signed.cookie;
}

async function createUser(cookie: string, body: Json) {
  const created = await api("/v1/admin/users", { method: "POST", cookie, body });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  return created.json as {
    user: { id: string; emails: { id: string; email: string }[] };
    setupUrl: string | null;
  };
}

async function setupPassword(setupUrl: string, password: string) {
  const token = setupUrl.split("/").pop();
  const result = await api(`/v1/setup/${token}`, { method: "POST", body: { password } });
  assert.equal(result.status, 200, JSON.stringify(result.json));
}

test("public sign-up is disabled and unknown emails do not leak", async () => {
  const signup = await api("/api/auth/sign-up/email", {
    method: "POST",
    body: { email: "new@example.com", password: "password123", name: "New" },
  });
  assert.equal(signup.status, 403);
  const missing = await signIn("nobody@devspace.test", "wrong-password");
  const wrong = await signIn("owner@devspace.test", "wrong-password");
  assert.equal(missing.status, 401);
  assert.equal(wrong.status, 401);
  assert.deepEqual(missing.json, wrong.json);
});

test("owner creates a user with a setup link and several emails", async () => {
  const cookie = await ownerCookie();
  const created = await createUser(cookie, {
    name: "Amina",
    emails: ["amina@devspace.test", "amina.work@devspace.test"],
    regionId: "roushdy",
    allowPassword: true,
    allowGithub: true,
  });
  assert.ok(created.user.id.startsWith("usr_"));
  assert.ok(created.setupUrl);
  await setupPassword(created.setupUrl!, "amina-password");
  const secondary = await signIn("amina.work@devspace.test", "amina-password");
  assert.equal(secondary.status, 200);
  const duplicate = await api("/v1/admin/users", {
    method: "POST",
    cookie,
    body: { emails: ["amina@devspace.test"], regionId: "roushdy" },
  });
  assert.equal(duplicate.status, 409);
});

test("GitHub sign-in matches verified registered email and never creates a user", async () => {
  const cookie = await ownerCookie();
  const created = await createUser(cookie, {
    name: "GitHub User",
    emails: ["gh-user@devspace.test"],
    regionId: "roushdy",
    allowPassword: true,
    allowGithub: true,
  });
  const before = await pool.query(`SELECT COUNT(*)::int AS n FROM "user"`);

  githubState = { userId: 7, emails: [{ email: "gh-user@devspace.test", verified: true }] };
  const start = await api("/v1/auth/github/start");
  assert.equal(start.status, 302);
  const signed = await finishGithub(start);
  assert.equal(signed.status, 200);
  assert.ok(cookieFrom(signed));

  githubState = { userId: 8, emails: [{ email: "gh-user@devspace.test", verified: false }] };
  const unverifiedStart = await api("/v1/auth/github/start");
  const unverified = await finishGithub(unverifiedStart);
  assert.equal(unverified.status, 401);

  githubState = { userId: 9, emails: [{ email: "other@devspace.test", verified: true }] };
  const mismatchStart = await api("/v1/auth/github/start");
  const mismatch = await finishGithub(mismatchStart);
  assert.equal(mismatch.status, 401);

  await api(`/v1/admin/users/${created.user.id}/sign-in-methods`, {
    method: "PUT",
    cookie,
    body: { password: true, github: false },
  });
  githubState = { userId: 7, emails: [{ email: "gh-user@devspace.test", verified: true }] };
  const deniedStart = await api("/v1/auth/github/start");
  const denied = await finishGithub(deniedStart);
  assert.equal(denied.status, 401);

  const afterCount = await pool.query(`SELECT COUNT(*)::int AS n FROM "user"`);
  assert.equal(afterCount.rows[0].n, before.rows[0].n);
});

test("2FA is required after password and GitHub, with recovery codes and admin reset", async () => {
  const cookie = await ownerCookie();
  const created = await createUser(cookie, {
    name: "Two Factor",
    emails: ["twofa@devspace.test"],
    regionId: "roushdy",
    allowPassword: true,
    allowGithub: true,
    twoFactorEnforced: true,
  });
  await setupPassword(created.setupUrl!, "twofa-password");

  const first = await signIn("twofa@devspace.test", "twofa-password");
  assert.equal(first.status, 200);
  assert.equal(first.json?.twoFactorSetupRequired, true);
  const blocked = await api("/v1/tokens", { method: "POST", cookie: first.cookie, body: { name: "x" } });
  assert.equal(blocked.status, 403);

  const setup = await api("/v1/2fa/setup", { method: "POST", cookie: first.cookie });
  assert.equal(setup.status, 200);
  const secret = String(setup.json?.secret);
  const confirm = await api("/v1/2fa/confirm", { method: "POST", cookie: first.cookie, body: { code: totpAt(secret) } });
  assert.equal(confirm.status, 200);
  const recovery = (confirm.json?.recoveryCodes as string[])[0];
  assert.ok(recovery);

  const challenged = await signIn("twofa@devspace.test", "twofa-password");
  assert.equal(challenged.json?.twoFactorRequired, true);
  assert.equal(challenged.cookie, "");
  const meBefore = await api("/v1/me", { cookie: challenged.cookie });
  assert.equal(meBefore.status, 401);
  const verified = await api("/v1/auth/2fa/verify", {
    method: "POST",
    body: { challengeToken: challenged.json?.challengeToken, code: totpAt(secret) },
  });
  assert.equal(verified.status, 200);
  assert.ok(verified.cookie);

  githubState = { userId: 11, emails: [{ email: "twofa@devspace.test", verified: true }] };
  const start = await api("/v1/auth/github/start");
  const github = await finishGithub(start);
  const githubJson = (await github.json()) as Json;
  assert.equal(githubJson.twoFactorRequired, true);
  assert.equal(cookieFrom(github), "");
  const recovered = await api("/v1/auth/2fa/verify", {
    method: "POST",
    body: { challengeToken: githubJson.challengeToken, recoveryCode: recovery },
  });
  assert.equal(recovered.status, 200);

  const reset = await api(`/v1/admin/users/${created.user.id}/2fa-reset`, { method: "POST", cookie });
  assert.equal(reset.status, 200);
  const afterReset = await api("/v1/me", { cookie: verified.cookie });
  assert.equal(afterReset.status, 401);
});

test("region scoped admin cannot see or change another region", async () => {
  const owner = await ownerCookie();
  await pool.query(`INSERT INTO regions (id, name) VALUES ('cairo', 'Cairo') ON CONFLICT DO NOTHING`);
  const cairoUser = await createUser(owner, {
    name: "Cairo User",
    emails: ["cairo@devspace.test"],
    regionId: "cairo",
  });
  const role = await api("/v1/admin/roles", {
    method: "POST",
    cookie: owner,
    body: {
      name: "Roushdy administrator",
      permissions: [
        { permission: "users.view", regionId: "roushdy" },
        { permission: "users.create", regionId: "roushdy" },
        { permission: "users.edit", regionId: "roushdy" },
        { permission: "users.disable", regionId: "roushdy" },
        { permission: "users.2fa", regionId: "roushdy" },
        { permission: "users.setup_links", regionId: "roushdy" },
        { permission: "roles.view", regionId: "roushdy" },
        { permission: "roles.manage", regionId: "roushdy" },
        { permission: "roles.assign", regionId: "roushdy" },
        { permission: "devbox.view", regionId: "roushdy" },
        { permission: "devbox.manage", regionId: "roushdy" },
        { permission: "allowances.view", regionId: "roushdy" },
        { permission: "allowances.manage", regionId: "roushdy" },
        { permission: "usage.view", regionId: "roushdy" },
        { permission: "history.view", regionId: "roushdy" },
        { permission: "servers.view", regionId: "roushdy" },
        { permission: "servers.add", regionId: "roushdy" },
        { permission: "servers.remove", regionId: "roushdy" },
        { permission: "servers.health", regionId: "roushdy" },
      ],
    },
  });
  assert.equal(role.status, 200, JSON.stringify(role.json));
  const adminUser = await createUser(owner, {
    name: "Roushdy Admin",
    emails: ["roushdy-admin@devspace.test"],
    regionId: "roushdy",
  });
  await setupPassword(adminUser.setupUrl!, "roushdy-admin-pass");
  await api(`/v1/admin/users/${adminUser.user.id}/roles`, {
    method: "POST",
    cookie: owner,
    body: { roleId: (role.json as { role: { id: string } }).role.id },
  });
  const scoped = await signIn("roushdy-admin@devspace.test", "roushdy-admin-pass");
  assert.equal(scoped.status, 200);

  const list = await api("/v1/admin/users?q=cairo", { cookie: scoped.cookie });
  assert.equal(list.status, 200);
  assert.equal(((list.json?.users as unknown[]) ?? []).length, 0);

  const cairoId = cairoUser.user.id;
  const emailId = cairoUser.user.emails[0].id;
  const attempts: Array<[string, string, unknown?]> = [
    ["GET", `/v1/admin/users/${cairoId}`],
    ["PATCH", `/v1/admin/users/${cairoId}`, { name: "Nope" }],
    ["POST", `/v1/admin/users/${cairoId}/disable`, { disabled: true }],
    ["POST", `/v1/admin/users/${cairoId}/enable`],
    ["POST", `/v1/admin/users/${cairoId}/emails`, { email: "new-cairo@devspace.test" }],
    ["DELETE", `/v1/admin/users/${cairoId}/emails/${emailId}`],
    ["PUT", `/v1/admin/users/${cairoId}/sign-in-methods`, { password: true, github: false }],
    ["PUT", `/v1/admin/users/${cairoId}/2fa-policy`, { enforced: true }],
    ["POST", `/v1/admin/users/${cairoId}/2fa-reset`],
    ["POST", `/v1/admin/users/${cairoId}/setup-link`],
    ["PUT", `/v1/admin/users/${cairoId}/devbox`, { enabled: true, regionId: "cairo" }],
    ["PUT", `/v1/admin/users/${cairoId}/allowances`, { provider: "claude", meterId: "m", limitUnits: 10 }],
    ["POST", `/v1/admin/users/${cairoId}/roles`, { roleId: (role.json as { role: { id: string } }).role.id }],
    ["DELETE", `/v1/admin/users/${cairoId}/roles/${(role.json as { role: { id: string } }).role.id}`],
  ];
  for (const [method, path, body] of attempts) {
    const result = await api(path, { method, cookie: scoped.cookie, body });
    assert.equal(result.status, 404, `${method} ${path} should hide other-region users, got ${result.status}`);
  }

  const createdElsewhere = await api("/v1/admin/users", {
    method: "POST",
    cookie: scoped.cookie,
    body: { emails: ["nope@devspace.test"], regionId: "cairo" },
  });
  assert.equal(createdElsewhere.status, 403);

  const usage = await api("/v1/admin/usage", { cookie: scoped.cookie });
  assert.equal(usage.status, 200);
  assert.equal(((usage.json?.records as { user_id: string }[]) ?? []).some((row) => row.user_id === cairoId), false);

  const history = await api("/v1/admin/history?targetUserId=" + cairoId, { cookie: scoped.cookie });
  assert.equal(history.status, 200);
  assert.equal(((history.json?.actions as unknown[]) ?? []).length, 0);
});

test("nobody can grant a permission or region they do not hold", async () => {
  const owner = await ownerCookie();
  const role = await api("/v1/admin/roles", {
    method: "POST",
    cookie: owner,
    body: {
      name: "Roushdy role manager",
      permissions: [
        { permission: "roles.view", regionId: "roushdy" },
        { permission: "roles.manage", regionId: "roushdy" },
        { permission: "roles.assign", regionId: "roushdy" },
        { permission: "users.view", regionId: "roushdy" },
        { permission: "users.create", regionId: "roushdy" },
      ],
    },
  });
  const manager = await createUser(owner, {
    name: "Role Manager",
    emails: ["role-manager@devspace.test"],
    regionId: "roushdy",
  });
  await setupPassword(manager.setupUrl!, "role-manager-pass");
  await api(`/v1/admin/users/${manager.user.id}/roles`, {
    method: "POST",
    cookie: owner,
    body: { roleId: (role.json as { role: { id: string } }).role.id },
  });
  const cookie = (await signIn("role-manager@devspace.test", "role-manager-pass")).cookie;
  const tooMuch = await api("/v1/admin/roles", {
    method: "POST",
    cookie,
    body: {
      name: "Too much",
      permissions: [{ permission: "users.view", regionId: null }],
    },
  });
  assert.equal(tooMuch.status, 403);
  const otherRegion = await api("/v1/admin/roles", {
    method: "POST",
    cookie,
    body: {
      name: "Cairo peek",
      permissions: [{ permission: "users.view", regionId: "cairo" }],
    },
  });
  assert.equal(otherRegion.status, 403);
});

test("last owner is protected and ownership transfer needs a recent sign-in", async () => {
  const cookie = await ownerCookie();
  const disable = await api("/v1/admin/users/usr_owner/disable", { method: "POST", cookie, body: { disabled: true } });
  assert.equal(disable.status, 409);

  const successor = await createUser(cookie, {
    name: "Successor",
    emails: ["successor@devspace.test"],
    regionId: "roushdy",
  });
  await pool.query(`UPDATE session SET "createdAt" = now() - interval '1 hour' WHERE "userId" = 'usr_owner'`);
  const stale = await api("/v1/admin/owner/transfer", {
    method: "POST",
    cookie,
    body: { userId: successor.user.id, relinquish: true },
  });
  assert.equal(stale.status, 403);

  const fresh = await ownerCookie();
  const transferred = await api("/v1/admin/owner/transfer", {
    method: "POST",
    cookie: fresh,
    body: { userId: successor.user.id, relinquish: false },
  });
  assert.equal(transferred.status, 200);
  const owners = await pool.query(`SELECT COUNT(*)::int AS n FROM "user" WHERE "isOwner" = TRUE`);
  assert.equal(owners.rows[0].n, 2);

  const stranger = await createUser(fresh, {
    name: "Stranger",
    emails: ["stranger@devspace.test"],
    regionId: "roushdy",
  });
  await setupPassword(stranger.setupUrl!, "stranger-password");
  const strangerCookie = (await signIn("stranger@devspace.test", "stranger-password")).cookie;
  const hijack = await api("/v1/admin/owner/transfer", {
    method: "POST",
    cookie: strangerCookie,
    body: { userId: stranger.user.id },
  });
  assert.equal(hijack.status, 403);
});

test("disabled users lose sessions and tokens immediately", async () => {
  const cookie = await ownerCookie();
  const created = await createUser(cookie, {
    name: "Token User",
    emails: ["token-user@devspace.test"],
    regionId: "roushdy",
    devboxEnabled: true,
  });
  await setupPassword(created.setupUrl!, "token-user-pass");
  await api(`/v1/admin/users/${created.user.id}/devbox`, {
    method: "PUT",
    cookie,
    body: { enabled: true, regionId: "roushdy" },
  });
  const userCookie = (await signIn("token-user@devspace.test", "token-user-pass")).cookie;
  const minted = await api("/v1/tokens", { method: "POST", cookie: userCookie, body: { name: "t" } });
  assert.equal(minted.status, 200, JSON.stringify(minted.json));
  const secret = (minted.json as { token: { secret: string } }).token.secret;
  const before = await verifyDevspaceToken(pool, secret);
  assert.ok(before);

  const disabled = await api(`/v1/admin/users/${created.user.id}/disable`, {
    method: "POST",
    cookie,
    body: { disabled: true },
  });
  assert.equal(disabled.status, 200);
  const me = await api("/v1/me", { cookie: userCookie });
  assert.equal(me.status, 401);
  const after = await verifyDevspaceToken(pool, secret);
  assert.equal(after, null);
  const stored = await pool.query(`SELECT revoked_at FROM devspace_tokens WHERE token_hash = $1`, [hashToken(secret)]);
  assert.ok(stored.rows[0].revoked_at);
});

test("action history is append-only, filterable, and free of secrets", async () => {
  const cookie = await ownerCookie();
  const history = await api("/v1/admin/history?action=users.create", { cookie });
  assert.equal(history.status, 200);
  const actions = (history.json?.actions as { after_json: unknown; action: string }[]) ?? [];
  assert.ok(actions.length > 0);
  const dumped = JSON.stringify(history.json);
  assert.equal(dumped.includes("setupUrl"), false);
  assert.equal(dumped.includes("owner-password"), false);
  await assert.rejects(() => pool.query(`DELETE FROM admin_actions`));
});

test("unauthenticated token hash helper is gone", async () => {
  const gone = await api("/internal/token-hash-check?token=dsp_abc");
  assert.equal(gone.status, 404);
});

test("sign-in lockout trips after repeated failures", async () => {
  for (let i = 0; i < 5; i += 1) {
    const failed = await signIn("lockout@devspace.test", "bad-password");
    assert.equal(failed.status, 401);
  }
  const locked = await signIn("lockout@devspace.test", "bad-password");
  assert.equal(locked.status, 429);
});

test("owner can grant himself devbox access and read effective permissions", async () => {
  const cookie = await ownerCookie();
  const perms = await api("/v1/me/permissions", { cookie });
  assert.equal(perms.status, 200);
  assert.equal(perms.json?.isOwner, true);
  const devbox = await api("/v1/admin/users/usr_owner/devbox", {
    method: "PUT",
    cookie,
    body: { enabled: true, regionId: "roushdy" },
  });
  assert.equal(devbox.status, 200);
});

test("migration keeps a permanent user id", async () => {
  const id = newId("usr");
  assert.match(id, /^usr_/);
});

async function scopedAdmin(owner: string, email: string, permissions: { permission: string; regionId: string | null }[]) {
  const role = await api("/v1/admin/roles", {
    method: "POST",
    cookie: owner,
    body: { name: `role-${email}`, permissions },
  });
  assert.equal(role.status, 200, JSON.stringify(role.json));
  const adminUser = await createUser(owner, { name: email, emails: [email], regionId: "roushdy" });
  await setupPassword(adminUser.setupUrl!, "scoped-admin-pass");
  await api(`/v1/admin/users/${adminUser.user.id}/roles`, {
    method: "POST",
    cookie: owner,
    body: { roleId: (role.json as { role: { id: string } }).role.id },
  });
  const signed = await signIn(email, "scoped-admin-pass");
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  return { cookie: signed.cookie, roleId: (role.json as { role: { id: string } }).role.id, userId: adminUser.user.id };
}

test("regional admin cannot change the owner or a wider admin", async () => {
  const owner = await ownerCookie();
  await pool.query(`UPDATE "user" SET "regionId" = 'roushdy' WHERE id = 'usr_owner'`);
  const scoped = await scopedAdmin(owner, "takeover-admin@devspace.test", [
    { permission: "users.view", regionId: "roushdy" },
    { permission: "users.edit", regionId: "roushdy" },
    { permission: "users.disable", regionId: "roushdy" },
    { permission: "users.2fa", regionId: "roushdy" },
    { permission: "users.setup_links", regionId: "roushdy" },
    { permission: "devbox.manage", regionId: "roushdy" },
    { permission: "allowances.manage", regionId: "roushdy" },
    { permission: "roles.assign", regionId: "roushdy" },
    { permission: "roles.view", regionId: "roushdy" },
  ]);

  const ownerEmail = await pool.query(`SELECT id FROM user_emails WHERE user_id = 'usr_owner' AND is_primary = TRUE`);
  const attacks: Array<[string, string, unknown?]> = [
    ["POST", "/v1/admin/users/usr_owner/emails", { email: "attacker@devspace.test" }],
    ["DELETE", `/v1/admin/users/usr_owner/emails/${ownerEmail.rows[0].id}`],
    ["PUT", "/v1/admin/users/usr_owner/sign-in-methods", { password: true, github: true }],
    ["PUT", "/v1/admin/users/usr_owner/2fa-policy", { enforced: false }],
    ["POST", "/v1/admin/users/usr_owner/2fa-reset"],
    ["POST", "/v1/admin/users/usr_owner/setup-link"],
    ["PUT", "/v1/admin/users/usr_owner/devbox", { enabled: false }],
    ["PUT", "/v1/admin/users/usr_owner/allowances", { provider: "claude", meterId: "m", limitUnits: 1 }],
    ["PATCH", "/v1/admin/users/usr_owner", { name: "Hacked" }],
    ["POST", "/v1/admin/users/usr_owner/disable", { disabled: true }],
  ];
  for (const [method, path, body] of attacks) {
    const result = await api(path, { method, cookie: scoped.cookie, body });
    assert.equal(result.status, 403, `${method} ${path} should refuse owner takeover, got ${result.status} ${JSON.stringify(result.json)}`);
  }

  const wider = await createUser(owner, {
    name: "Wider",
    emails: ["wider-admin@devspace.test"],
    regionId: "roushdy",
  });
  await api(`/v1/admin/users/${wider.user.id}/roles`, {
    method: "POST",
    cookie: owner,
    body: { roleId: "role_administrator" },
  });
  const widerReset = await api(`/v1/admin/users/${wider.user.id}/2fa-reset`, { method: "POST", cookie: scoped.cookie });
  assert.equal(widerReset.status, 403);
  const widerLink = await api(`/v1/admin/users/${wider.user.id}/setup-link`, { method: "POST", cookie: scoped.cookie });
  assert.equal(widerLink.status, 403);
});

test("regional role manager cannot see or change another region's roles", async () => {
  const owner = await ownerCookie();
  await pool.query(`INSERT INTO regions (id, name) VALUES ('cairo', 'Cairo') ON CONFLICT DO NOTHING`);
  const cairoRole = await api("/v1/admin/roles", {
    method: "POST",
    cookie: owner,
    body: { name: "Cairo only", permissions: [{ permission: "users.view", regionId: "cairo" }] },
  });
  assert.equal(cairoRole.status, 200);
  const cairoRoleId = (cairoRole.json as { role: { id: string } }).role.id;
  const scoped = await scopedAdmin(owner, "role-scope-admin@devspace.test", [
    { permission: "roles.view", regionId: "roushdy" },
    { permission: "roles.manage", regionId: "roushdy" },
    { permission: "roles.assign", regionId: "roushdy" },
    { permission: "users.view", regionId: "roushdy" },
  ]);
  const list = await api("/v1/admin/roles", { cookie: scoped.cookie });
  assert.equal(list.status, 200);
  const names = ((list.json?.roles as { id: string; name: string }[]) ?? []).map((role) => role.name);
  assert.equal(names.includes("Cairo only"), false);
  assert.equal(names.includes("Administrator"), false);
  const get = await api(`/v1/admin/roles/${cairoRoleId}`, { cookie: scoped.cookie });
  assert.equal(get.status, 404);
  const patch = await api(`/v1/admin/roles/${cairoRoleId}`, { method: "PATCH", cookie: scoped.cookie, body: { name: "Nope" } });
  assert.equal(patch.status, 404);
  const perms = await api(`/v1/admin/roles/${cairoRoleId}/permissions`, {
    method: "PUT",
    cookie: scoped.cookie,
    body: { permissions: [{ permission: "users.view", regionId: "roushdy" }] },
  });
  assert.equal(perms.status, 404);
  const del = await api(`/v1/admin/roles/${cairoRoleId}`, { method: "DELETE", cookie: scoped.cookie });
  assert.equal(del.status, 404);

  const roushdyUser = await createUser(owner, {
    name: "Roushdy User",
    emails: ["roushdy-role-user@devspace.test"],
    regionId: "roushdy",
  });
  const unassign = await api(`/v1/admin/users/${roushdyUser.user.id}/roles/${cairoRoleId}`, {
    method: "DELETE",
    cookie: scoped.cookie,
  });
  assert.equal(unassign.status, 404);

  await api(`/v1/admin/users/${roushdyUser.user.id}/roles`, {
    method: "POST",
    cookie: owner,
    body: { roleId: "role_administrator" },
  });
  const viewed = await api(`/v1/admin/users/${roushdyUser.user.id}`, { cookie: scoped.cookie });
  assert.equal(viewed.status, 200);
  const roleNames = ((viewed.json?.user as { roles?: { name: string }[] })?.roles ?? []).map((role) => role.name);
  assert.equal(roleNames.includes("Administrator"), false);
});

test("2FA guesses are limited per user across new challenges", async () => {
  const owner = await ownerCookie();
  const created = await createUser(owner, {
    name: "Guess 2FA",
    emails: ["guess-2fa@devspace.test"],
    regionId: "roushdy",
    twoFactorEnforced: true,
  });
  await setupPassword(created.setupUrl!, "guess-2fa-pass");
  const first = await signIn("guess-2fa@devspace.test", "guess-2fa-pass");
  const setup = await api("/v1/2fa/setup", { method: "POST", cookie: first.cookie });
  const secret = String(setup.json?.secret);
  await api("/v1/2fa/confirm", { method: "POST", cookie: first.cookie, body: { code: totpAt(secret) } });

  let lastStatus = 0;
  for (let i = 0; i < 12; i += 1) {
    const challenged = await signIn("guess-2fa@devspace.test", "guess-2fa-pass");
    const verify = await api("/v1/auth/2fa/verify", {
      method: "POST",
      body: { challengeToken: challenged.json?.challengeToken, code: "000000" },
    });
    lastStatus = verify.status;
    if (verify.status === 429) break;
  }
  assert.equal(lastStatus, 429);
});

test("replacing confirmed 2FA requires the current factor", async () => {
  const owner = await ownerCookie();
  const created = await createUser(owner, {
    name: "Replace 2FA",
    emails: ["replace-2fa@devspace.test"],
    regionId: "roushdy",
  });
  await setupPassword(created.setupUrl!, "replace-2fa-pass");
  const signed = await signIn("replace-2fa@devspace.test", "replace-2fa-pass");
  const setup = await api("/v1/2fa/setup", { method: "POST", cookie: signed.cookie });
  const secret = String(setup.json?.secret);
  await api("/v1/2fa/confirm", { method: "POST", cookie: signed.cookie, body: { code: totpAt(secret) } });
  const again = await signIn("replace-2fa@devspace.test", "replace-2fa-pass");
  const verified = await api("/v1/auth/2fa/verify", {
    method: "POST",
    body: { challengeToken: again.json?.challengeToken, code: totpAt(secret) },
  });
  const replace = await api("/v1/2fa/setup", { method: "POST", cookie: verified.cookie });
  assert.equal(replace.status, 403);
  const withCode = await api("/v1/2fa/setup", { method: "POST", cookie: verified.cookie, body: { code: totpAt(secret) } });
  assert.equal(withCode.status, 200);
  const stillOld = await signIn("replace-2fa@devspace.test", "replace-2fa-pass");
  const oldWorks = await api("/v1/auth/2fa/verify", {
    method: "POST",
    body: { challengeToken: stillOld.json?.challengeToken, code: totpAt(secret) },
  });
  assert.equal(oldWorks.status, 200, "the current factor must keep working until the replacement is confirmed");
  const newSecret = String(withCode.json?.secret);
  const confirmed = await api("/v1/2fa/confirm", {
    method: "POST",
    cookie: verified.cookie,
    body: { code: totpAt(newSecret) },
  });
  assert.equal(confirmed.status, 200);
  const after = await signIn("replace-2fa@devspace.test", "replace-2fa-pass");
  const oldFails = await api("/v1/auth/2fa/verify", {
    method: "POST",
    body: { challengeToken: after.json?.challengeToken, code: totpAt(secret) },
  });
  assert.equal(oldFails.status, 401);
  const next = await signIn("replace-2fa@devspace.test", "replace-2fa-pass");
  const newWorks = await api("/v1/auth/2fa/verify", {
    method: "POST",
    body: { challengeToken: next.json?.challengeToken, code: totpAt(newSecret) },
  });
  assert.equal(newWorks.status, 200);
});

test("a recovery code used to replace 2FA cannot be reused", async () => {
  const owner = await ownerCookie();
  const created = await createUser(owner, {
    name: "Recovery Replace",
    emails: ["recovery-replace@devspace.test"],
    regionId: "roushdy",
  });
  await setupPassword(created.setupUrl!, "recovery-replace-pass");
  const signed = await signIn("recovery-replace@devspace.test", "recovery-replace-pass");
  const setup = await api("/v1/2fa/setup", { method: "POST", cookie: signed.cookie });
  const secret = String(setup.json?.secret);
  const confirm = await api("/v1/2fa/confirm", { method: "POST", cookie: signed.cookie, body: { code: totpAt(secret) } });
  const recovery = (confirm.json?.recoveryCodes as string[])[0];
  const again = await signIn("recovery-replace@devspace.test", "recovery-replace-pass");
  const verified = await api("/v1/auth/2fa/verify", {
    method: "POST",
    body: { challengeToken: again.json?.challengeToken, code: totpAt(secret) },
  });
  const replace = await api("/v1/2fa/setup", {
    method: "POST",
    cookie: verified.cookie,
    body: { recoveryCode: recovery },
  });
  assert.equal(replace.status, 200);
  const challenged = await signIn("recovery-replace@devspace.test", "recovery-replace-pass");
  const reused = await api("/v1/auth/2fa/verify", {
    method: "POST",
    body: { challengeToken: challenged.json?.challengeToken, recoveryCode: recovery },
  });
  assert.equal(reused.status, 401);
});

test("GitHub callback requires the browser that started sign-in", async () => {
  const owner = await ownerCookie();
  await createUser(owner, {
    name: "GitHub State",
    emails: ["gh-state@devspace.test"],
    regionId: "roushdy",
    allowPassword: true,
    allowGithub: true,
  });
  githubState = { userId: 21, emails: [{ email: "gh-state@devspace.test", verified: true }] };
  const start = await api("/v1/auth/github/start");
  const authorize = start.response.headers.get("location")!;
  const back = await fetch(authorize, { redirect: "manual" });
  const callback = back.headers.get("location")!;
  const stolen = await fetch(callback, { redirect: "manual" });
  assert.equal(stolen.status, 401);
  const restart = await api("/v1/auth/github/start");
  const signed = await finishGithub(restart);
  assert.equal(signed.status, 200);
});

test("role writes are atomic, empty roles stay owner-only, and transfer history is recorded", async () => {
  const owner = await ownerCookie();
  const created = await api("/v1/admin/roles", {
    method: "POST",
    cookie: owner,
    body: {
      name: "Atomic role",
      permissions: [
        { permission: "users.view", regionId: "roushdy" },
        { permission: "users.view", regionId: "roushdy" },
      ],
    },
  });
  assert.equal(created.status, 500);
  const leftover = await pool.query(`SELECT id FROM roles WHERE name = 'Atomic role'`);
  assert.equal(leftover.rowCount, 0);

  const role = await api("/v1/admin/roles", {
    method: "POST",
    cookie: owner,
    body: { name: "Replace me", permissions: [{ permission: "users.view", regionId: "roushdy" }] },
  });
  assert.equal(role.status, 200, JSON.stringify(role.json));
  const roleId = (role.json as { role: { id: string } }).role.id;
  const replaced = await api(`/v1/admin/roles/${roleId}/permissions`, {
    method: "PUT",
    cookie: owner,
    body: {
      permissions: [
        { permission: "roles.view", regionId: "roushdy" },
        { permission: "roles.view", regionId: "roushdy" },
      ],
    },
  });
  assert.equal(replaced.status, 500);
  const kept = await pool.query(`SELECT permission FROM role_permissions WHERE role_id = $1`, [roleId]);
  assert.deepEqual(
    kept.rows.map((row) => row.permission),
    ["users.view"],
  );

  const empty = await api("/v1/admin/roles", {
    method: "POST",
    cookie: owner,
    body: { name: "Empty role", permissions: [] },
  });
  assert.equal(empty.status, 200, JSON.stringify(empty.json));
  const emptyId = (empty.json as { role: { id: string } }).role.id;
  const manager = await scopedAdmin(owner, "empty-role-manager@devspace.test", [
    { permission: "roles.view", regionId: "roushdy" },
    { permission: "roles.manage", regionId: "roushdy" },
    { permission: "roles.assign", regionId: "roushdy" },
    { permission: "users.view", regionId: "roushdy" },
  ]);
  const list = await api("/v1/admin/roles", { cookie: manager.cookie });
  const names = ((list.json?.roles as { name: string }[]) ?? []).map((row) => row.name);
  assert.equal(names.includes("Empty role"), false);
  const hidden = await api(`/v1/admin/roles/${emptyId}`, { cookie: manager.cookie });
  assert.equal(hidden.status, 404);
  const target = await createUser(owner, {
    name: "Empty Role Target",
    emails: ["empty-role-target@devspace.test"],
    regionId: "roushdy",
  });
  const assigned = await api(`/v1/admin/users/${target.user.id}/roles`, {
    method: "POST",
    cookie: manager.cookie,
    body: { roleId: emptyId },
  });
  assert.equal(assigned.status, 404);

  const successor = await createUser(owner, {
    name: "History Successor",
    emails: ["history-successor@devspace.test"],
    regionId: "roushdy",
  });
  const fresh = await ownerCookie();
  const transferred = await api("/v1/admin/owner/transfer", {
    method: "POST",
    cookie: fresh,
    body: { userId: successor.user.id, relinquish: false },
  });
  assert.equal(transferred.status, 200);
  const history = await pool.query(
    `SELECT action, target_user_id FROM admin_actions WHERE action = 'owner.transfer' AND target_user_id = $1`,
    [successor.user.id],
  );
  assert.equal(history.rowCount, 1);
});

test("simultaneous password guesses cannot pass the lockout", async () => {
  const owner = await ownerCookie();
  const created = await createUser(owner, {
    name: "Burst Password",
    emails: ["burst-password@devspace.test"],
    regionId: "roushdy",
  });
  await setupPassword(created.setupUrl!, "burst-password-pass");
  const results = await Promise.all(Array.from({ length: 20 }, () => signIn("burst-password@devspace.test", "wrong-password")));
  const unauthorized = results.filter((result) => result.status === 401).length;
  const locked = results.filter((result) => result.status === 429 || result.status === 503).length;
  assert.equal(unauthorized + locked, 20);
  assert.ok(unauthorized <= 5, `expected at most 5 password guesses, got ${unauthorized}`);
  assert.ok(locked >= 15, `expected the extra guesses to be locked, got ${locked} locks`);
  const after = await signIn("burst-password@devspace.test", "burst-password-pass");
  assert.equal(after.status, 429);
});

test("simultaneous 2FA and recovery guesses cannot pass the lockout", async () => {
  const owner = await ownerCookie();
  const created = await createUser(owner, {
    name: "Burst 2FA",
    emails: ["burst-2fa@devspace.test"],
    regionId: "roushdy",
    twoFactorEnforced: true,
  });
  await setupPassword(created.setupUrl!, "burst-2fa-pass");
  const first = await signIn("burst-2fa@devspace.test", "burst-2fa-pass");
  const setup = await api("/v1/2fa/setup", { method: "POST", cookie: first.cookie });
  const secret = String(setup.json?.secret);
  await api("/v1/2fa/confirm", { method: "POST", cookie: first.cookie, body: { code: totpAt(secret) } });

  const challenged = await signIn("burst-2fa@devspace.test", "burst-2fa-pass");
  const totpGuesses = await Promise.all(
    Array.from({ length: 20 }, () =>
      api("/v1/auth/2fa/verify", {
        method: "POST",
        body: { challengeToken: challenged.json?.challengeToken, code: "000000" },
      }),
    ),
  );
  const totpRejected = totpGuesses.filter((result) => result.status === 401).length;
  const totpLocked = totpGuesses.filter((result) => result.status === 429 || result.status === 503).length;
  assert.equal(totpRejected + totpLocked, 20);
  assert.ok(totpRejected <= 5, `expected at most 5 TOTP guesses, got ${totpRejected}`);
  assert.ok(totpLocked >= 1);

  const recoveryUser = await createUser(owner, {
    name: "Burst Recovery",
    emails: ["burst-recovery@devspace.test"],
    regionId: "roushdy",
    twoFactorEnforced: true,
  });
  await setupPassword(recoveryUser.setupUrl!, "burst-recovery-pass");
  const recoveryFirst = await signIn("burst-recovery@devspace.test", "burst-recovery-pass");
  const recoverySetup = await api("/v1/2fa/setup", { method: "POST", cookie: recoveryFirst.cookie });
  await api("/v1/2fa/confirm", {
    method: "POST",
    cookie: recoveryFirst.cookie,
    body: { code: totpAt(String(recoverySetup.json?.secret)) },
  });
  const recoveryChallenge = await signIn("burst-recovery@devspace.test", "burst-recovery-pass");
  const recoveryGuesses = await Promise.all(
    Array.from({ length: 20 }, () =>
      api("/v1/auth/2fa/verify", {
        method: "POST",
        body: { challengeToken: recoveryChallenge.json?.challengeToken, recoveryCode: "NOT-A-REAL-CODE" },
      }),
    ),
  );
  const recoveryRejected = recoveryGuesses.filter((result) => result.status === 401).length;
  const recoveryLocked = recoveryGuesses.filter((result) => result.status === 429 || result.status === 503).length;
  assert.equal(recoveryRejected + recoveryLocked, 20);
  assert.ok(recoveryRejected <= 5, `expected at most 5 recovery guesses, got ${recoveryRejected}`);
  assert.ok(recoveryLocked >= 1);
});

test("simultaneous setup-link guesses cannot pass the lockout", async () => {
  const token = "burst-setup-token-not-real";
  const results = await Promise.all(
    Array.from({ length: 20 }, () => api(`/v1/setup/${token}`, { method: "POST", body: { password: "password12" } })),
  );
  const rejected = results.filter((result) => result.status === 400).length;
  const locked = results.filter((result) => result.status === 429 || result.status === 503).length;
  assert.equal(rejected + locked, 20);
  assert.ok(rejected <= 8, `expected at most 8 setup-link guesses, got ${rejected}`);
  assert.ok(locked >= 12, `expected the extra setup guesses to be locked, got ${locked}`);
});

test("sign-in flood keeps database connections bounded", async () => {
  const owner = await ownerCookie();
  const victim = await createUser(owner, {
    name: "Flood Victim",
    emails: ["flood-victim@devspace.test"],
    regionId: "roushdy",
  });
  await setupPassword(victim.setupUrl!, "flood-victim-pass");
  const other = await createUser(owner, {
    name: "Flood Other",
    emails: ["flood-other@devspace.test"],
    regionId: "roushdy",
  });
  await setupPassword(other.setupUrl!, "flood-other-pass");

  const connectionCount = async () => {
    const result = await pool.query(
      `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()`,
    );
    return result.rows[0].n as number;
  };
  const before = await connectionCount();
  let peak = before;
  const monitor = setInterval(() => {
    void connectionCount().then((n) => {
      if (n > peak) peak = n;
    });
  }, 15);

  const flood = Promise.all(Array.from({ length: 120 }, () => signIn("flood-victim@devspace.test", "wrong-password")));
  await new Promise((resolve) => setTimeout(resolve, 40));
  const otherDuringFlood = await signIn("flood-other@devspace.test", "flood-other-pass");
  const results = await flood;
  clearInterval(monitor);
  peak = Math.max(peak, await connectionCount());

  const statuses = results.map((result) => result.status);
  const serverErrors = statuses.filter((status) => status >= 500 && status !== 503).length;
  const rejected = statuses.filter((status) => status === 429 || status === 503).length;
  assert.equal(serverErrors, 0, `flood produced ${serverErrors} HTTP 500s: ${JSON.stringify(statuses)}`);
  assert.ok(rejected >= 1, `expected extra guesses to get 429 or 503, statuses ${JSON.stringify(statuses)}`);
  assert.equal(otherDuringFlood.status, 200, JSON.stringify(otherDuringFlood.json));
  assert.ok(peak <= before + 12, `connections peaked at ${peak} from ${before}; flood must not open a connection per guess`);
});

test("correct password is not counted as a failure and guesses still lock", async () => {
  const owner = await ownerCookie();
  const created = await createUser(owner, {
    name: "Correct Burst",
    emails: ["correct-burst@devspace.test"],
    regionId: "roushdy",
  });
  await setupPassword(created.setupUrl!, "correct-burst-pass");
  const results = await Promise.all(Array.from({ length: 5 }, () => signIn("correct-burst@devspace.test", "correct-burst-pass")));
  assert.equal(
    results.every((result) => result.status === 200),
    true,
    `correct passwords must all succeed, got ${results.map((result) => result.status).join(",")}`,
  );

  const lockedUser = await createUser(owner, {
    name: "Hash Lock",
    emails: ["hash-lock@devspace.test"],
    regionId: "roushdy",
  });
  await setupPassword(lockedUser.setupUrl!, "hash-lock-pass");
  const guesses = Promise.all(Array.from({ length: 20 }, () => signIn("hash-lock@devspace.test", "wrong-password")));
  let longestHoldMs = 0;
  let heldSince = 0;
  const started = Date.now();
  while (Date.now() - started < 400) {
    const held = await pool.query(
      `SELECT count(*)::int AS n
       FROM pg_stat_activity
       WHERE datname = current_database()
         AND pid <> pg_backend_pid()
         AND (
           state = 'idle in transaction'
           OR pid IN (SELECT pid FROM pg_locks WHERE locktype = 'advisory')
         )`,
    );
    if ((held.rows[0].n as number) > 0) {
      if (!heldSince) heldSince = Date.now();
      longestHoldMs = Math.max(longestHoldMs, Date.now() - heldSince);
    } else {
      heldSince = 0;
    }
  }
  const guessResults = await guesses;
  const unauthorized = guessResults.filter((result) => result.status === 401).length;
  assert.ok(unauthorized <= 5, `expected at most 5 password guesses, got ${unauthorized}`);
  assert.ok(longestHoldMs < 80, `password hashing held a database lock or open transaction for ${longestHoldMs} ms`);
});

test("role assign and unassign roll back when history cannot be written", async () => {
  const owner = await ownerCookie();
  const role = await api("/v1/admin/roles", {
    method: "POST",
    cookie: owner,
    body: { name: "Txn assign", permissions: [{ permission: "users.view", regionId: "roushdy" }] },
  });
  assert.equal(role.status, 200, JSON.stringify(role.json));
  const roleId = (role.json as { role: { id: string } }).role.id;
  const target = await createUser(owner, {
    name: "Txn Target",
    emails: ["txn-target@devspace.test"],
    regionId: "roushdy",
  });
  await pool.query(`
    CREATE OR REPLACE FUNCTION fail_role_history() RETURNS trigger AS $$
    BEGIN
      IF NEW.action IN ('roles.assign', 'roles.unassign') THEN
        RAISE EXCEPTION 'history blocked';
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
  `);
  await pool.query(`DROP TRIGGER IF EXISTS fail_role_history ON admin_actions`);
  await pool.query(`
    CREATE TRIGGER fail_role_history
    BEFORE INSERT ON admin_actions
    FOR EACH ROW EXECUTE FUNCTION fail_role_history()
  `);
  try {
    const assigned = await api(`/v1/admin/users/${target.user.id}/roles`, {
      method: "POST",
      cookie: owner,
      body: { roleId },
    });
    assert.equal(assigned.status, 500);
    const held = await pool.query(`SELECT 1 FROM user_roles WHERE user_id = $1 AND role_id = $2`, [target.user.id, roleId]);
    assert.equal(held.rowCount, 0, "role assign must roll back when history insert fails");

    await pool.query(`DROP TRIGGER IF EXISTS fail_role_history ON admin_actions`);
    const okAssign = await api(`/v1/admin/users/${target.user.id}/roles`, {
      method: "POST",
      cookie: owner,
      body: { roleId },
    });
    assert.equal(okAssign.status, 200, JSON.stringify(okAssign.json));
    await pool.query(`
      CREATE TRIGGER fail_role_history
      BEFORE INSERT ON admin_actions
      FOR EACH ROW EXECUTE FUNCTION fail_role_history()
    `);
    const unassigned = await api(`/v1/admin/users/${target.user.id}/roles/${roleId}`, {
      method: "DELETE",
      cookie: owner,
    });
    assert.equal(unassigned.status, 500);
    const stillHeld = await pool.query(`SELECT 1 FROM user_roles WHERE user_id = $1 AND role_id = $2`, [target.user.id, roleId]);
    assert.equal(stillHeld.rowCount, 1, "role unassign must roll back when history insert fails");
  } finally {
    await pool.query(`DROP TRIGGER IF EXISTS fail_role_history ON admin_actions`);
    await pool.query(`DROP FUNCTION IF EXISTS fail_role_history()`);
  }
});

test("Better Auth passthrough exposes only needed endpoints", async () => {
  const paths = [
    "/api/auth/sign-up/email",
    "/api/auth/sign-up/email/",
    "/api/auth/change-password",
    "/api/auth/update-user",
    "/api/auth/change-email",
    "/api/auth/delete-user",
    "/api/auth/request-password-reset",
    "/api/auth/reset-password",
    "/api/auth/ok",
    "/api/auth/list-sessions",
    "/api/auth/revoke-session",
    "/api/auth/revoke-sessions",
    "/api/auth/./change-password",
    "/api/auth/get-session/../change-password",
  ];
  for (const path of paths) {
    const result = await api(path, { method: "POST", body: { email: "x@example.com", password: "password123" } });
    assert.ok(result.status === 403 || result.status === 404, `${path} should not be forwarded, got ${result.status}`);
  }
  const encoded = await api("/api/auth/sign-up%2Femail", {
    method: "POST",
    body: { email: "encoded@example.com", password: "password123", name: "Encoded" },
  });
  assert.ok(encoded.status === 403 || encoded.status === 404);
  const users = await pool.query(`SELECT 1 FROM user_emails WHERE email = 'encoded@example.com'`);
  assert.equal(users.rowCount, 0);
  const session = await api("/api/auth/get-session");
  assert.equal(session.status, 200);
});
