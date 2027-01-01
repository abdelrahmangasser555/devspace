import assert from "node:assert/strict";
import { mkdtemp, mkdir, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { StudioError } from "./errors.js";
import { isInside, resolveInside, virtualStudioPath, virtualToRelative } from "./paths.js";

test("virtual paths sit under /workspaces", () => {
  assert.equal(virtualStudioPath("video", "demo", "app"), "/workspaces/app/studio/video/demo");
  assert.equal(virtualStudioPath("finance", "runway"), "/workspaces/.devspace/studio/finance/runway");
});

test("virtualToRelative rejects traversal, NUL, and host paths", () => {
  assert.equal(virtualToRelative("/workspaces/app/a.mp4"), "app/a.mp4");
  assert.throws(() => virtualToRelative("/workspaces/../etc/passwd"), StudioError);
  assert.throws(() => virtualToRelative("/etc/passwd"), StudioError);
  assert.throws(() => virtualToRelative("C:\\Windows\\x"), StudioError);
  assert.throws(() => virtualToRelative("/workspaces/a\0b"), StudioError);
});

test("resolveInside rejects symlink escape and allows in-root files", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "studio-paths-"));
  await mkdir(path.join(root, "app"), { recursive: true });
  await writeFile(path.join(root, "app", "clip.mp4"), "x");
  const inside = await resolveInside(root, "/workspaces/app/clip.mp4", { mustExist: true });
  assert.ok(isInside(root, inside));

  const outside = path.join(os.tmpdir(), "studio-secret");
  await writeFile(outside, "secret");
  await symlink(outside, path.join(root, "app", "escape.mp4"));
  await assert.rejects(() => resolveInside(root, "/workspaces/app/escape.mp4", { mustExist: true }), StudioError);
});
