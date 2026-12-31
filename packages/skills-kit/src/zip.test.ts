import assert from "node:assert/strict";
import test from "node:test";
import { SkillError } from "./types.js";
import { buildZip, unzipSkillArchive } from "./zip.js";
import { parseSkill } from "./convert.js";
import { SKILL_LIMITS } from "./limits.js";

const SKILL = `---
name: demo-skill
description: A tiny skill used in zip tests.
---
Do the thing.
`;

test("unzips a skill folder and strips a common root directory", () => {
  const zip = buildZip([
    { name: "demo-skill/SKILL.md", data: Buffer.from(SKILL) },
    { name: "demo-skill/notes.md", data: Buffer.from("# Notes\n") },
  ]);
  const files = unzipSkillArchive(zip);
  assert.equal(files["SKILL.md"], SKILL);
  assert.equal(files["notes.md"], "# Notes\n");
  const skill = parseSkill({ contentBytes: zip, filename: "demo-skill.zip", sourceFormat: "zip" });
  assert.equal(skill.slug, "demo-skill");
  assert.equal(skill.files["notes.md"], "# Notes\n");
});

test("rejects zip-slip paths", () => {
  const zip = buildZip([{ name: "../etc/passwd", data: Buffer.from("nope") }], { allowUnsafeName: true });
  assert.throws(() => unzipSkillArchive(zip), (error: unknown) => error instanceof SkillError && error.code === "zip_slip");
});

test("rejects absolute paths inside the archive", () => {
  const zip = buildZip([{ name: "/tmp/evil.md", data: Buffer.from("nope") }], { allowUnsafeName: true });
  assert.throws(() => unzipSkillArchive(zip), (error: unknown) => error instanceof SkillError && error.code === "zip_slip");
});

test("rejects symlink entries", () => {
  const zip = buildZip([{ name: "link.md", data: Buffer.from("/etc/passwd"), symlink: true }], { unixSymlink: true });
  assert.throws(
    () => unzipSkillArchive(zip),
    (error: unknown) => error instanceof SkillError && error.code === "symlink_rejected",
  );
});

test("rejects an oversized zip", () => {
  const huge = Buffer.alloc(SKILL_LIMITS.maxZipBytes + 1, 1);
  huge.write("PK\x03\x04", 0);
  assert.throws(() => unzipSkillArchive(huge), (error: unknown) => error instanceof SkillError && error.code === "too_large");
});

test("rejects too many files", () => {
  const entries = Array.from({ length: SKILL_LIMITS.maxFiles + 1 }, (_, i) => ({
    name: `f${i}.md`,
    data: Buffer.from("x"),
  }));
  const zip = buildZip(entries);
  assert.throws(() => unzipSkillArchive(zip), (error: unknown) => error instanceof SkillError && error.code === "too_many_files");
});
