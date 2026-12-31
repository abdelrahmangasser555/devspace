import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import pg from "pg";
import { mintDevspaceToken, newId } from "@devspace/db";
import { localBaseUrl, reserveLocalPort, resetTestDatabase } from "./test-harness.js";
import { resetStudioRateLimits } from "./studio/rate-limit.js";
import { scheduleStudioDrain, studioIdleSnapshot } from "./studio/jobs.js";
import { insertJob } from "./studio/store.js";
import { userWorkspaceRoot } from "./skills/workspace.js";

process.env.NODE_ENV = "test";
process.env.STUDIO_EXECUTOR = "inline";
process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-test";
process.env.GATEWAY_INTERNAL_SECRET ??= "test-gateway-secret";
process.env.DEVSPACE_STUDIO_OCR = "";
process.env.DEVSPACE_STUDIO_WHISPER = "";
process.env.DEVSPACE_STUDIO_BG_REMOVE = "";

let TEST_DB = "";
let base = "";
let pool: pg.Pool;
let closeApp: () => Promise<void>;
let workspaceRoot = "";

type Json = Record<string, unknown>;

function tinyPng(): Buffer {
  return Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
}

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
  return { status: response.status, json, cookie: cookieFrom(response), text, headers: response.headers };
}

async function createUser(email: string, password: string) {
  const { hashPassword } = await import("better-auth/crypto");
  const userId = newId("usr");
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, "regionId", "devboxEnabled")
     VALUES ($1,$2,$3,TRUE,'developer','roushdy',TRUE)`,
    [userId, email, email],
  );
  await pool.query(`INSERT INTO user_emails (id, user_id, email, is_primary) VALUES ($1,$2,$3,TRUE)`, [newId("eml"), userId, email]);
  await pool.query(
    `INSERT INTO account (id, "accountId", "providerId", "userId", password) VALUES ($1,$2,'credential',$2,$3)`,
    [newId("acc"), userId, await hashPassword(password)],
  );
  await pool.query(`INSERT INTO user_auth_methods (user_id, provider_id, enabled) VALUES ($1,'password',TRUE)`, [userId]);
  const signed = await api("/api/auth/sign-in/email", { method: "POST", body: { email, password } });
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  const minted = mintDevspaceToken();
  await pool.query(`INSERT INTO devspace_tokens (id, user_id, name, token_prefix, token_hash) VALUES ($1,$2,'test',$3,$4)`, [
    newId("tok"),
    userId,
    minted.prefix,
    minted.hash,
  ]);
  return { userId, cookie: signed.cookie, token: minted.token };
}

async function waitJob(cookie: string, jobId: string, timeoutMs = 60_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await api(`/v1/studio/jobs/${jobId}`, { cookie });
    const job = res.json?.job as { state?: string; error?: string; outputPath?: string } | undefined;
    if (job?.state === "succeeded" || job?.state === "failed" || job?.state === "cancelled") return res;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`job ${jobId} did not finish`);
}

before(async () => {
  workspaceRoot = await (await import("node:fs/promises")).mkdtemp(path.join(os.tmpdir(), "devspace-extra-"));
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
  resetStudioRateLimits();
});

after(async () => {
  await closeApp?.();
});

test("X6 idle snapshot has no interval", () => {
  const snap = studioIdleSnapshot();
  assert.equal(snap.hasInterval, false);
  assert.equal(snap.running, 0);
});

test("X1 API documents export golden", { timeout: 60_000 }, async () => {
  resetStudioRateLimits();
  const user = await createUser("extra-docs@devspace.test", "pass-docs");
  const created = await api("/v1/studio/documents", {
    method: "POST",
    cookie: user.cookie,
    body: { title: "Golden", markdown: "# Hello golden\n\nA known phrase lives here.\n" },
  });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  const id = (created.json?.document as { id: string }).id;
  const started = Date.now();
  const job = await api(`/v1/studio/documents/${id}/export`, {
    method: "POST",
    cookie: user.cookie,
    body: { formats: ["html", "pdf", "docx"] },
  });
  assert.equal(job.status, 200, JSON.stringify(job.json));
  const done = await waitJob(user.cookie, (job.json?.job as { id: string }).id);
  assert.equal((done.json?.job as { state: string }).state, "succeeded", JSON.stringify(done.json));
  console.log(`API documents export wallMs=${Date.now() - started}`);
});

test("X2 API diagrams validate and render", { timeout: 60_000 }, async () => {
  resetStudioRateLimits();
  const user = await createUser("extra-diag@devspace.test", "pass-diag");
  const bad = await api("/v1/studio/diagrams/validate", { method: "POST", cookie: user.cookie, body: { source: "flowchart LR\n  a-" } });
  assert.equal(bad.status, 200);
  assert.equal(bad.json?.ok, false);
  const created = await api("/v1/studio/diagrams", {
    method: "POST",
    cookie: user.cookie,
    body: { title: "Flow", source: "flowchart LR\n  a-->b\n" },
  });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  const id = (created.json?.diagram as { id: string }).id;
  const job = await api(`/v1/studio/diagrams/${id}/render`, { method: "POST", cookie: user.cookie, body: { formats: ["svg", "png"] } });
  const done = await waitJob(user.cookie, (job.json?.job as { id: string }).id);
  assert.equal((done.json?.job as { state: string }).state, "succeeded", JSON.stringify(done.json));
});

test("X3 API data query and blocked SQL", { timeout: 60_000 }, async () => {
  resetStudioRateLimits();
  const user = await createUser("extra-data@devspace.test", "pass-data");
  const root = userWorkspaceRoot(user.userId);
  await mkdir(path.join(root, "tables"), { recursive: true });
  await writeFile(path.join(root, "tables", "sales.csv"), "month,revenue\n1,10\n2,20\n3,30\n4,40\n");
  const blocked = await api("/v1/studio/data/query", {
    method: "POST",
    cookie: user.cookie,
    body: { path: "/workspaces/tables/sales.csv", sql: "COPY input TO '/tmp/x.csv'" },
  });
  assert.ok([400, 413].includes(blocked.status), JSON.stringify(blocked.json));
  const attach = await api("/v1/studio/data/query", {
    method: "POST",
    cookie: user.cookie,
    body: { path: "/workspaces/tables/sales.csv", sql: "ATTACH 'http://evil/db'" },
  });
  assert.equal(attach.status, 400);
  const job = await api("/v1/studio/data/query", {
    method: "POST",
    cookie: user.cookie,
    body: { path: "/workspaces/tables/sales.csv", sql: "SELECT * FROM input" },
  });
  assert.equal(job.status, 200, JSON.stringify(job.json));
  const done = await waitJob(user.cookie, (job.json?.job as { id: string }).id);
  assert.equal((done.json?.job as { state: string }).state, "succeeded", JSON.stringify(done.json));
});

test("X4 API image transform", { timeout: 60_000 }, async () => {
  resetStudioRateLimits();
  const user = await createUser("extra-img@devspace.test", "pass-img");
  const root = userWorkspaceRoot(user.userId);
  await mkdir(path.join(root, "pics"), { recursive: true });
  await writeFile(path.join(root, "pics", "a.png"), tinyPng());
  const job = await api("/v1/studio/images/transform", {
    method: "POST",
    cookie: user.cookie,
    body: { path: "/workspaces/pics/a.png", width: 32, height: 32, format: "jpeg" },
  });
  assert.equal(job.status, 200, JSON.stringify(job.json));
  const done = await waitJob(user.cookie, (job.json?.job as { id: string }).id);
  assert.equal((done.json?.job as { state: string }).state, "succeeded", JSON.stringify(done.json));
});

test("X5 API audio waveform; whisper off", { timeout: 60_000 }, async () => {
  resetStudioRateLimits();
  const user = await createUser("extra-aud@devspace.test", "pass-aud");
  const root = userWorkspaceRoot(user.userId);
  await mkdir(path.join(root, "audio"), { recursive: true });
  const { generateSyntheticTone } = await import("@devspace/studio-kit");
  await generateSyntheticTone(path.join(root, "audio", "a.wav"), 1, 440);
  const job = await api("/v1/studio/audio/waveform", {
    method: "POST",
    cookie: user.cookie,
    body: { path: "/workspaces/audio/a.wav", points: 16 },
  });
  assert.equal(job.status, 200, JSON.stringify(job.json));
  const done = await waitJob(user.cookie, (job.json?.job as { id: string }).id);
  assert.equal((done.json?.job as { state: string }).state, "succeeded", JSON.stringify(done.json));
  const whisper = await api("/v1/studio/audio/transcribe", {
    method: "POST",
    cookie: user.cookie,
    body: { path: "/workspaces/audio/a.wav" },
  });
  assert.equal(whisper.status, 400, JSON.stringify(whisper.json));
  assert.equal(whisper.json?.code, "unsupported_conversion");
});

test("X7 flood extra jobs does not exhaust pool or starve other users", { timeout: 30_000 }, async () => {
  resetStudioRateLimits();
  const a = await createUser("extra-flood-a@devspace.test", "pass-a");
  const b = await createUser("extra-flood-b@devspace.test", "pass-b");
  await api("/v1/studio/documents", { method: "POST", cookie: b.cookie, body: { title: "B" } });
  const times: number[] = [];
  let heavy429 = 0;
  let heavy200 = 0;
  for (let i = 0; i < 20; i++) {
    const res = await api("/v1/studio/documents", {
      method: "POST",
      cookie: a.cookie,
      body: { title: `Flood ${i}`, markdown: "# x\n" },
    });
    if (res.status === 200) {
      const id = (res.json?.document as { id: string }).id;
      const job = await api(`/v1/studio/documents/${id}/export`, {
        method: "POST",
        cookie: a.cookie,
        body: { formats: ["html"] },
      });
      if (job.status === 429) heavy429 += 1;
      else if (job.status === 200) heavy200 += 1;
    }
  }
  for (let i = 0; i < 10; i++) {
    const t0 = Date.now();
    const list = await api("/v1/studio/documents", { cookie: b.cookie });
    times.push(Date.now() - t0);
    assert.equal(list.status, 200);
  }
  times.sort((x, y) => x - y);
  const p95 = times[Math.min(times.length - 1, Math.floor(times.length * 0.95))] ?? 0;
  const waiting = pool.waitingCount;
  const total = pool.totalCount;
  console.log(`X7 extra flood heavy429=${heavy429} heavy200=${heavy200} other p95=${p95} waitingCount=${waiting} totalCount=${total}`);
  assert.ok(heavy429 >= 1, "flooding user should hit 429");
  assert.ok(p95 < 50, `other user p95 ${p95}`);
  assert.equal(waiting, 0);
  assert.ok(total <= 10, `pool total ${total}`);
});

test("X8 extra job timeout and cancel cleanup", { timeout: 20_000 }, async () => {
  resetStudioRateLimits();
  const user = await createUser("extra-to@devspace.test", "pass-to");
  const timed = await insertJob(pool, {
    userId: user.userId,
    kind: "docs_export",
    payload: { __testHangMs: 30_000, __testTimeoutMs: 400 },
  });
  scheduleStudioDrain();
  const done = await waitJob(user.cookie, timed.id, 15_000);
  assert.equal((done.json?.job as { state: string }).state, "failed");
  assert.equal((done.json?.job as { error: string }).error, "timeout");
  assert.equal(studioIdleSnapshot().running, 0);
  const hanging = await insertJob(pool, {
    userId: user.userId,
    kind: "images_transform",
    payload: { __testHangMs: 30_000, __testTimeoutMs: 20_000 },
  });
  scheduleStudioDrain();
  await new Promise((r) => setTimeout(r, 80));
  await api(`/v1/studio/jobs/${hanging.id}/cancel`, { method: "POST", cookie: user.cookie, body: {} });
  const after = await waitJob(user.cookie, hanging.id, 10_000);
  assert.ok(["cancelled", "failed", "succeeded"].includes((after.json?.job as { state: string }).state));
  assert.equal(studioIdleSnapshot().running, 0);
  const leftover = await (await import("node:fs/promises")).readdir(os.tmpdir());
  assert.equal(leftover.filter((n) => n.startsWith(`studio-${timed.id}`) || n.startsWith(`studio-${hanging.id}`)).length, 0);
});

test("X10 Range streaming of a harness-written PNG", { timeout: 60_000 }, async () => {
  resetStudioRateLimits();
  const user = await createUser("extra-range@devspace.test", "pass-range");
  const root = userWorkspaceRoot(user.userId);
  await mkdir(path.join(root, "pics"), { recursive: true });
  await writeFile(path.join(root, "pics", "a.png"), tinyPng());
  const job = await api("/v1/studio/images/transform", {
    method: "POST",
    cookie: user.cookie,
    body: { path: "/workspaces/pics/a.png", width: 32, height: 32, format: "png" },
  });
  const done = await waitJob(user.cookie, (job.json?.job as { id: string }).id);
  assert.equal((done.json?.job as { state: string }).state, "succeeded", JSON.stringify(done.json));
  const output = (done.json?.job as { outputPath: string | null }).outputPath;
  const filePath = output?.endsWith(".png") ? output : `${output ?? "/workspaces/pics"}/out.png`;
  const ticket = await api("/v1/studio/stream-ticket", {
    method: "POST",
    cookie: user.cookie,
    body: { path: filePath.startsWith("/workspaces/") ? filePath : "/workspaces/pics/a.png" },
  });
  assert.equal(ticket.status, 200, JSON.stringify(ticket.json));
  const url = `${base}${(ticket.json as { url: string }).url}`;
  const ranged = await fetch(url, { headers: { Range: "bytes=0-7" } });
  assert.equal(ranged.status, 206);
  assert.match(ranged.headers.get("content-range") ?? "", /bytes 0-7\//);
  const bytes = Buffer.from(await ranged.arrayBuffer());
  assert.equal(bytes.length, 8);
  assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
});

test("X9 traversal and symlink on extra routes", async () => {
  resetStudioRateLimits();
  const user = await createUser("extra-sec@devspace.test", "pass-sec");
  const trav = await api("/v1/studio/data/query", {
    method: "POST",
    cookie: user.cookie,
    body: { path: "/etc/passwd", sql: "SELECT 1" },
  });
  assert.ok([400, 404].includes(trav.status));
  const dots = await api("/v1/studio/images/transform", {
    method: "POST",
    cookie: user.cookie,
    body: { path: "/workspaces/../etc/passwd" },
  });
  assert.ok([400, 404].includes(dots.status));
  const remote = await api("/v1/studio/audio/trim", {
    method: "POST",
    cookie: user.cookie,
    body: { path: "https://evil.example/a.wav", startMs: 0, endMs: 10 },
  });
  assert.ok([400, 404].includes(remote.status));
});

test("X15 document export includes a brain log payload", { timeout: 60_000 }, async () => {
  resetStudioRateLimits();
  const user = await createUser("extra-brain@devspace.test", "pass-brain");
  const created = await api("/v1/studio/documents", { method: "POST", cookie: user.cookie, body: { title: "Log", markdown: "# A\n" } });
  const id = (created.json?.document as { id: string }).id;
  const job = await api(`/v1/studio/documents/${id}/export`, { method: "POST", cookie: user.cookie, body: { formats: ["html"] } });
  const done = await waitJob(user.cookie, (job.json?.job as { id: string }).id);
  assert.equal((done.json?.job as { state: string }).state, "succeeded");
  const logs = await api("/v1/brain/logs", { cookie: user.cookie });
  assert.equal(logs.status, 200, JSON.stringify(logs.json));
  const entries = (logs.json?.entries as Array<{ body?: string; kind?: string }>) ?? [];
  assert.ok(
    entries.some((e) => e.kind === "harness" || /Exported document/i.test(e.body ?? "")),
    JSON.stringify(logs.json),
  );
});
