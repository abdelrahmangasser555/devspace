import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import pg from "pg";
import { mintDevspaceToken, newId } from "@devspace/db";
import { checkBrainLinks, expectedProjectTree, expectedUserTree, flattenTree, listBrainTree } from "@devspace/brain-kit";
import { localBaseUrl, reserveLocalPort, resetTestDatabase } from "./test-harness.js";
import { resetBrainRateLimits } from "./brain/rate-limit.js";
import { userWorkspaceRoot } from "./skills/workspace.js";

process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-test";
process.env.GATEWAY_INTERNAL_SECRET ??= "test-gateway-secret";

let TEST_DB = "";
let base = "";
let pool: pg.Pool;
let closeApp: () => Promise<void>;
let workspaceRoot = "";

type Json = Record<string, unknown>;

function cookieFrom(response: Response): string {
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  const session = cookies.find((value) => value.startsWith("better-auth.session_token="));
  return session ? session.split(";")[0] : "";
}

async function api(
  pathName: string,
  options: { method?: string; cookie?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {},
) {
  const response = await fetch(`${base}${pathName}`, {
    method: options.method ?? "GET",
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.cookie ? { cookie: options.cookie } : {}),
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...options.headers,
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
  return { status: response.status, json, cookie: cookieFrom(response) };
}

async function createUser(email: string, password: string) {
  const { hashPassword } = await import("better-auth/crypto");
  const userId = newId("usr");
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, "regionId", "devboxEnabled")
     VALUES ($1,$2,$3,TRUE,'developer','roushdy',TRUE)`,
    [userId, email.split("@")[0], email],
  );
  await pool.query(`INSERT INTO user_emails (id, user_id, email, is_primary) VALUES ($1,$2,$3,TRUE)`, [
    newId("eml"),
    userId,
    email,
  ]);
  await pool.query(
    `INSERT INTO account (id, "accountId", "providerId", "userId", password) VALUES ($1,$2,'credential',$2,$3)`,
    [newId("acc"), userId, await hashPassword(password)],
  );
  await pool.query(`INSERT INTO user_auth_methods (user_id, provider_id, enabled) VALUES ($1,'password',TRUE)`, [userId]);
  const signed = await api("/api/auth/sign-in/email", { method: "POST", body: { email, password } });
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  const minted = mintDevspaceToken();
  await pool.query(
    `INSERT INTO devspace_tokens (id, user_id, name, token_prefix, token_hash) VALUES ($1,$2,'test',$3,$4)`,
    [newId("tok"), userId, minted.prefix, minted.hash],
  );
  return { userId, cookie: signed.cookie, token: minted.token };
}

before(async () => {
  workspaceRoot = await mkdtemp(path.join(os.tmpdir(), "devspace-brain-api-"));
  process.env.DEVSPACE_WORKSPACE_ROOT = workspaceRoot;
  TEST_DB = await resetTestDatabase(import.meta.url);
  const port = await reserveLocalPort();
  base = localBaseUrl(port);
  pool = new pg.Pool({ connectionString: TEST_DB, max: 10 });
  const { buildApp } = await import("./app.js");
  const built = await buildApp({ pool });
  await built.app.listen({ port, host: "127.0.0.1" });
  closeApp = async () => {
    await built.app.close();
    await pool.end();
  };
  resetBrainRateLimits();
});

after(async () => {
  await closeApp?.();
});

test("C1 scaffold snapshot for a new user and project", async () => {
  const user = await createUser("brain-c1@devspace.test", "brain-pass-c1");
  const ensured = await api("/v1/brain/ensure", { method: "POST", cookie: user.cookie, body: {} });
  assert.equal(ensured.status, 200, JSON.stringify(ensured.json));
  const created = await api("/v1/brain/projects", {
    method: "POST",
    cookie: user.cookie,
    body: { name: "DevTok", slug: "devtok" },
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const root = userWorkspaceRoot(user.userId);
  const tree = flattenTree(await listBrainTree(root)).sort();
  for (const expected of expectedUserTree()) assert.ok(tree.includes(expected), `missing ${expected}`);
  for (const expected of expectedProjectTree("devtok")) assert.ok(tree.includes(expected), `missing ${expected}`);
  const agents = await readFile(path.join(root, ".devspace/brain/AGENTS.md"), "utf8");
  assert.match(agents, /append-only/);
  const claude = await readFile(path.join(root, ".claude/brain/AGENTS.md"), "utf8");
  assert.equal(claude, agents);
});

test("C2 daily logs are append-only; rewrite is rejected", async () => {
  const user = await createUser("brain-c2@devspace.test", "brain-pass-c2");
  await api("/v1/brain/projects", { method: "POST", cookie: user.cookie, body: { name: "DevTok", slug: "devtok" } });
  const first = await api("/v1/brain/logs", {
    method: "POST",
    cookie: user.cookie,
    body: { project: "devtok", day: "2026-12-31", kind: "task", body: "Opened the PR." },
  });
  assert.equal(first.status, 200, JSON.stringify(first.json));
  const second = await api("/v1/brain/logs", {
    method: "POST",
    cookie: user.cookie,
    body: { project: "devtok", day: "2026-12-31", kind: "pr_opened", body: "PR #16 opened." },
  });
  assert.equal(second.status, 200, JSON.stringify(second.json));
  const rewrite = await api("/v1/brain/logs/2026-12-31", { method: "PUT", cookie: user.cookie, body: { markdown: "# no" } });
  assert.equal(rewrite.status, 409);
  assert.equal(rewrite.json?.code, "append_only");
  const onDisk = await readFile(path.join(userWorkspaceRoot(user.userId), ".devspace/brain/devtok/daily/2026-12-31.md"), "utf8");
  assert.match(onDisk, /Opened the PR/);
  assert.match(onDisk, /PR #16 opened/);
});

test("C3 MCP backing routes work end to end with a bearer token", async () => {
  const user = await createUser("brain-c3@devspace.test", "brain-pass-c3");
  await api("/v1/brain/ensure", { method: "POST", token: user.token, body: {} });
  const created = await api("/v1/brain/projects", {
    method: "POST",
    token: user.token,
    body: { name: "DevTok", slug: "devtok" },
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const read = await api("/v1/brain/file?path=README.md", { token: user.token });
  assert.equal(read.status, 200, JSON.stringify(read.json));
  const listed = await api("/v1/brain/projects", { token: user.token });
  assert.equal(listed.status, 200);
  const appended = await api("/v1/brain/logs", {
    method: "POST",
    token: user.token,
    body: { project: "devtok", kind: "task", body: "zxqvbrainsearch unique token", source: "agent" },
  });
  assert.equal(appended.status, 200, JSON.stringify(appended.json));
  const searched = await api("/v1/brain/search?q=zxqvbrainsearch", { token: user.token });
  assert.equal(searched.status, 200, JSON.stringify(searched.json));
  assert.ok(((searched.json?.hits as unknown[]) ?? []).length >= 1);
  const updated = await api("/v1/brain/projects/devtok", {
    method: "PATCH",
    token: user.token,
    body: { overview: "# Overview\n\nA learning feed.\n", status: "building" },
  });
  assert.equal(updated.status, 200, JSON.stringify(updated.json));
  const money = await api("/v1/brain/money", {
    method: "POST",
    token: user.token,
    body: { project: "devtok", direction: "out", amountMinor: 199, category: "subscription", note: "hosting" },
  });
  assert.equal(money.status, 200, JSON.stringify(money.json));
  const digest = await api("/internal/brain/digest/run", {
    method: "POST",
    headers: { "x-devspace-gateway-secret": "test-gateway-secret" },
    body: { day: "2026-12-31" },
  });
  assert.equal(digest.status, 200, JSON.stringify(digest.json));
  const got = await api("/v1/brain/digests?limit=5", { token: user.token });
  assert.equal(got.status, 200);
});

test("C7 list, search, detail, digest, and money stay within the query budget", async () => {
  const user = await createUser("brain-n1@devspace.test", "brain-pass-n1");
  await api("/v1/brain/projects", { method: "POST", cookie: user.cookie, body: { name: "DevTok", slug: "devtok" } });
  await api("/v1/brain/logs", {
    method: "POST",
    cookie: user.cookie,
    body: { project: "devtok", kind: "note", body: "indexed note" },
  });
  const original = pool.query.bind(pool);
  const queries: string[] = [];
  pool.query = ((...args: unknown[]) => {
    queries.push(String(args[0]));
    return original(...(args as Parameters<typeof original>));
  }) as typeof pool.query;
  try {
    const brainQueries = () => queries.filter((sql) => /brain_/i.test(sql));
    queries.length = 0;
    await api("/v1/brain/projects", { cookie: user.cookie });
    assert.ok(brainQueries().length <= 3, `list used ${brainQueries().length}`);
    queries.length = 0;
    await api("/v1/brain/search?q=indexed", { cookie: user.cookie });
    assert.ok(brainQueries().length <= 3, `search used ${brainQueries().length}`);
    queries.length = 0;
    await api("/v1/brain/projects/devtok", { cookie: user.cookie });
    assert.ok(brainQueries().length <= 2, `detail used ${brainQueries().length}`);
    queries.length = 0;
    await api("/v1/brain/digests", { cookie: user.cookie });
    assert.ok(brainQueries().length <= 3, `digests used ${brainQueries().length}`);
    queries.length = 0;
    await api("/v1/brain/money", { cookie: user.cookie });
    assert.ok(brainQueries().length <= 3, `money used ${brainQueries().length}`);
  } finally {
    pool.query = original;
  }
});

test("C9 generated links resolve after journal and digest writes", async () => {
  const user = await createUser("brain-c9@devspace.test", "brain-pass-c9");
  await api("/v1/brain/projects", { method: "POST", cookie: user.cookie, body: { name: "DevTok", slug: "devtok" } });
  await api("/v1/brain/logs", {
    method: "POST",
    cookie: user.cookie,
    body: { project: "devtok", day: "2026-12-29", kind: "task", body: "Linked." },
  });
  await api("/internal/brain/digest/run", {
    method: "POST",
    headers: { "x-devspace-gateway-secret": "test-gateway-secret" },
    body: { day: "2026-12-29" },
  });
  const broken = await checkBrainLinks(userWorkspaceRoot(user.userId));
  assert.deepEqual(broken, []);
});

test("C10 authz, path traversal, size, sanitisation, and audit", async () => {
  const user = await createUser("brain-c10@devspace.test", "brain-pass-c10");
  const other = await createUser("brain-c10b@devspace.test", "brain-pass-c10b");
  await api("/v1/brain/projects", { method: "POST", cookie: user.cookie, body: { name: "Secret", slug: "secret-app" } });
  const unauth = await api("/v1/brain");
  assert.equal(unauth.status, 401);
  const otherList = await api("/v1/brain/projects/secret-app", { cookie: other.cookie });
  assert.equal(otherList.status, 404);
  const traversal = await api("/v1/brain/file?path=../skills/x.md", { cookie: user.cookie });
  assert.equal(traversal.status, 400);
  const nul = await api("/v1/brain/file?path=foo%00.md", { cookie: user.cookie });
  assert.equal(nul.status, 400);
  const huge = await api("/v1/brain/logs", {
    method: "POST",
    cookie: user.cookie,
    body: { kind: "note", body: "x".repeat(20 * 1024) },
  });
  assert.equal(huge.status, 413);
  const dirty = await api("/v1/brain/logs", {
    method: "POST",
    cookie: user.cookie,
    body: { kind: "note", body: "ok\u0000secret" },
  });
  assert.equal(dirty.status, 200, JSON.stringify(dirty.json));
  const audits = await pool.query(`SELECT action FROM brain_audit WHERE user_id = $1`, [user.userId]);
  assert.ok((audits.rowCount ?? 0) >= 1);
});

test("Explorer mkdir auto-creates a brain project", async () => {
  const user = await createUser("brain-mkdir@devspace.test", "brain-pass-mkdir");
  await api("/v1/brain/ensure", { method: "POST", cookie: user.cookie, body: {} });
  const mkdir = await api("/v1/devbox/fs/mkdir", {
    method: "POST",
    cookie: user.cookie,
    body: { path: "/", name: "fresh-app" },
  });
  assert.ok(mkdir.status === 201 || mkdir.status === 200, JSON.stringify(mkdir.json));
  const listed = await api("/v1/brain/projects", { cookie: user.cookie });
  const slugs = ((listed.json?.projects as Array<{ slug: string }>) ?? []).map((row) => row.slug);
  assert.ok(slugs.includes("fresh-app"), JSON.stringify(listed.json));
});

test("idempotent event ingest does not duplicate a log line", async () => {
  const user = await createUser("brain-idem@devspace.test", "brain-pass-idem");
  await api("/v1/brain/projects", { method: "POST", cookie: user.cookie, body: { name: "DevTok", slug: "devtok" } });
  const body = {
    project: "devtok",
    kind: "g3_session",
    body: "Thread finished.",
    idempotencyKey: "thread_abc",
  };
  const a = await api("/v1/brain/events", { method: "POST", cookie: user.cookie, body });
  const b = await api("/v1/brain/events", { method: "POST", cookie: user.cookie, body });
  assert.equal(a.status, 200, JSON.stringify(a.json));
  assert.equal(b.status, 200, JSON.stringify(b.json));
  assert.equal((a.json?.entry as { id: string }).id, (b.json?.entry as { id: string }).id);
});
