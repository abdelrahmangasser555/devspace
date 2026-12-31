import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { doctor } from "./doctor.js";
import { LAYOUT } from "./layout.js";
import { markSleeping, resetSleepState, simulateWake, sleepStateFor } from "./sleep.js";
import { WorkspaceError, userWorkspaceRoot } from "./host.js";
import { resolveInside } from "./resolve.js";

test("doctor reports missing dirs and repair creates them without touching projects", async () => {
  const prev = process.env.DEVSPACE_WORKSPACE_ROOT;
  const base = await mkdtemp(path.join(os.tmpdir(), "devspace-doctor-"));
  process.env.DEVSPACE_WORKSPACE_ROOT = base;
  const userId = "usr_doc_1";
  const root = userWorkspaceRoot(userId);
  await mkdir(path.join(root, "bbs"), { recursive: true });
  await writeFile(path.join(root, "bbs", "README.md"), "keep me\n");

  const dry = await doctor(userId, { repair: false });
  assert.equal(dry.ok, false);
  assert.ok(dry.issues.some((issue) => issue.path === LAYOUT.skills));
  assert.deepEqual(dry.projects, ["bbs"]);
  assert.deepEqual(dry.repaired, []);

  const repaired = await doctor(userId, { repair: true });
  assert.equal(repaired.ok, true);
  assert.ok(repaired.repaired.includes(LAYOUT.skills));
  assert.ok(repaired.repaired.includes(LAYOUT.brain));
  assert.ok(repaired.repaired.includes(LAYOUT.studio));
  assert.ok(repaired.repaired.includes(LAYOUT.launcher));
  assert.equal(await readFile(path.join(root, "bbs", "README.md"), "utf8"), "keep me\n");

  const again = await doctor(userId, { repair: true });
  assert.equal(again.ok, true);
  assert.deepEqual(again.repaired, []);
  if (prev === undefined) delete process.env.DEVSPACE_WORKSPACE_ROOT;
  else process.env.DEVSPACE_WORKSPACE_ROOT = prev;
});

test("doctor refuses a path-like user id", async () => {
  assert.throws(() => userWorkspaceRoot("../etc"), WorkspaceError);
});

test("resolveInside rejects symlink escapes", async () => {
  const prev = process.env.DEVSPACE_WORKSPACE_ROOT;
  const base = await mkdtemp(path.join(os.tmpdir(), "devspace-resolve-"));
  process.env.DEVSPACE_WORKSPACE_ROOT = base;
  const root = userWorkspaceRoot("usr_link");
  await mkdir(root, { recursive: true });
  const { symlink } = await import("node:fs/promises");
  await symlink("/etc", path.join(root, "escape"));
  await assert.rejects(() => resolveInside(root, "/workspaces/escape/passwd", { mustExist: true }), WorkspaceError);
  if (prev === undefined) delete process.env.DEVSPACE_WORKSPACE_ROOT;
  else process.env.DEVSPACE_WORKSPACE_ROOT = prev;
});

test("simulated wake is under 500 ms and marks the user awake", async () => {
  resetSleepState();
  const prev = process.env.DEVSPACE_WORKSPACE_ROOT;
  const base = await mkdtemp(path.join(os.tmpdir(), "devspace-wake-"));
  process.env.DEVSPACE_WORKSPACE_ROOT = base;
  const userId = "usr_wake";
  markSleeping(userId);
  assert.equal(sleepStateFor(userId), "sleeping");
  const samples: number[] = [];
  for (let i = 0; i < 20; i++) {
    markSleeping(userId);
    const result = await simulateWake(userId);
    samples.push(result.wakeMs);
    assert.equal(result.state, "awake");
    assert.equal(result.report.ok, true);
  }
  samples.sort((a, b) => a - b);
  const p95 = samples[Math.floor(samples.length * 0.95)] ?? samples.at(-1) ?? 0;
  assert.ok(p95 < 500, `wake p95 ${p95} ms`);
  if (prev === undefined) delete process.env.DEVSPACE_WORKSPACE_ROOT;
  else process.env.DEVSPACE_WORKSPACE_ROOT = prev;
});
