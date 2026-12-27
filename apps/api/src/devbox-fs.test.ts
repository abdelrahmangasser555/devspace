import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import os from "node:os";
import path from "node:path";
import { mkdtemp } from "node:fs/promises";
import pg from "pg";
import { localBaseUrl, reserveLocalPort, resetTestDatabase } from "./test-harness.js";
import { buildApp } from "./app.js";
import { seedDemoData } from "./seed-demo.js";

process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-test";

let base = "";
let pool: pg.Pool;
let closeApp: () => Promise<void>;
let jojoPassword = "";

function cookieFrom(response: Response): string {
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  const session = cookies.find((value) => value.startsWith("better-auth.session_token="));
  return session ? session.split(";")[0] : "";
}

async function api(p: string, options: { method?: string; cookie?: string; body?: unknown } = {}) {
  const response = await fetch(base + p, {
    method: options.method ?? "GET",
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.cookie ? { cookie: options.cookie } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let json: any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  return { status: response.status, json, cookie: cookieFrom(response) };
}

before(async () => {
  process.env.DEVSPACE_WORKSPACE_ROOT = await mkdtemp(path.join(os.tmpdir(), "devspace-fs-test-"));
  const databaseUrl = await resetTestDatabase(import.meta.url);
  pool = new pg.Pool({ connectionString: databaseUrl });
  const seeded = await seedDemoData(pool);
  jojoPassword = seeded.users.find((user) => user.email === "jojo@devspace.local")?.password ?? "";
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

test("devbox file system lists seeded projects, navigates, creates, edits and deletes", async () => {
  const dev = (await api("/api/auth/sign-in/email", { method: "POST", body: { email: "jojo@devspace.local", password: jojoPassword } })).cookie;
  const root = await api("/v1/devbox/fs/list?path=/", { cookie: dev });
  assert.equal(root.status, 200, JSON.stringify(root.json));
  const names = root.json.entries.map((e: any) => e.name);
  for (const p of ["bbs", "fitness-coach", "devspace"]) assert.ok(names.includes(p), p);
  assert.ok(root.json.entries.every((e: any) => e.kind === "project"));
  const devspace = root.json.entries.find((e: any) => e.name === "devspace");
  assert.equal(typeof devspace.branch, "string");

  const apps = await api("/api/devbox/fs/list?path=/devspace/apps", { cookie: dev });
  assert.equal(apps.status, 200);
  assert.ok(apps.json.entries.some((e: any) => e.name === "dev-box" && e.kind === "folder"));

  const tree = await api("/v1/devbox/fs/tree?depth=3", { cookie: dev });
  assert.equal(tree.status, 200);
  assert.ok(tree.json.tree.length >= 3);

  const mk = await api("/v1/devbox/fs/mkdir", { method: "POST", cookie: dev, body: { path: "/devspace", name: "notes" } });
  assert.equal(mk.status, 201, JSON.stringify(mk.json));
  const dup = await api("/v1/devbox/fs/mkdir", { method: "POST", cookie: dev, body: { path: "/devspace", name: "notes" } });
  assert.equal(dup.status, 409);

  const created = await api("/v1/devbox/fs/file", { method: "POST", cookie: dev, body: { path: "/devspace/notes", name: "todo.md", content: "# Todo\n", createOnly: true } });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const saved = await api("/v1/devbox/fs/file", { method: "POST", cookie: dev, body: { path: "/devspace/notes/todo.md", content: "# Todo\n- ship v5\n" } });
  assert.equal(saved.status, 200);
  const read = await api("/v1/devbox/fs/file?path=/devspace/notes/todo.md", { cookie: dev });
  assert.equal(read.json.content, "# Todo\n- ship v5\n");
  assert.equal(read.json.language, "markdown");

  const image = await api("/v1/devbox/fs/file?path=/bbs/media/poster.png", { cookie: dev });
  assert.equal(image.status, 200, JSON.stringify(image.json));
  assert.equal(image.json.previewKind, "image");
  assert.ok(typeof image.json.contentBase64 === "string" && image.json.contentBase64.length > 10);

  const del = await api("/v1/devbox/fs?path=/devspace/notes", { method: "DELETE", cookie: dev });
  assert.equal(del.status, 200);
  const gone = await api("/v1/devbox/fs/list?path=/devspace/notes", { cookie: dev });
  assert.equal(gone.status, 404);
});

test("devbox file system rejects traversal and requires sign-in", async () => {
  const anon = await api("/v1/devbox/fs/list?path=/");
  assert.equal(anon.status, 401);
  const dev = (await api("/api/auth/sign-in/email", { method: "POST", body: { email: "jojo@devspace.local", password: jojoPassword } })).cookie;
  for (const bad of ["/../etc", "/devspace/../../etc", "/devspace/..%2F.."]) {
    const res = await api("/v1/devbox/fs/list?path=" + encodeURIComponent(bad), { cookie: dev });
    assert.ok(res.status === 400 || res.status === 404, bad + " -> " + res.status);
  }
  const escape = await api("/v1/devbox/fs/mkdir", { method: "POST", cookie: dev, body: { path: "/devspace", name: "../escape" } });
  assert.equal(escape.status, 400);
  const rootDelete = await api("/v1/devbox/fs?path=/", { method: "DELETE", cookie: dev });
  assert.equal(rootDelete.status, 400);
});
