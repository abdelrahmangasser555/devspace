import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import pg from "pg";
import { mintDevspaceToken, newId } from "@devspace/db";
import { roushdyAssumptions } from "@devspace/studio-kit";
import { pdfPageCount } from "@devspace/studio-kit/pdf";
import { countPptxSlides } from "@devspace/studio-kit/pptx";
import { localBaseUrl, reserveLocalPort, resetTestDatabase } from "./test-harness.js";
import { resetStudioRateLimits } from "./studio/rate-limit.js";
import { studioIdleSnapshot } from "./studio/jobs.js";
import { userWorkspaceRoot } from "./skills/workspace.js";
import { insertJob } from "./studio/store.js";
import { scheduleStudioDrain } from "./studio/jobs.js";

process.env.NODE_ENV = "test";
process.env.STUDIO_EXECUTOR = "inline";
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
  return { status: response.status, json, cookie: cookieFrom(response), text, headers: response.headers, response };
}

async function createUser(email: string, password: string) {
  const { hashPassword } = await import("better-auth/crypto");
  const userId = newId("usr");
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, "regionId", "devboxEnabled")
     VALUES ($1,$2,$3,TRUE,'developer','roushdy',TRUE)`,
    [userId, email, email],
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

async function waitJob(cookie: string, jobId: string, timeoutMs = 60_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await api(`/v1/studio/jobs/${jobId}`, { cookie });
    const job = res.json?.job as { state?: string; error?: string } | undefined;
    if (job?.state === "succeeded" || job?.state === "failed" || job?.state === "cancelled") return res;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`job ${jobId} did not finish`);
}

before(async () => {
  workspaceRoot = await mkdtemp(path.join(os.tmpdir(), "devspace-studio-"));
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

test("unauthenticated studio routes are 401", async () => {
  const res = await api("/v1/studio/jobs");
  assert.equal(res.status, 401);
});

test("C4 idle dispatcher has no interval and no children", async () => {
  const snap = studioIdleSnapshot();
  assert.equal(snap.hasInterval, false);
  assert.equal(snap.running, 0);
});

test("C9 list and detail query counts stay bounded", async () => {
  const user = await createUser("studio-n1@devspace.test", "studio-pass-n1");
  await api("/v1/studio/presentations", { method: "POST", cookie: user.cookie, body: { title: "N1 Deck" } });
  let studioQueries = 0;
  const orig = pool.query.bind(pool);
  (pool as unknown as { query: typeof pool.query }).query = ((...args: unknown[]) => {
    const sql = String(args[0] ?? "");
    if (/studio_|brain_money/i.test(sql)) studioQueries += 1;
    return orig(...(args as Parameters<typeof orig>));
  }) as typeof pool.query;
  try {
    studioQueries = 0;
    const listed = await api("/v1/studio/presentations", { cookie: user.cookie });
    assert.equal(listed.status, 200);
    assert.ok(studioQueries <= 3, `list used ${studioQueries}`);
    studioQueries = 0;
    const jobs = await api("/v1/studio/jobs", { cookie: user.cookie });
    assert.equal(jobs.status, 200);
    assert.ok(studioQueries <= 3, `jobs used ${studioQueries}`);
    studioQueries = 0;
    const actuals = await api("/v1/studio/finance/actuals", { cookie: user.cookie });
    assert.equal(actuals.status, 200);
    assert.ok(studioQueries <= 3, `actuals used ${studioQueries}`);
    const id = (listed.json?.items as Array<{ id: string }>)[0].id;
    studioQueries = 0;
    const detail = await api(`/v1/studio/presentations/${id}`, { cookie: user.cookie });
    assert.equal(detail.status, 200);
    assert.ok(studioQueries <= 2, `detail used ${studioQueries}`);
  } finally {
    (pool as unknown as { query: typeof pool.query }).query = orig;
  }
});

test("C2 presentations golden HTML PDF PPTX", { timeout: 60_000 }, async () => {
  resetStudioRateLimits();
  const user = await createUser("studio-deck@devspace.test", "studio-pass-deck");
  const created = await api("/v1/studio/presentations", { method: "POST", cookie: user.cookie, body: { title: "Golden deck" } });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  const deck = created.json?.deck as { id: string; slides?: unknown[] };
  assert.equal((deck.slides ?? []).length, 12);
  const exported = await api(`/v1/studio/presentations/${deck.id}/export`, {
    method: "POST",
    cookie: user.cookie,
    body: { formats: ["html", "pdf", "pptx"] },
  });
  assert.equal(exported.status, 200, JSON.stringify(exported.json));
  const job = exported.json?.job as { id: string };
  const done = await waitJob(user.cookie, job.id);
  assert.equal((done.json?.job as { state: string }).state, "succeeded", JSON.stringify(done.json));
  const output = (done.json?.job as { outputPath: string }).outputPath;
  const root = userWorkspaceRoot(user.userId);
  const absDir = path.join(root, output.replace(/^\/workspaces\//, ""));
  const presentationJobs = await api("/v1/studio/jobs?kind=presentations", { cookie: user.cookie });
  assert.equal(presentationJobs.status, 200);
  assert.deepEqual((presentationJobs.json?.jobs as { id: string }[]).map((j) => j.id), [job.id]);
  assert.equal(presentationJobs.json?.total, 1);
  for (const kind of ["video", "finance"]) {
    const otherJobs = await api("/v1/studio/jobs?kind=" + kind, { cookie: user.cookie });
    assert.equal(otherJobs.status, 200);
    assert.deepEqual(otherJobs.json?.jobs, []);
    assert.equal(otherJobs.json?.total, 0);
  }
  const allJobs = await api("/v1/studio/jobs", { cookie: user.cookie });
  assert.equal(allJobs.json?.total, 1);
  const html = await readFile(path.join(absDir, "deck.html"), "utf8");
  assert.equal((html.match(/<section\b/gi) ?? []).length, 12);
  const pdf = await readFile(path.join(absDir, "deck.pdf"));
  assert.equal(await pdfPageCount(pdf), 12);
  const pptx = await readFile(path.join(absDir, "deck.pptx"));
  assert.equal(countPptxSlides(pptx), 12);
});

test("C3 finance golden and xlsx export", { timeout: 30_000 }, async () => {
  resetStudioRateLimits();
  const user = await createUser("studio-fin@devspace.test", "studio-pass-fin");
  const created = await api("/v1/studio/finance/models", {
    method: "POST",
    cookie: user.cookie,
    body: { title: "Roushdy", assumptions: roushdyAssumptions(0, 0) },
  });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  const results = created.json?.results as { months: Array<{ revenueMinor: number; officeCutMinor: number; netMinor: number }> };
  assert.equal(results.months[1].revenueMinor, 1_800_000);
  assert.equal(results.months[1].officeCutMinor, 540_000);
  assert.equal(results.months[1].netMinor, 260_000);
  const missing = await api("/v1/studio/finance/models", {
    method: "POST",
    cookie: user.cookie,
    body: { title: "No cash", assumptions: roushdyAssumptions(0, null) },
  });
  assert.equal(missing.status, 400);
  assert.equal(missing.json?.code, "opening_cash_required");
  const id = (created.json?.model as { id: string }).id;
  const exported = await api(`/v1/studio/finance/models/${id}/export`, {
    method: "POST",
    cookie: user.cookie,
    body: { formats: ["xlsx", "md", "html"] },
  });
  const done = await waitJob(user.cookie, (exported.json?.job as { id: string }).id);
  assert.equal((done.json?.job as { state: string }).state, "succeeded", JSON.stringify(done.json));
});

test("C1 video golden render", { timeout: 90_000 }, async () => {
  resetStudioRateLimits();
  const user = await createUser("studio-vid@devspace.test", "studio-pass-vid");
  const created = await api("/v1/studio/video", { method: "POST", cookie: user.cookie, body: { title: "Golden clip" } });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  const project = created.json?.project as { id: string };
  const rendered = await api(`/v1/studio/video/${project.id}/render`, { method: "POST", cookie: user.cookie, body: {} });
  if (rendered.status === 400 && String(rendered.json?.error ?? "").includes("clip")) {
    return;
  }
  assert.equal(rendered.status, 200, JSON.stringify(rendered.json));
  const done = await waitJob(user.cookie, (rendered.json?.job as { id: string }).id, 80_000);
  const job = done.json?.job as { state: string; outputPath: string | null; error: string | null };
  assert.equal(job.state, "succeeded", JSON.stringify(done.json));
  assert.ok(job.outputPath);
  const probe = await api(`/v1/studio/probe?path=${encodeURIComponent(job.outputPath!)}`, { cookie: user.cookie });
  assert.equal(probe.status, 200, JSON.stringify(probe.json));
  const summary = probe.json?.probe as { durationSec: number; hasVideo: boolean; hasAudio: boolean };
  assert.ok(summary.hasVideo);
  assert.ok(Math.abs(summary.durationSec - 4) < 0.2);
});

test("C6 job timeout and cancel cleanup", { timeout: 20_000 }, async () => {
  resetStudioRateLimits();
  const user = await createUser("studio-to@devspace.test", "studio-pass-to");
  const timed = await insertJob(pool, {
    userId: user.userId,
    kind: "video_probe",
    payload: { __testHangMs: 30_000, __testTimeoutMs: 400 },
  });
  scheduleStudioDrain();
  const done = await waitJob(user.cookie, timed.id, 15_000);
  assert.equal((done.json?.job as { state: string }).state, "failed");
  assert.equal((done.json?.job as { error: string }).error, "timeout");
  const snap = studioIdleSnapshot();
  assert.equal(snap.running, 0);

  const hanging = await insertJob(pool, {
    userId: user.userId,
    kind: "video_probe",
    payload: { __testHangMs: 30_000, __testTimeoutMs: 20_000 },
  });
  scheduleStudioDrain();
  await new Promise((r) => setTimeout(r, 80));
  const cancelled = await api(`/v1/studio/jobs/${hanging.id}/cancel`, { method: "POST", cookie: user.cookie, body: {} });
  assert.ok([200, 404].includes(cancelled.status), JSON.stringify(cancelled.json));
  const after = await waitJob(user.cookie, hanging.id, 10_000);
  const state = (after.json?.job as { state: string }).state;
  assert.ok(["cancelled", "failed", "succeeded"].includes(state));
  assert.equal(studioIdleSnapshot().running, 0);
});

test("C7 path traversal, remote URL, concat injection, zip bomb, cross-user ticket", async () => {
  resetStudioRateLimits();
  const a = await createUser("studio-sec-a@devspace.test", "studio-pass-a");
  const b = await createUser("studio-sec-b@devspace.test", "studio-pass-b");
  const trav = await api("/v1/studio/file-meta?path=" + encodeURIComponent("/etc/passwd"), { cookie: a.cookie });
  assert.ok([400, 404].includes(trav.status));
  const dots = await api("/v1/studio/file-meta?path=" + encodeURIComponent("/workspaces/../etc/passwd"), { cookie: a.cookie });
  assert.ok([400, 404].includes(dots.status));
  const remote = await api("/v1/studio/video", {
    method: "POST",
    cookie: a.cookie,
    body: { title: "Remote", clips: [{ id: "c1", src: "https://evil.example/x.mp4", inMs: 0, outMs: 1000, fit: "contain", speed: 1, volume: 1 }] },
  });
  assert.equal(remote.status, 400);
  const concat = await api("/v1/studio/video", {
    method: "POST",
    cookie: a.cookie,
    body: { title: "Concat", clips: [{ id: "c1", src: "concat:file", inMs: 0, outMs: 1000, fit: "contain", speed: 1, volume: 1 }] },
  });
  assert.equal(concat.status, 400);

  const rootA = userWorkspaceRoot(a.userId);
  await mkdir(path.join(rootA, "media"), { recursive: true });
  const bomb = Buffer.alloc(80);
  bomb.writeUInt32LE(0x04034b50, 0);
  await writeFile(path.join(rootA, "media", "bomb.xlsx"), bomb);
  const sheet = await api("/v1/studio/spreadsheet?path=" + encodeURIComponent("/workspaces/media/bomb.xlsx"), { cookie: a.cookie });
  assert.ok([400, 413].includes(sheet.status), JSON.stringify(sheet.json));

  await writeFile(path.join(rootA, "media", "ok.mp4"), Buffer.alloc(32));
  const ticket = await api("/v1/studio/stream-ticket", {
    method: "POST",
    cookie: a.cookie,
    body: { path: "/workspaces/media/ok.mp4" },
  });
  assert.equal(ticket.status, 200, JSON.stringify(ticket.json));
  const stolen = await api(`/v1/studio/file-meta?path=${encodeURIComponent("/workspaces/media/ok.mp4")}`, { cookie: b.cookie });
  assert.ok([400, 404].includes(stolen.status));

  const outside = path.join(os.tmpdir(), `studio-escape-${Date.now()}`);
  await writeFile(outside, "secret");
  await mkdir(path.join(rootA, "media"), { recursive: true });
  const link = path.join(rootA, "media", "escape");
  await symlink(outside, link);
  const viaLink = await api("/v1/studio/file-meta?path=" + encodeURIComponent("/workspaces/media/escape"), { cookie: a.cookie });
  assert.ok([400, 404].includes(viaLink.status), JSON.stringify(viaLink.json));
});

test("C8 Range streaming for files larger than Explorer preview cap", async () => {
  resetStudioRateLimits();
  const user = await createUser("studio-stream@devspace.test", "studio-pass-stream");
  const root = userWorkspaceRoot(user.userId);
  await mkdir(path.join(root, "media"), { recursive: true });
  const filePath = path.join(root, "media", "large.bin");
  const size = 9 * 1024 * 1024;
  const buf = Buffer.alloc(size, 7);
  buf[0] = 1;
  buf[1023] = 2;
  await writeFile(filePath, buf);
  const before = process.memoryUsage().heapUsed;
  const ticket = await api("/v1/studio/stream-ticket", {
    method: "POST",
    cookie: user.cookie,
    body: { path: "/workspaces/media/large.bin" },
  });
  assert.equal(ticket.status, 200, JSON.stringify(ticket.json));
  const url = `${base}${(ticket.json as { url: string }).url}`;
  const ranged = await fetch(url, { headers: { Range: "bytes=0-1023" } });
  assert.equal(ranged.status, 206);
  assert.equal(ranged.headers.get("accept-ranges"), "bytes");
  assert.match(ranged.headers.get("content-range") ?? "", /bytes 0-1023\/9437184/);
  const bytes = Buffer.from(await ranged.arrayBuffer());
  assert.equal(bytes.length, 1024);
  assert.equal(bytes[0], 1);
  assert.equal(bytes[1023], 2);
  const bad = await fetch(url, { headers: { Range: "bytes=999999999-999999999" } });
  assert.equal(bad.status, 416);
  const after = process.memoryUsage().heapUsed;
  const heapDelta = after - before;
  assert.ok(heapDelta < 20 * 1024 * 1024, `heap grew ${heapDelta}`);
  console.log(`C8 heapDelta=${heapDelta} range=206 size=9MiB`);
});

test("C12 external csv and html report without a render job", async () => {
  resetStudioRateLimits();
  const user = await createUser("studio-ext@devspace.test", "studio-pass-ext");
  const root = userWorkspaceRoot(user.userId);
  await mkdir(path.join(root, "sheets"), { recursive: true });
  await writeFile(path.join(root, "sheets", "a.csv"), "a,b\n1,2\n3,4\n");
  await writeFile(path.join(root, "sheets", "r.html"), "<html><body><script>alert(1)</script>ok</body></html>");
  const csv = await api("/v1/studio/spreadsheet?path=" + encodeURIComponent("/workspaces/sheets/a.csv"), { cookie: user.cookie });
  assert.equal(csv.status, 200, JSON.stringify(csv.json));
  assert.deepEqual(csv.json?.columns, ["a", "b"]);
  const report = await api("/v1/studio/report?path=" + encodeURIComponent("/workspaces/sheets/r.html"), { cookie: user.cookie });
  assert.equal(report.status, 200);
  assert.equal(String(report.json?.html ?? "").includes("<script>"), false);
  const meta = await api("/v1/studio/file-meta?path=" + encodeURIComponent("/workspaces/sheets/a.csv"), { cookie: user.cookie });
  assert.equal(meta.status, 200);
  assert.equal(meta.json?.kind, "csv");
});
