import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import pg from "pg";
import { mintDevspaceToken, newId } from "@devspace/db";
import { buildZip, resolveInstalledSkill } from "@devspace/skills-kit";
import { localBaseUrl, reserveLocalPort, resetTestDatabase } from "./test-harness.js";
import { cacheClear } from "./skills/cache.js";
import { resetSkillRateLimits } from "./skills/rate-limit.js";
import { seedCuratedSkills } from "./skills/seed.js";
import { userWorkspaceRoot } from "./skills/workspace.js";

process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-test";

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
  options: { method?: string; cookie?: string; token?: string; body?: unknown } = {},
) {
  const response = await fetch(`${base}${pathName}`, {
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
  return { status: response.status, json, cookie: cookieFrom(response) };
}

async function createUser(email: string, password: string, options: { owner?: boolean; admin?: boolean } = {}) {
  const { hashPassword } = await import("better-auth/crypto");
  const userId = newId("usr");
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, "regionId", "isOwner", "devboxEnabled")
     VALUES ($1,$2,$3,TRUE,$4,'roushdy',$5,TRUE)`,
    [userId, email, email, options.owner ? "owner" : "developer", Boolean(options.owner)],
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
  if (options.admin && !options.owner) {
    await pool.query(`INSERT INTO user_roles (user_id, role_id, assigned_by) VALUES ($1,'role_administrator',$1)`, [userId]);
  }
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
  workspaceRoot = await mkdtemp(path.join(os.tmpdir(), "devspace-skills-"));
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
  cacheClear();
  resetSkillRateLimits();
  const seeded = await seedCuratedSkills(pool);
  assert.ok(seeded >= 12, `expected at least 12 curated skills, got ${seeded}`);
});

after(async () => {
  await closeApp?.();
});

test("C9 unauthenticated catalogue is 401", async () => {
  const res = await api("/v1/skills/catalogue");
  assert.equal(res.status, 401);
});

test("C10 curated catalogue lists at least 12 public approved skills", async () => {
  const user = await createUser("skills-cat@devspace.test", "skills-pass-cat");
  const listed = await api("/v1/skills/catalogue", { cookie: user.cookie });
  assert.equal(listed.status, 200, JSON.stringify(listed.json));
  const skills = (listed.json?.skills as unknown[]) ?? [];
  assert.ok(skills.length >= 12);
  for (const skill of skills as Array<{ origin: string; status: string; visibility: string }>) {
    assert.equal(skill.origin, "curated");
    assert.equal(skill.status, "approved");
    assert.equal(skill.visibility, "public");
  }
  const search = await api("/v1/skills/catalogue?q=review", { cookie: user.cookie });
  assert.equal(search.status, 200);
  assert.ok(((search.json?.skills as unknown[]) ?? []).length >= 1);
});

test("C2 G3 Code and Devsist resolve the same installed skill bytes", async () => {
  const user = await createUser("skills-resolve@devspace.test", "skills-pass-resolve");
  const listed = await api("/v1/skills/catalogue", { cookie: user.cookie });
  const first = (listed.json?.skills as Array<{ id: string; slug: string }>)[0];
  const installed = await api(`/v1/skills/catalogue/${first.id}/install`, { method: "POST", token: user.token });
  assert.equal(installed.status, 200, JSON.stringify(installed.json));
  const root = userWorkspaceRoot(user.userId);
  const resolved = await resolveInstalledSkill(root, first.slug);
  const claude = resolved.consumers.find((c) => c.consumer === "g3-code-claude");
  const devsist = resolved.consumers.find((c) => c.consumer === "devist-agents");
  assert.ok(claude && devsist);
  assert.equal(claude.bytes, resolved.canonical);
  assert.equal(devsist.bytes, resolved.canonical);
  assert.equal(claude.bytes, devsist.bytes);
  assert.ok(claude.symlinkTarget);
  assert.ok(devsist.symlinkTarget);
  const canonicalPath = path.join(root, ".devspace", "skills", first.slug, "SKILL.md");
  const claudePath = path.join(root, ".claude", "skills", first.slug, "SKILL.md");
  const agentsPath = path.join(root, ".agents", "skills", first.slug, "SKILL.md");
  assert.equal(await readFile(claudePath, "utf8"), await readFile(canonicalPath, "utf8"));
  assert.equal(await readFile(agentsPath, "utf8"), await readFile(canonicalPath, "utf8"));
});

test("C9 private uploads never appear in the public list and cannot be read by another user", async () => {
  const alice = await createUser("skills-alice@devspace.test", "skills-pass-alice");
  const bob = await createUser("skills-bob@devspace.test", "skills-pass-bob");
  const uploaded = await api("/v1/skills/upload", {
    method: "POST",
    cookie: alice.cookie,
    body: {
      filename: "SKILL.md",
      content: `---
name: alice-private
description: Alice's private skill for authz tests.
---
Do not share.
`,
    },
  });
  assert.equal(uploaded.status, 200, JSON.stringify(uploaded.json));
  const skill = uploaded.json?.skill as { id: string; status: string; visibility: string };
  assert.equal(skill.status, "draft");
  assert.equal(skill.visibility, "private");

  const publicList = await api("/v1/skills/catalogue", { cookie: bob.cookie });
  const slugs = ((publicList.json?.skills as Array<{ slug: string }>) ?? []).map((row) => row.slug);
  assert.equal(slugs.includes("alice-private"), false);

  const stolen = await api(`/v1/skills/catalogue/${skill.id}`, { cookie: bob.cookie });
  assert.equal(stolen.status, 404);

  const own = await api(`/v1/skills/catalogue/${skill.id}`, { cookie: alice.cookie });
  assert.equal(own.status, 200);
});

test("C4 upload rejects zip-slip, symlink, oversized, and disallowed files", async () => {
  const user = await createUser("skills-sec@devspace.test", "skills-pass-sec");
  resetSkillRateLimits();

  const slip = buildZip([{ name: "../etc/passwd", data: Buffer.from("nope") }], { allowUnsafeName: true });
  const slipRes = await api("/v1/skills/upload", {
    method: "POST",
    cookie: user.cookie,
    body: { filename: "evil.zip", zipBase64: slip.toString("base64") },
  });
  assert.equal(slipRes.status, 400);
  assert.equal(slipRes.json?.code, "zip_slip");

  const link = buildZip([{ name: "link.md", data: Buffer.from("/etc/passwd"), symlink: true }], { unixSymlink: true });
  const linkRes = await api("/v1/skills/upload", {
    method: "POST",
    cookie: user.cookie,
    body: { filename: "link.zip", zipBase64: link.toString("base64") },
  });
  assert.equal(linkRes.status, 400);
  assert.equal(linkRes.json?.code, "symlink_rejected");

  const script = buildZip([
    { name: "SKILL.md", data: Buffer.from("---\nname: bad-bin\ndescription: A skill that ships a blocked helper.\n---\nNo.\n") },
    { name: "run.sh", data: Buffer.from("#!/bin/sh\necho pwned\n") },
  ]);
  const scriptRes = await api("/v1/skills/upload", {
    method: "POST",
    cookie: user.cookie,
    body: { filename: "script.zip", zipBase64: script.toString("base64") },
  });
  assert.equal(scriptRes.status, 400);

  const huge = Buffer.alloc(1024 * 1024 + 8, 1);
  huge.write("PK\x03\x04", 0);
  const hugeRes = await api("/v1/skills/upload", {
    method: "POST",
    cookie: user.cookie,
    body: { filename: "huge.zip", zipBase64: huge.toString("base64") },
  });
  assert.equal(hugeRes.status, 400);
  assert.equal(hugeRes.json?.code, "too_large");

  const audits = await pool.query(`SELECT action, detail FROM skill_audit WHERE actor_user_id = $1 AND action = 'upload_rejected'`, [
    user.userId,
  ]);
  assert.ok(audits.rowCount && audits.rowCount >= 2);
});

test("upload, publish, approve, and install work for the owner", async () => {
  const owner = await createUser("skills-owner@devspace.test", "skills-pass-owner", { owner: true });
  const user = await createUser("skills-pub@devspace.test", "skills-pass-pub");
  resetSkillRateLimits();
  const uploaded = await api("/v1/skills/upload", {
    method: "POST",
    cookie: user.cookie,
    body: {
      filename: "notes.mdc",
      content: `---
description: Cursor rule that asks for a tidy README.
globs:
  - README.md
alwaysApply: false
---
Write a short README.
`,
      sourceFormat: "cursor_mdc",
    },
  });
  assert.equal(uploaded.status, 200, JSON.stringify(uploaded.json));
  const id = (uploaded.json?.skill as { id: string }).id;
  const published = await api(`/v1/skills/${id}/publish`, { method: "POST", cookie: user.cookie });
  assert.equal(published.status, 200);
  assert.equal((published.json?.skill as { status: string }).status, "pending");

  const pendingPublic = await api("/v1/skills/catalogue", { cookie: user.cookie });
  const pendingSlugs = ((pendingPublic.json?.skills as Array<{ id: string }>) ?? []).map((row) => row.id);
  assert.equal(pendingSlugs.includes(id), false);

  const pendingAdmin = await api("/v1/admin/skills/pending", { cookie: owner.cookie });
  assert.equal(pendingAdmin.status, 200, JSON.stringify(pendingAdmin.json));
  assert.ok(((pendingAdmin.json?.skills as Array<{ id: string }>) ?? []).some((row) => row.id === id));

  const approved = await api(`/v1/admin/skills/${id}/approve`, { method: "POST", cookie: owner.cookie });
  assert.equal(approved.status, 200);
  assert.equal((approved.json?.skill as { status: string }).status, "approved");

  const after = await api("/v1/skills/catalogue", { cookie: user.cookie });
  assert.ok(((after.json?.skills as Array<{ id: string }>) ?? []).some((row) => row.id === id));
});

test("C6 list, search, detail, and installed stay within the query budget", async () => {
  const user = await createUser("skills-n1@devspace.test", "skills-pass-n1");
  const listed = await api("/v1/skills/catalogue", { cookie: user.cookie });
  const first = (listed.json?.skills as Array<{ id: string }>)[0];
  await api(`/v1/skills/catalogue/${first.id}/install`, { method: "POST", cookie: user.cookie });

  const original = pool.query.bind(pool);
  const queries: string[] = [];
  pool.query = ((...args: unknown[]) => {
    queries.push(String(args[0]));
    return original(...(args as Parameters<typeof original>));
  }) as typeof pool.query;

  try {
    cacheClear();
    const skillQueries = () => queries.filter((sql) => /skills_catalogue|skill_installs/i.test(sql));

    queries.length = 0;
    await api("/v1/skills/catalogue", { cookie: user.cookie });
    assert.ok(skillQueries().length <= 3, `list used ${skillQueries().length} skill queries`);

    queries.length = 0;
    await api("/v1/skills/catalogue?q=review", { cookie: user.cookie });
    assert.ok(skillQueries().length <= 3, `search used ${skillQueries().length} skill queries`);

    queries.length = 0;
    await api(`/v1/skills/catalogue/${first.id}`, { cookie: user.cookie });
    assert.ok(skillQueries().length <= 2, `detail used ${skillQueries().length} skill queries`);

    queries.length = 0;
    await api("/v1/skills/installed", { cookie: user.cookie });
    assert.ok(skillQueries().length <= 3, `installed used ${skillQueries().length} skill queries`);
  } finally {
    pool.query = original;
  }
});
