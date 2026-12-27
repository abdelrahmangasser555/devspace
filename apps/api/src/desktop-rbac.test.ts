import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import pg from "pg";
import { localBaseUrl, reserveLocalPort, resetTestDatabase } from "./test-harness.js";
import { buildApp } from "./app.js";
import { seedDemoData } from "./seed-demo.js";

process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-test";

type Json = Record<string, any>;

let base = "";
let pool: pg.Pool;
let closeApp: () => Promise<void>;
let passwords: Record<string, string> = {};

function cookieFrom(response: Response): string {
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  const session = cookies.find((value) => value.startsWith("better-auth.session_token="));
  return session ? session.split(";")[0] : "";
}

async function api(path: string, options: { method?: string; cookie?: string; body?: unknown } = {}) {
  const response = await fetch(base + path, {
    method: options.method ?? "GET",
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.cookie ? { cookie: options.cookie } : {}),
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
  return { status: response.status, json: json ?? {}, cookie: cookieFrom(response) };
}

async function signIn(email: string, password = passwords[email]) {
  const signed = await api("/api/auth/sign-in/email", { method: "POST", body: { email, password } });
  assert.equal(signed.status, 200, email + " " + JSON.stringify(signed.json));
  return signed.cookie;
}

before(async () => {
  const databaseUrl = await resetTestDatabase(import.meta.url);
  pool = new pg.Pool({ connectionString: databaseUrl });
  const seeded = await seedDemoData(pool);
  passwords = Object.fromEntries(seeded.users.map((user) => [user.email, user.password]));
  const port = await reserveLocalPort();
  base = localBaseUrl(port);
  const built = await buildApp({ pool });
  await built.app.listen({ port, host: "127.0.0.1" });
  closeApp = () => built.app.close();
});

after(async () => {
  await closeApp?.();
  await pool?.end();
});

test("seed creates owner, region admins, operator and developers", async () => {
  const owner = await signIn("abdelrahman@devspace.local");
  const listed = await api("/v1/admin/rbac/users", { cookie: owner });
  assert.equal(listed.status, 200, JSON.stringify(listed.json));
  const users = listed.json.users as Json[];
  assert.ok(users.length >= 7);
  const byEmail = Object.fromEntries(users.map((u) => [u.email, u]));
  assert.equal(byEmail["abdelrahman@devspace.local"].role.preset, "owner");
  assert.equal(byEmail["omar.hassan@devspace.local"].role.preset, "region_admin");
  assert.deepEqual(byEmail["omar.hassan@devspace.local"].role.regions, ["roushdy"]);
  assert.equal(byEmail["karim.fathy@devspace.local"].role.preset, "operator");
  assert.equal(byEmail["jojo@devspace.local"].role.preset, "developer");
});

test("owner creates a user, edits region/access/quotas and assigns roles", async () => {
  const owner = await signIn("abdelrahman@devspace.local");
  const created = await api("/v1/admin/users", {
    method: "POST",
    cookie: owner,
    body: { name: "Test Dev", email: "test.dev@devspace.local", regionId: "cairo", devboxEnabled: true },
  });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  const id = created.json.user.id as string;

  const patched = await api("/v1/admin/users/" + id, {
    method: "PATCH",
    cookie: owner,
    body: { regionId: "alex", devboxEnabled: false, twoFactorEnforced: true },
  });
  assert.equal(patched.status, 200, JSON.stringify(patched.json));
  assert.equal(patched.json.user.regionId, "alex");
  assert.equal(patched.json.user.devboxEnabled, false);

  const quota = await api("/v1/admin/users/" + id + "/quotas", {
    method: "PUT",
    cookie: owner,
    body: { provider: "anthropic", period: "monthly", limitUnits: 123000 },
  });
  assert.equal(quota.status, 200, JSON.stringify(quota.json));

  const roles = await api("/v1/admin/users/" + id + "/roles", {
    method: "PUT",
    cookie: owner,
    body: { preset: "region_admin", regions: ["alex"] },
  });
  assert.equal(roles.status, 200, JSON.stringify(roles.json));
  assert.equal(roles.json.role.preset, "region_admin");
  assert.deepEqual(roles.json.role.regions, ["alex"]);

  const demoted = await api("/v1/admin/users/" + id + "/roles", { method: "PUT", cookie: owner, body: { preset: "developer" } });
  assert.equal(demoted.status, 200, JSON.stringify(demoted.json));
  assert.equal(demoted.json.role.preset, "developer");
});

test("developer and wrong-region region admin get 403; owner and matching region admin succeed", async () => {
  const developer = await signIn("jojo@devspace.local");
  const denied = await api("/v1/admin/users", {
    method: "POST",
    cookie: developer,
    body: { name: "Nope", email: "nope@devspace.local", regionId: "roushdy" },
  });
  assert.equal(denied.status, 403, JSON.stringify(denied.json));

  const cairoAdmin = await signIn("youssef.nabil@devspace.local");
  const target = await pool.query('SELECT id FROM "user" WHERE email = $1', ["jojo@devspace.local"]);
  const jojo = target.rows[0].id as string;
  const wrongRegion = await api("/v1/admin/users/" + jojo + "/roles", {
    method: "PUT",
    cookie: cairoAdmin,
    body: { preset: "operator", regions: ["cairo"] },
  });
  assert.equal(wrongRegion.status, 403, JSON.stringify(wrongRegion.json));
  assert.equal(wrongRegion.json.code, "forbidden");

  const roushdyAdmin = await signIn("omar.hassan@devspace.local");
  const ok = await api("/v1/admin/users/" + jojo + "/roles", {
    method: "PUT",
    cookie: roushdyAdmin,
    body: { preset: "developer" },
  });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));

  const policyDenied = await api("/v1/admin/policies/devbox", { method: "PUT", cookie: developer, body: { enforceThemeId: "studio" } });
  assert.equal(policyDenied.status, 403);
  const anon = await api("/v1/admin/rbac/users");
  assert.equal(anon.status, 401);
});

