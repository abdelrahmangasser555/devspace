import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { resolveBrainAdapters } from "./adapters.js";
import { scaffoldUserBrain } from "./scaffold.js";

test("G3 Code and Devsist resolve the same brain AGENTS.md via adapters", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "devspace-brain-"));
  await scaffoldUserBrain(root, { userId: "usr_1", name: "Ada" });
  const resolved = await resolveBrainAdapters(root);
  const claudeReal = await realpath(path.join(root, ".claude/brain/AGENTS.md"));
  const agentsReal = await realpath(path.join(root, ".agents/brain/AGENTS.md"));
  assert.equal(claudeReal, agentsReal);
  const canonical = await readFile(path.join(root, ".devspace/brain/AGENTS.md"), "utf8");
  assert.equal(await readFile(claudeReal, "utf8"), canonical);
  const mdc = await readFile(path.join(root, ".cursor/rules/devspace-brain.mdc"), "utf8");
  assert.match(mdc, /alwaysApply: true/);
  assert.match(mdc, /\.devspace\/brain/);
  const claude = resolved.consumers.find((row) => row.consumer === "g3-code-claude");
  assert.ok(claude?.symlinkTarget?.includes(".devspace/brain"));
});
