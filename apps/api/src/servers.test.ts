import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import pg from "pg";
import { hashToken, newId } from "@devspace/db";
import { localBaseUrl, reserveLocalPort, resetTestDatabase } from "./test-harness.js";

process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-test";

type Json = Record<string, unknown>;

let TEST_DB = "";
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
  return { response, json, cookie: cookieFrom(response), status: response.status, text };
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
  await pool.query(`INSERT INTO user_auth_methods (user_id, provider_id, enabled) VALUES ($1,'password',TRUE)`, [userId]);
}

before(async () => {
  TEST_DB = await resetTestDatabase(import.meta.url);
  const port = await reserveLocalPort();
  base = localBaseUrl(port);
  pool = new pg.Pool({ connectionString: TEST_DB });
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

test("unauthenticated server list is 401", async () => {
  const result = await api("/v1/admin/servers");
  assert.equal(result.status, 401);
});

test("owner can add a PC in Roushdy, read health, metrics, and logs", async () => {
  const cookie = await ownerCookie();
  const created = await api("/v1/admin/servers", {
    method: "POST",
    cookie,
    body: { hostname: "roushdy-pc-1", address: "10.0.0.11", regionId: "roushdy" },
  });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  const server = created.json?.server as { id: string; hostname: string };
  const nodeToken = created.json?.nodeToken as string;
  assert.ok(server.id.startsWith("srv_"));
  assert.ok(nodeToken.startsWith("dsn_"));
  const stored = await pool.query(`SELECT node_token_hash FROM servers WHERE id = $1`, [server.id]);
  assert.equal(stored.rows[0].node_token_hash, hashToken(nodeToken));
  assert.notEqual(stored.rows[0].node_token_hash, nodeToken);

  const beat = await api(`/v1/nodes/${server.id}/heartbeat`, {
    method: "POST",
    token: nodeToken,
    body: {
      heartbeat: { ok: true, message: "ok", cpuPercent: 11, memoryUsedBytes: 40, memoryTotalBytes: 100 },
      metrics: {
        cpu: { usagePercent: 11, cores: 8 },
        memory: { totalBytes: 100, usedBytes: 40, availableBytes: 60 },
        disks: [{ mount: "/", total_bytes: 1000, used_bytes: 200, available_bytes: 800 }],
        gpus: [],
        network: [{ name: "eth0", rx_bytes: 10, tx_bytes: 20 }],
      },
    },
  });
  assert.equal(beat.status, 200, JSON.stringify(beat.json));
  assert.equal(beat.json?.lastLogSeq, 0);

  const logs = await api(`/v1/nodes/${server.id}/logs`, {
    method: "POST",
    token: nodeToken,
    body: {
      lines: [
        { seq: 1, source: "syslog", level: "info", message: "k3s ready", loggedAtUnixMs: Date.now() },
        { seq: 2, source: "syslog", level: "error", message: "disk error on sda", loggedAtUnixMs: Date.now() },
      ],
    },
  });
  assert.equal(logs.status, 200, JSON.stringify(logs.json));

  const health = await api(`/v1/admin/servers/${server.id}/health`, { cookie });
  assert.equal(health.status, 200);
  assert.equal((health.json?.health as { ok: boolean }).ok, true);

  const metrics = await api(`/v1/admin/servers/${server.id}/metrics`, { cookie });
  assert.equal(metrics.status, 200);
  assert.equal(((metrics.json?.metrics as unknown[]) ?? []).length > 0, true);

  const past = await api(`/v1/admin/servers/${server.id}/logs?q=disk`, { cookie });
  assert.equal(past.status, 200);
  assert.equal(((past.json?.lines as { message: string }[]) ?? []).some((line) => line.message.includes("disk")), true);

  const live = await fetch(`${base}/v1/admin/servers/${server.id}/logs/live?afterSeq=0`, {
    headers: { cookie },
  });
  assert.equal(live.status, 200);
  const reader = live.body?.getReader();
  assert.ok(reader);
  const chunk = await reader.read();
  const text = new TextDecoder().decode(chunk.value);
  assert.match(text, /k3s ready/);
  await reader.cancel();

  const listed = await api("/v1/admin/servers?regionId=roushdy", { cookie });
  assert.equal(listed.status, 200);
  assert.equal(((listed.json?.servers as unknown[]) ?? []).length >= 1, true);
});

test("region scoped admin cannot see or remove another region's PC", async () => {
  const owner = await ownerCookie();
  await pool.query(`INSERT INTO regions (id, name) VALUES ('cairo', 'Cairo') ON CONFLICT DO NOTHING`);
  const cairo = await api("/v1/admin/servers", {
    method: "POST",
    cookie: owner,
    body: { hostname: "cairo-pc-1", address: "10.1.0.11", regionId: "cairo" },
  });
  assert.equal(cairo.status, 200, JSON.stringify(cairo.json));
  const cairoId = (cairo.json?.server as { id: string }).id;

  const role = await api("/v1/admin/roles", {
    method: "POST",
    cookie: owner,
    body: {
      name: "Roushdy servers",
      permissions: [
        { permission: "servers.view", regionId: "roushdy" },
        { permission: "servers.add", regionId: "roushdy" },
        { permission: "servers.remove", regionId: "roushdy" },
        { permission: "servers.health", regionId: "roushdy" },
        { permission: "usage.view", regionId: "roushdy" },
        { permission: "users.view", regionId: "roushdy" },
        { permission: "users.create", regionId: "roushdy" },
      ],
    },
  });
  assert.equal(role.status, 200, JSON.stringify(role.json));
  const adminUser = await createUser(owner, {
    name: "Roushdy Admin",
    emails: ["servers-admin@devspace.test"],
    regionId: "roushdy",
    allowPassword: true,
  });
  await setupPassword(adminUser.setupUrl!, "servers-admin-pass");
  await api(`/v1/admin/users/${adminUser.user.id}/roles`, {
    method: "POST",
    cookie: owner,
    body: { roleId: (role.json as { role: { id: string } }).role.id },
  });
  const scoped = await signIn("servers-admin@devspace.test", "servers-admin-pass");
  assert.equal(scoped.status, 200);

  const hidden = await api(`/v1/admin/servers/${cairoId}/health`, { cookie: scoped.cookie });
  assert.equal(hidden.status, 404);
  const remove = await api(`/v1/admin/servers/${cairoId}`, { method: "DELETE", cookie: scoped.cookie });
  assert.equal(remove.status, 404);
  const addElsewhere = await api("/v1/admin/servers", {
    method: "POST",
    cookie: scoped.cookie,
    body: { hostname: "nope", address: "10.1.0.12", regionId: "cairo" },
  });
  assert.equal(addElsewhere.status, 403);

  const list = await api("/v1/admin/servers", { cookie: scoped.cookie });
  assert.equal(list.status, 200);
  assert.equal(
    ((list.json?.servers as { id: string }[]) ?? []).some((server) => server.id === cairoId),
    false,
  );
});

test("developer cannot list servers and missing permission is 403", async () => {
  const owner = await ownerCookie();
  const created = await createUser(owner, {
    name: "Dev",
    emails: ["dev-servers@devspace.test"],
    regionId: "roushdy",
    allowPassword: true,
    devboxEnabled: true,
  });
  await setupPassword(created.setupUrl!, "dev-servers-pass");
  const signed = await signIn("dev-servers@devspace.test", "dev-servers-pass");
  const denied = await api("/v1/admin/servers", { cookie: signed.cookie });
  assert.equal(denied.status, 403);
});

test("owner can pin a user to a PC and remove the PC", async () => {
  const cookie = await ownerCookie();
  const user = await createUser(cookie, {
    name: "Pinned",
    emails: ["pinned@devspace.test"],
    regionId: "roushdy",
    allowPassword: true,
  });
  const created = await api("/v1/admin/servers", {
    method: "POST",
    cookie,
    body: { hostname: "roushdy-pc-pin", address: "10.0.0.12", regionId: "roushdy" },
  });
  const serverId = (created.json?.server as { id: string }).id;
  const pin = await api("/v1/admin/servers/pins", {
    method: "PUT",
    cookie,
    body: { userId: user.user.id, serverId },
  });
  assert.equal(pin.status, 200, JSON.stringify(pin.json));
  const read = await api(`/v1/admin/servers/pins/${user.user.id}`, { cookie });
  assert.equal(read.status, 200);
  assert.equal((read.json?.pin as { serverId: string }).serverId, serverId);
  const removed = await api(`/v1/admin/servers/${serverId}`, { method: "DELETE", cookie });
  assert.equal(removed.status, 200);
  const gone = await api(`/v1/admin/servers/${serverId}/health`, { cookie });
  assert.equal(gone.status, 404);
});

test("logs written after a node-agent restart are not dropped", async () => {
  const cookie = await ownerCookie();
  const created = await api("/v1/admin/servers", {
    method: "POST",
    cookie,
    body: { hostname: "roushdy-pc-restart", address: "10.0.0.21", regionId: "roushdy" },
  });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  const serverId = (created.json?.server as { id: string }).id;
  const nodeToken = created.json?.nodeToken as string;
  const firstAt = Date.now();
  const first = await api(`/v1/nodes/${serverId}/logs`, {
    method: "POST",
    token: nodeToken,
    body: {
      lines: [
        { seq: 1, source: "syslog", level: "info", message: "before restart one", loggedAtUnixMs: firstAt },
        { seq: 2, source: "syslog", level: "info", message: "before restart two", loggedAtUnixMs: firstAt + 1 },
      ],
    },
  });
  assert.equal(first.status, 200, JSON.stringify(first.json));
  assert.equal(first.json?.lastLogSeq, 2);

  const beat = await api(`/v1/nodes/${serverId}/heartbeat`, {
    method: "POST",
    token: nodeToken,
    body: { heartbeat: { ok: true, message: "ok" } },
  });
  assert.equal(beat.status, 200, JSON.stringify(beat.json));
  assert.equal(beat.json?.lastLogSeq, 2);

  const restartedAt = firstAt + 10_000;
  const restarted = await api(`/v1/nodes/${serverId}/logs`, {
    method: "POST",
    token: nodeToken,
    body: {
      lines: [
        { seq: 1, source: "syslog", level: "info", message: "after restart one", loggedAtUnixMs: restartedAt },
        { seq: 2, source: "syslog", level: "info", message: "after restart two", loggedAtUnixMs: restartedAt + 1 },
      ],
    },
  });
  assert.equal(restarted.status, 200, JSON.stringify(restarted.json));
  assert.equal((restarted.json?.lastLogSeq as number) >= 4, true);

  const retry = await api(`/v1/nodes/${serverId}/logs`, {
    method: "POST",
    token: nodeToken,
    body: {
      lines: [
        { seq: 1, source: "syslog", level: "info", message: "after restart one", loggedAtUnixMs: restartedAt },
        { seq: 2, source: "syslog", level: "info", message: "after restart two", loggedAtUnixMs: restartedAt + 1 },
      ],
    },
  });
  assert.equal(retry.status, 200, JSON.stringify(retry.json));

  const past = await api(`/v1/admin/servers/${serverId}/logs?limit=20`, { cookie });
  assert.equal(past.status, 200);
  const messages = ((past.json?.lines as { message: string }[]) ?? []).map((line) => line.message);
  assert.equal(messages.includes("before restart one"), true);
  assert.equal(messages.includes("before restart two"), true);
  assert.equal(messages.includes("after restart one"), true);
  assert.equal(messages.includes("after restart two"), true);
  assert.equal(messages.filter((message) => message === "after restart one").length, 1);
  assert.equal(messages.filter((message) => message === "after restart two").length, 1);
});

test("region scoped admin pin outside the region is 404", async () => {
  const owner = await ownerCookie();
  await pool.query(`INSERT INTO regions (id, name) VALUES ('cairo', 'Cairo') ON CONFLICT DO NOTHING`);
  const cairoUser = await createUser(owner, {
    name: "Cairo User",
    emails: ["cairo-pin@devspace.test"],
    regionId: "cairo",
    allowPassword: true,
  });
  const unscopedId = "usr_unscoped_pin";
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, "regionId", "isOwner", "devboxEnabled")
     VALUES ($1,'Unscoped','unscoped-pin@devspace.test',TRUE,'developer',NULL,FALSE,TRUE)`,
    [unscopedId],
  );
  const server = await api("/v1/admin/servers", {
    method: "POST",
    cookie: owner,
    body: { hostname: "roushdy-pc-pin-scope", address: "10.0.0.22", regionId: "roushdy" },
  });
  assert.equal(server.status, 200, JSON.stringify(server.json));
  const serverId = (server.json?.server as { id: string }).id;

  const role = await api("/v1/admin/roles", {
    method: "POST",
    cookie: owner,
    body: {
      name: "Roushdy pin",
      permissions: [
        { permission: "servers.view", regionId: "roushdy" },
        { permission: "servers.add", regionId: "roushdy" },
        { permission: "users.view", regionId: "roushdy" },
        { permission: "users.create", regionId: "roushdy" },
      ],
    },
  });
  assert.equal(role.status, 200, JSON.stringify(role.json));
  const adminUser = await createUser(owner, {
    name: "Pin Admin",
    emails: ["pin-admin@devspace.test"],
    regionId: "roushdy",
    allowPassword: true,
  });
  await setupPassword(adminUser.setupUrl!, "pin-admin-pass");
  await api(`/v1/admin/users/${adminUser.user.id}/roles`, {
    method: "POST",
    cookie: owner,
    body: { roleId: (role.json as { role: { id: string } }).role.id },
  });
  const scoped = await signIn("pin-admin@devspace.test", "pin-admin-pass");
  assert.equal(scoped.status, 200);

  const otherRegion = await api("/v1/admin/servers/pins", {
    method: "PUT",
    cookie: scoped.cookie,
    body: { userId: cairoUser.user.id, serverId },
  });
  assert.equal(otherRegion.status, 404);
  const noRegion = await api("/v1/admin/servers/pins", {
    method: "PUT",
    cookie: scoped.cookie,
    body: { userId: unscopedId, serverId },
  });
  assert.equal(noRegion.status, 404);
});

test("node ingest rejects a bad token", async () => {
  const cookie = await ownerCookie();
  const created = await api("/v1/admin/servers", {
    method: "POST",
    cookie,
    body: { hostname: "roushdy-pc-bad", address: "10.0.0.13", regionId: "roushdy" },
  });
  const serverId = (created.json?.server as { id: string }).id;
  const denied = await api(`/v1/nodes/${serverId}/heartbeat`, {
    method: "POST",
    token: "dsn_wrong",
    body: { heartbeat: { ok: true } },
  });
  assert.equal(denied.status, 401);
});

test("admin bearer token can list servers for MCP", async () => {
  const minted = `dsp_${newId("tok").slice(4)}`;
  await pool.query(
    `INSERT INTO devspace_tokens (id, user_id, name, token_prefix, token_hash)
     VALUES ($1,'usr_owner','mcp',$2,$3)`,
    [newId("tok"), minted.slice(0, 12), hashToken(minted)],
  );
  const listed = await api("/v1/admin/servers", { token: minted });
  assert.equal(listed.status, 200, JSON.stringify(listed.json));
});