test("devbox, usage, servers, logs, releases, policies and analytics routes return typed payloads", async () => {
  const dev = await signIn("jojo@devspace.local");
  const workspaces = await api("/v1/devbox/workspaces", { cookie: dev });
  assert.equal(workspaces.status, 200);
  assert.ok(Array.isArray(workspaces.json.workspaces) && workspaces.json.workspaces.length >= 3);
  const createdWs = await api("/v1/devbox/workspaces", { method: "POST", cookie: dev, body: { name: "scratch", branch: "main" } });
  assert.equal(createdWs.status, 201, JSON.stringify(createdWs.json));

  const connections = await api("/v1/devbox/connections", { cookie: dev });
  assert.equal(connections.status, 200);
  assert.equal(connections.json.providers.length, 3);
  assert.equal(connections.json.bridges.find((b: Json) => b.id === "g3-code")?.status, "unavailable");
  assert.equal(connections.json.bridges.find((b: Json) => b.id === "openbot")?.status, "unavailable");

  const summary = await api("/v1/usage/summary", { cookie: dev });
  assert.equal(summary.status, 200, JSON.stringify(summary.json));
  assert.equal(summary.json.heatmap.length, 7);
  assert.ok(summary.json.burnRate);

  for (const range of ["24h", "7d", "30d"]) {
    const history = await api("/v1/usage/history?range=" + range + "&provider=claude", { cookie: dev });
    assert.equal(history.status, 200);
    assert.equal(history.json.points.length, range === "24h" ? 24 : range === "7d" ? 7 : 30);
  }

  const prefs = await api("/v1/devbox/preferences", {
    method: "PATCH",
    cookie: dev,
    body: { preferences: { themeId: "sketchbook" } },
  });
  assert.equal(prefs.status, 200, JSON.stringify(prefs.json));
  const readPrefs = await api("/v1/devbox/preferences", { cookie: dev });
  assert.equal(readPrefs.json.preferences.themeId, "sketchbook");

  const owner = await signIn("abdelrahman@devspace.local");
  const health = await api("/v1/admin/servers/health", { cookie: owner });
  assert.equal(health.status, 200);
  assert.ok(health.json.servers.length >= 4);
  assert.equal(health.json.servers[0].telemetry.cpu.perCore.length, 12);
  assert.ok(health.json.servers[0].telemetry.gpu.name);

  const logs = await api("/v1/admin/servers/logs?level=error", { cookie: owner });
  assert.equal(logs.status, 200, JSON.stringify(logs.json));
  assert.ok(logs.json.logs.every((l: Json) => l.level === "ERROR"));

  const releases = await api("/v1/admin/releases", { cookie: owner });
  assert.equal(releases.status, 200, JSON.stringify(releases.json));
  assert.deepEqual(releases.json.apps.map((a: Json) => a.app), ["dev-box", "g3-code", "openbot"]);
  const before = releases.json.apps.find((a: Json) => a.app === "openbot");
  const promoted = await api("/v1/admin/releases/openbot/promote", { method: "POST", cookie: owner, body: { channel: "canary" } });
  assert.equal(promoted.status, 200, JSON.stringify(promoted.json));
  const afterPromote = promoted.json.apps.find((a: Json) => a.app === "openbot");
  assert.equal(afterPromote.stable, before.canary);
  const rolled = await api("/v1/admin/releases/openbot/rollback", { method: "POST", cookie: owner, body: {} });
  assert.equal(rolled.status, 200, JSON.stringify(rolled.json));
  assert.equal(rolled.json.apps.find((a: Json) => a.app === "openbot").stable, before.stable);

  const policy = await api("/v1/admin/policies/devbox", { method: "PUT", cookie: owner, body: { allowedThemeIds: ["gaming", "studio"] } });
  assert.equal(policy.status, 200, JSON.stringify(policy.json));
  assert.deepEqual(policy.json.policy.allowedThemeIds, ["gaming", "studio"]);

  const overview = await api("/v1/admin/analytics/overview", { cookie: owner });
  assert.equal(overview.status, 200, JSON.stringify(overview.json));
  assert.ok(overview.json.users.total >= 7);
});
