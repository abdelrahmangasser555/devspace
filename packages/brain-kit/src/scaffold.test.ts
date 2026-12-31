import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { resolveBrainAdapters } from "./adapters.js";
import { expectedProjectTree, expectedUserTree, flattenTree, listBrainTree, scaffoldProjectBrain, scaffoldUserBrain } from "./scaffold.js";

test("C1 new user and new project scaffold matches the canonical tree", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "devspace-brain-"));
  await scaffoldUserBrain(root, { userId: "usr_1", name: "Ada" });
  await scaffoldProjectBrain(root, { slug: "devtok", name: "DevTok", origin: "auto", workspaceProject: "devtok" });
  const tree = flattenTree(await listBrainTree(root)).sort();
  for (const expected of expectedUserTree()) {
    assert.ok(tree.includes(expected), `missing ${expected} in ${tree.join(",")}`);
  }
  for (const expected of expectedProjectTree("devtok")) {
    assert.ok(tree.includes(expected), `missing ${expected}`);
  }
  const resolved = await resolveBrainAdapters(root);
  const claude = resolved.consumers.find((row) => row.consumer === "g3-code-claude");
  const agents = resolved.consumers.find((row) => row.consumer === "devist-agents");
  assert.ok(claude?.symlinkTarget?.includes(".devspace/brain"));
  assert.ok(agents?.symlinkTarget?.includes(".devspace/brain"));
});
