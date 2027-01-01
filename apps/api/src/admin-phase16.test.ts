import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { hashPassword } from "better-auth/crypto";
import { createPool, newId } from "@devspace/db";
import { buildApp } from "./app.js";
import { resolveUserProviderEnv } from "./routes/user-subscriptions.js";
import { ensureAuthMethods } from "./identity.js";
import { localBaseUrl, reserveLocalPort, resetTestDatabase } from "./test-harness.js";

const SECRET = "phase16-test-secret-at-least-32-characters-long";

async function startFixture() {
  process.env.BETTER_AUTH_SECRET = SECRET;
  process.env.DEVSPACE_PROXY_KEK = "phase16-test-kek-0123456789abcdef";
  const dbUrl = await resetTestDatabase(import.meta.url);
  const port = await reserveLocalPort();
  const baseUrl = localBaseUrl(port);
  const pool = createPool(dbUrl);
  const built = await buildApp({ pool });
  const app = built.app;
  await app.listen({ port, host: "127.0.0.1" });

  // Create owner admin
  const ownerId = newId("usr");
  const ownerEmail = "owner-p16@devspace.local";
  const ownerPassword = "owner-password-123";
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, disabled, "regionId", "isOwner", "devboxEnabled")
     VALUES ($1,'Owner Admin',$2,TRUE,'admin',FALSE,'local',TRUE,TRUE)`,
    [ownerId, ownerEmail],
  );
  await pool.query(`INSERT INTO user_emails (id, user_id, email, is_primary) VALUES ($1,$2,$3,TRUE)`, [
    newId("eml"),
    ownerId,
    ownerEmail,
  ]);
  await pool.query(
    `INSERT INTO account (id, "accountId", "providerId", "userId", password) VALUES ($1,$2,'credential',$3,$4)`,
    [newId("acc"), ownerId, ownerId, await hashPassword(ownerPassword)],
  );
  await ensureAuthMethods(pool, ownerId, true, false);

  async function api(path: string, opts: { method?: string; cookie?: string; body?: unknown } = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      method: opts.method ?? "GET",
      headers: {
        ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(opts.cookie ? { cookie: opts.cookie } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const setCookie = res.headers.getSetCookie?.() ?? [];
    const sessionCookie = setCookie.find((c) => c.startsWith("better-auth.session_token="));
    const cookie = sessionCookie ? sessionCookie.split(";")[0] : setCookie.map((c) => c.split(";")[0]).join("; ");
    const data = await res.json().catch(() => null);
    return { status: res.status, data, cookie };
  }

  async function signIn(email: string, password: string) {
    const res = await api("/api/auth/sign-in/email", { method: "POST", body: { email, password } });
    assert.equal(res.status, 200, `signIn failed for ${email}: ${JSON.stringify(res.data)}`);
    return res.cookie;
  }

  const ownerCookie = await signIn(ownerEmail, ownerPassword);

  return {
    pool,
    app,
    api,
    signIn,
    ownerId,
    ownerCookie,
    async close() {
      await app.close();
      await pool.end();
    },
  };
}

test("Phase 16: Admin users CRUD, immediate login, password reset, pagination, RBAC, and delete", async () => {
  const fx = await startFixture();
  try {
    // 1. Validation rejects bad email and short password
    const badEmail = await fx.api("/v1/admin/users", {
      method: "POST",
      cookie: fx.ownerCookie,
      body: { name: "Bad", email: "not-an-email", password: "password123" },
    });
    assert.equal(badEmail.status, 400);

    const shortPw = await fx.api("/v1/admin/users", {
      method: "POST",
      cookie: fx.ownerCookie,
      body: { name: "Short", email: "short@example.com", password: "123" },
    });
    assert.equal(shortPw.status, 400);

    // 2. Create user with initial password + allowedProviders + devboxEnabled
    const created = await fx.api("/v1/admin/users", {
      method: "POST",
      cookie: fx.ownerCookie,
      body: {
        name: "Alice Tester",
        email: "alice@devspace.local",
        password: "alice-initial-pass",
        regionId: "local",
        devboxEnabled: true,
        allowedProviders: ["claude", "grok"],
      },
    });
    assert.equal(created.status, 200);
    const aliceId = created.data.user.id as string;
    assert.deepEqual(created.data.user.allowedProviders, ["claude", "grok"]);

    // 3. Newly created user immediately signs in
    const aliceCookie = await fx.signIn("alice@devspace.local", "alice-initial-pass");
    assert.ok(aliceCookie.length > 0);

    // 4. RBAC: non-admin user cannot access admin endpoints
    const nonAdminList = await fx.api("/v1/admin/users", { cookie: aliceCookie });
    assert.equal(nonAdminList.status, 403);
    const nonAdminDb = await fx.api("/v1/admin/system/db", { cookie: aliceCookie });
    assert.equal(nonAdminDb.status, 403);
    const nonAdminSubs = await fx.api("/v1/admin/proxy/subscriptions", { cookie: aliceCookie });
    assert.equal(nonAdminSubs.status, 403);

    // 5. Pagination & search on /v1/admin/rbac/users
    const page1 = await fx.api("/v1/admin/rbac/users?q=alice&page=1&pageSize=1", { cookie: fx.ownerCookie });
    assert.equal(page1.status, 200);
    assert.equal(page1.data.total, 1);
    assert.equal(page1.data.users.length, 1);
    assert.equal(page1.data.users[0].email, "alice@devspace.local");

    // 6. Edit user name + email + allowedProviders
    const edited = await fx.api(`/v1/admin/users/${aliceId}`, {
      method: "PATCH",
      cookie: fx.ownerCookie,
      body: { name: "Alice Updated", email: "alice2@devspace.local", allowedProviders: ["claude", "codex", "grok"] },
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.data.user.name, "Alice Updated");
    assert.equal(edited.data.user.email, "alice2@devspace.local");
    assert.deepEqual(edited.data.user.allowedProviders, ["claude", "codex", "grok"]);

    // 7. Set quota syncs to BOTH provider_quotas and allowances
    const quotaRes = await fx.api(`/v1/admin/users/${aliceId}/quotas`, {
      method: "PUT",
      cookie: fx.ownerCookie,
      body: { provider: "claude", period: "monthly", limitUnits: 250000 },
    });
    assert.equal(quotaRes.status, 200);
    const alwRow = await fx.pool.query(
      `SELECT limit_units FROM allowances WHERE user_id = $1 AND provider = 'claude' AND meter_id = 'monthly'`,
      [aliceId],
    );
    assert.equal(Number(alwRow.rows[0]?.limit_units), 250000);

    // 8. Admin issues & revokes per-user dsp_ API key
    const tokRes = await fx.api(`/v1/admin/users/${aliceId}/tokens`, {
      method: "POST",
      cookie: fx.ownerCookie,
      body: { name: "tester-key" },
    });
    assert.equal(tokRes.status, 201);
    assert.match(tokRes.data.token.secret, /^dsp_/);
    const revRes = await fx.api(`/v1/admin/users/${aliceId}/tokens/${tokRes.data.token.id}/revoke`, {
      method: "POST",
      cookie: fx.ownerCookie,
      body: {},
    });
    assert.equal(revRes.status, 200);

    // 9. Reset password -> user signs in with new password
    const resetRes = await fx.api(`/v1/admin/users/${aliceId}/reset-password`, {
      method: "POST",
      cookie: fx.ownerCookie,
      body: { password: "alice-reset-pass-99" },
    });
    assert.equal(resetRes.status, 200);
    await fx.signIn("alice2@devspace.local", "alice-reset-pass-99");

    // 10. Delete requires confirmation and blocks self-delete
    const selfDel = await fx.api(`/v1/admin/users/${fx.ownerId}`, {
      method: "DELETE",
      cookie: fx.ownerCookie,
      body: { confirm: true },
    });
    assert.equal(selfDel.status, 400);

    const noConfirm = await fx.api(`/v1/admin/users/${aliceId}`, {
      method: "DELETE",
      cookie: fx.ownerCookie,
      body: {},
    });
    assert.equal(noConfirm.status, 400);

    const delOk = await fx.api(`/v1/admin/users/${aliceId}`, {
      method: "DELETE",
      cookie: fx.ownerCookie,
      body: { confirmEmail: "alice2@devspace.local" },
    });
    assert.equal(delOk.status, 200);

    // Audit log recorded lifecycle actions
    const actions = await fx.pool.query(`SELECT action FROM admin_actions ORDER BY created_at ASC`);
    const names = actions.rows.map((r) => r.action as string);
    for (const expected of ["users.create", "users.edit", "quotas.update", "tokens.admin_create", "tokens.admin_revoke", "users.reset_password", "users.delete"]) {
      assert.ok(names.includes(expected), `missing audit action ${expected}`);
    }
  } finally {
    await fx.close();
  }
});

test("Phase 16: System DB endpoint and Proxy Subscriptions encrypted CRUD + mock upstream test", async () => {
  const fx = await startFixture();
  // Start a tiny mock upstream HTTP server
  let receivedHeader = "";
  const mockUpstream = http.createServer((req, res) => {
    receivedHeader = String(req.headers.authorization ?? req.headers["x-api-key"] ?? "");
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ data: [{ id: "mock-model" }] }));
  });
  await new Promise<void>((resolve) => mockUpstream.listen(0, "127.0.0.1", resolve));
  const addr = mockUpstream.address();
  const mockUrl = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;

  try {
    // 1. System DB status
    const sys = await fx.api("/v1/admin/system/db", { cookie: fx.ownerCookie });
    assert.equal(sys.status, 200);
    assert.equal(sys.data.connected, true);
    assert.match(sys.data.serverVersion, /PostgreSQL/i);
    assert.ok(sys.data.migrations.count >= 25);
    assert.equal(sys.data.migrations.latestId, "093_user_subscriptions.sql");
    assert.ok(typeof sys.data.latencyMs === "number" && sys.data.latencyMs >= 0);

    // 2. Create pooled subscription account
    const secretVal = "sk-grok-super-secret-value-7890";
    const subCreate = await fx.api("/v1/admin/proxy/subscriptions", {
      method: "POST",
      cookie: fx.ownerCookie,
      body: {
        provider: "grok",
        label: "Grok Primary Pool",
        authType: "api_key",
        credential: secretVal,
        upstreamUrl: mockUrl,
        weight: 3,
        maxConcurrency: 8,
        enabled: true,
      },
    });
    assert.equal(subCreate.status, 201);
    const sub = subCreate.data.subscription;
    assert.equal(sub.credentialLast4, "7890");
    assert.equal(JSON.stringify(subCreate.data).includes(secretVal), false, "plaintext credential must never be returned");

    // Verify encrypted at rest in Postgres
    const rawRow = await fx.pool.query(`SELECT credential_ciphertext, credential_iv, credential_tag FROM pooled_accounts WHERE id = $1`, [sub.id]);
    assert.ok(rawRow.rows[0].credential_ciphertext);
    assert.equal(String(rawRow.rows[0].credential_ciphertext).includes(secretVal), false);

    // 3. Test button hits mock upstream with decrypted credential
    // Point DEVSPACE_AI_PROXY_URL to an unused port so API tests its direct fallback cleanly (Go proxy test covers /internal/test-account)
    process.env.DEVSPACE_AI_PROXY_URL = "http://127.0.0.1:1";
    const testRes = await fx.api(`/v1/admin/proxy/subscriptions/${sub.id}/test`, {
      method: "POST",
      cookie: fx.ownerCookie,
      body: {},
    });
    assert.equal(testRes.status, 200);
    assert.equal(testRes.data.ok, true);
    assert.equal(testRes.data.statusCode, 200);
    assert.equal(receivedHeader, `Bearer ${secretVal}`);

    // 4. Disable & delete subscription
    const toggleRes = await fx.api(`/v1/admin/proxy/subscriptions/${sub.id}`, {
      method: "PATCH",
      cookie: fx.ownerCookie,
      body: { enabled: false, weight: 5 },
    });
    assert.equal(toggleRes.status, 200);
    assert.equal(toggleRes.data.subscription.enabled, false);
    assert.equal(toggleRes.data.subscription.weight, 5);

    const delSub = await fx.api(`/v1/admin/proxy/subscriptions/${sub.id}`, {
      method: "DELETE",
      cookie: fx.ownerCookie,
    });
    assert.equal(delSub.status, 200);
  } finally {
    mockUpstream.close();
    await fx.close();
  }
});

test("Phase 16: Per-user BYOK My subscriptions (encrypted, test button, launcher env, admin visibility)", async () => {
  const fx = await startFixture();
  let seenAuth = "";
  const mockOwn = http.createServer((req, res) => {
    seenAuth = String(req.headers.authorization ?? req.headers["x-api-key"] ?? "");
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: "msg_ok", data: [{ id: "own-model" }] }));
  });
  await new Promise<void>((resolve) => mockOwn.listen(0, "127.0.0.1", resolve));
  const addr = mockOwn.address();
  const ownUrl = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;

  try {
    const created = await fx.api("/v1/admin/users", {
      method: "POST",
      cookie: fx.ownerCookie,
      body: {
        name: "BYOK Dev",
        email: "byok@devspace.local",
        password: "byok-password-123",
        regionId: "local",
        devboxEnabled: true,
      },
    });
    assert.equal(created.status, 200);
    const uid = created.data.user.id as string;
    const userCookie = await fx.signIn("byok@devspace.local", "byok-password-123");

    // Default: all pooled
    const initial = await fx.api("/v1/user/subscriptions", { cookie: userCookie });
    assert.equal(initial.status, 200);
    assert.equal(initial.data.subscriptions.length, 4);
    assert.ok(initial.data.subscriptions.every((s: { mode: string }) => s.mode === "pooled"));

    // Save own Claude key + custom base URL
    const ownSecret = "sk-ant-user-own-key-4321";
    const saved = await fx.api("/v1/user/subscriptions/claude", {
      method: "PUT",
      cookie: userCookie,
      body: { mode: "own", authType: "api_key", credential: ownSecret, baseUrl: ownUrl },
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.data.subscription.mode, "own");
    assert.equal(saved.data.subscription.credentialLast4, "4321");
    assert.equal(JSON.stringify(saved.data).includes(ownSecret), false, "user secret must never be returned");

    // Test button hits user's own mock endpoint with decrypted key
    const tested = await fx.api("/v1/user/subscriptions/claude/test", {
      method: "POST",
      cookie: userCookie,
      body: {},
    });
    assert.equal(tested.status, 200);
    assert.equal(tested.data.ok, true);
    assert.equal(seenAuth, ownSecret);

    // Launcher env: claude uses own baseUrl + own key; codex still uses DevSpace pooled proxy + DevSpace token!
    const env = await resolveUserProviderEnv(fx.pool, uid, "http://127.0.0.1:8080", "dsp_devspace_token");
    assert.equal(env.DEVSPACE_CLAUDE_MODE, "own");
    assert.equal(env.ANTHROPIC_BASE_URL, ownUrl);
    assert.equal(env.ANTHROPIC_API_KEY, ownSecret);
    assert.equal(env.DEVSPACE_CODEX_MODE, "pooled");
    assert.equal(env.OPENAI_BASE_URL, "http://127.0.0.1:8080/codex/v1");
    assert.equal(env.OPENAI_API_KEY, "dsp_devspace_token");

    // Admin sees mode='own' but NEVER sees the user's secret
    const adminView = await fx.api(`/v1/admin/users/${uid}`, { cookie: fx.ownerCookie });
    assert.equal(adminView.status, 200);
    const claudeMode = adminView.data.providerModes.find((m: { provider: string }) => m.provider === "claude");
    assert.equal(claudeMode?.mode, "own");
    assert.equal(claudeMode?.hasCredential, true);
    assert.equal(JSON.stringify(adminView.data).includes(ownSecret), false, "admin must never see user secret");

    // Remove own credential resets to pooled
    const removed = await fx.api("/v1/user/subscriptions/claude", { method: "DELETE", cookie: userCookie });
    assert.equal(removed.status, 200);
    assert.equal(removed.data.subscription.mode, "pooled");
  } finally {
    mockOwn.close();
    await fx.close();
  }
});
