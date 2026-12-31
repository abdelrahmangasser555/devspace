import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { LAYOUT, VIRTUAL_ROOT, layoutEnv } from "./layout.js";
import { WorkspaceError, assertSafeUserId, userWorkspaceRoot } from "./host.js";
import { isProjectRelative, virtualPath, virtualToRelative } from "./virtual.js";

test("canonical layout keeps projects beside .devspace", () => {
  assert.equal(LAYOUT.skills, ".devspace/skills");
  assert.equal(LAYOUT.brain, ".devspace/brain");
  assert.equal(LAYOUT.studio, ".devspace/studio");
  assert.equal(LAYOUT.launcher, ".devspace/launcher");
  assert.equal(virtualPath(LAYOUT.skills), `${VIRTUAL_ROOT}/.devspace/skills`);
  assert.equal(isProjectRelative("bbs/src"), true);
  assert.equal(isProjectRelative(".devspace/skills"), false);
});

test("host root is DEVSPACE_WORKSPACE_ROOT/<safeUserId>/workspaces", () => {
  const prev = process.env.DEVSPACE_WORKSPACE_ROOT;
  process.env.DEVSPACE_WORKSPACE_ROOT = "/tmp/ws-test";
  try {
    assert.equal(userWorkspaceRoot("usr_1"), path.join("/tmp/ws-test", "usr_1", "workspaces"));
    assert.equal(userWorkspaceRoot("usr 1"), path.join("/tmp/ws-test", "usr_1", "workspaces"));
  } finally {
    if (prev === undefined) delete process.env.DEVSPACE_WORKSPACE_ROOT;
    else process.env.DEVSPACE_WORKSPACE_ROOT = prev;
  }
  assert.throws(() => assertSafeUserId(""), WorkspaceError);
  assert.throws(() => assertSafeUserId("a/b"), WorkspaceError);
  assert.throws(() => userWorkspaceRoot("../etc"), WorkspaceError);
  assert.throws(() => assertSafeUserId("..\0x"), WorkspaceError);
});

test("virtual paths reject traversal, NUL, and host drives", () => {
  assert.equal(virtualToRelative("/workspaces/app/a.ts"), "app/a.ts");
  assert.equal(virtualToRelative("/workspaces"), "");
  assert.throws(() => virtualToRelative("/workspaces/../etc/passwd"), WorkspaceError);
  assert.throws(() => virtualToRelative("/etc/passwd"), WorkspaceError);
  assert.throws(() => virtualToRelative("C:\\Windows"), WorkspaceError);
  assert.throws(() => virtualToRelative("/workspaces/a\0b"), WorkspaceError);
  assert.throws(() => virtualPath("..", "etc"), WorkspaceError);
});

test("layout env is virtual, not a host tmp path", () => {
  const env = layoutEnv({ mcpGatewayUrl: "http://mcp.example/mcp", aiProxyUrl: "http://ai.example" });
  assert.equal(env.DEVSPACE_WORKSPACE_ROOT, "/workspaces");
  assert.equal(env.DEVSPACE_SKILLS_DIR, "/workspaces/.devspace/skills");
  assert.equal(env.DEVSPACE_BRAIN_DIR, "/workspaces/.devspace/brain");
  assert.equal(env.DEVSPACE_STUDIO_DIR, "/workspaces/.devspace/studio");
  assert.equal(env.DEVSPACE_LAUNCHER_DIR, "/workspaces/.devspace/launcher");
  assert.doesNotMatch(env.DEVSPACE_WORKSPACE_ROOT, new RegExp(os.tmpdir().replace(/\\/g, "\\\\")));
});
