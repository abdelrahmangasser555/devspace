import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { materialiseSkill, resolveInstalledSkill } from "./adapters.js";
import { parseSkill } from "./convert.js";

test("G3 Code Claude and Devsist resolve the same installed skill bytes", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "devspace-skills-"));
  const skill = parseSkill({
    filename: "SKILL.md",
    content: `---
name: shared-debug
description: Shared debug skill used by both consumers.
---
Find the failing test first.
`,
  });
  await materialiseSkill(root, skill);
  const resolved = await resolveInstalledSkill(root, skill.slug);
  const claude = resolved.consumers.find((row) => row.consumer === "g3-code-claude");
  const devsist = resolved.consumers.find((row) => row.consumer === "devist-agents");
  assert.ok(claude && devsist);
  assert.equal(claude.bytes, resolved.canonical);
  assert.equal(devsist.bytes, resolved.canonical);
  assert.equal(claude.bytes, devsist.bytes);
  const claudeReal = await realpath(path.join(root, ".claude/skills", skill.slug, "SKILL.md"));
  const agentsReal = await realpath(path.join(root, ".agents/skills", skill.slug, "SKILL.md"));
  assert.equal(claudeReal, agentsReal);
  const mdc = await readFile(path.join(root, ".cursor/rules", `${skill.slug}.mdc`), "utf8");
  assert.match(mdc, /description: Shared debug skill/);
  assert.match(mdc, /Find the failing test first/);
  assert.ok(claude.symlinkTarget?.includes(".devspace/skills/shared-debug"));
  assert.ok(devsist.symlinkTarget?.includes(".devspace/skills/shared-debug"));
});
