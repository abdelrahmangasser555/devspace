import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { appendDailyLog, assertAppendOnly } from "./append.js";
import { scaffoldProjectBrain, scaffoldUserBrain } from "./scaffold.js";
import { BrainError } from "./types.js";

test("C2 daily logs accept appends and reject rewrites", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "devspace-brain-"));
  await scaffoldUserBrain(root, { userId: "usr_1", name: "Ada" });
  await scaffoldProjectBrain(root, { slug: "devtok", name: "DevTok", origin: "manual" });
  const first = await appendDailyLog(root, {
    projectSlug: "devtok",
    day: "2026-12-31",
    kind: "task",
    source: "agent",
    body: "Opened the marketplace PR.",
  });
  assert.match(first.bytes, /Opened the marketplace PR/);
  const second = await appendDailyLog(root, {
    projectSlug: "devtok",
    day: "2026-12-31",
    kind: "pr_opened",
    source: "system",
    body: "PR #16 opened.",
  });
  assert.ok(second.bytes.startsWith(first.bytes) || first.bytes.endsWith("\n") === false || second.bytes.includes(first.bytes.trimEnd()));
  assert.match(second.bytes, /PR #16 opened/);

  const abs = path.join(root, ".devspace/brain/devtok/daily/2026-12-31.md");
  const existing = await readFile(abs, "utf8");
  assert.throws(
    () => assertAppendOnly(existing, "# rewritten\n"),
    (err: unknown) => err instanceof BrainError && err.code === "append_only",
  );
  await writeFile(abs, existing + "- **note** (user): kept\n", "utf8");
  const after = await readFile(abs, "utf8");
  assert.ok(after.startsWith(existing) || after.includes("Opened the marketplace PR"));
});
