import assert from "node:assert/strict";
import test from "node:test";
import { canonicalFingerprint, SKILL_TARGET_FORMATS, type CanonicalSkill, type SkillTargetFormat } from "./types.js";
import { detectFormat, emitSkill, parseSkill, roundTrip } from "./convert.js";
import { loadCatalogueFromDisk } from "./catalogue.js";

function sample(overrides: Partial<CanonicalSkill> = {}): CanonicalSkill {
  return {
    slug: "code-review",
    name: "code-review",
    description: "Review a diff for correctness and regressions.",
    body: "Read the diff. Comment in severity order.\n",
    files: { "references/checklist.md": "# Checklist\n\n- Authz\n" },
    sourceFormat: "skill_md",
    version: "1.0.0",
    metadata: {
      globs: ["**/*.{ts,tsx}"],
      alwaysApply: false,
      whenToUse: "When the user asks for a review.",
      tags: ["review"],
      category: "quality",
    },
    ...overrides,
  };
}

const SAMPLE_SKILL_MD = `---
name: code-review
description: Review a diff for correctness and regressions.
when_to_use: When the user asks for a review.
category: quality
tags:
  - review
globs:
  - "**/*.{ts,tsx}"
alwaysApply: false
---
Read the diff. Comment in severity order.
`;

test("detects each upload format from filename and content", () => {
  assert.equal(detectFormat({ filename: "SKILL.md", content: SAMPLE_SKILL_MD }), "skill_md");
  assert.equal(detectFormat({ filename: "rule.mdc", content: "---\ndescription: x\nalwaysApply: true\n---\nHi\n" }), "cursor_mdc");
  assert.equal(detectFormat({ filename: "AGENTS.md", content: "# Hello\n\nWorld\n" }), "agents_md");
  assert.equal(detectFormat({ filename: "prompt.md", content: "# Prompt\n\nDo the thing\n" }), "codex_prompt");
  assert.equal(detectFormat({ filename: "skill.json", content: "{\"name\":\"n\"}" }), "json");
  assert.equal(detectFormat({ filename: "skill.yaml", content: "name: n\nbody: |\n  x\n" }), "yaml");
  assert.equal(detectFormat({ filename: "pack.zip", contentBytes: Buffer.from("PK\x03\x04") }), "zip");
  assert.equal(detectFormat({ files: { "SKILL.md": SAMPLE_SKILL_MD } }), "skill_folder");
});

test("parses Claude/Agent Skills SKILL.md frontmatter", () => {
  const skill = parseSkill({ filename: "SKILL.md", content: SAMPLE_SKILL_MD });
  assert.equal(skill.slug, "code-review");
  assert.equal(skill.description.startsWith("Review a diff"), true);
  assert.match(skill.body, /Read the diff/);
  assert.deepEqual(skill.metadata.tags, ["review"]);
});

test("every target format round-trips name, description, body, helpers, globs, and alwaysApply", () => {
  const original = sample();
  for (const format of SKILL_TARGET_FORMATS) {
    const emitted = emitSkill(original, format);
    const filename =
      format === "cursor_mdc"
        ? "code-review.mdc"
        : format === "json"
          ? "code-review.json"
          : format === "yaml"
            ? "code-review.yaml"
            : format === "agents_md"
              ? "AGENTS.md"
              : format === "codex_prompt"
                ? "code-review.md"
                : "SKILL.md";
    const parsed = parseSkill({
      content: emitted,
      filename,
      sourceFormat: format === "skill_md" ? "skill_md" : format,
    });
    assert.equal(parsed.slug, original.slug, format);
    assert.equal(parsed.description, original.description, format);
    assert.equal(parsed.body.trim(), original.body.trim(), format);
    if (format === "json" || format === "yaml") {
      assert.deepEqual(parsed.files, original.files, format);
    }
    if (format === "cursor_mdc" || format === "json" || format === "yaml" || format === "skill_md") {
      assert.deepEqual(parsed.metadata.globs, original.metadata.globs, format);
    }
    if (format === "cursor_mdc" || format === "json" || format === "yaml") {
      assert.equal(parsed.metadata.alwaysApply, original.metadata.alwaysApply, format);
    }
    const again = roundTrip(original, format as SkillTargetFormat);
    assert.equal(again.slug, original.slug, `roundTrip ${format}`);
  }
});

test("cursor .mdc maps alwaysApply and globs", () => {
  const mdc = `---
description: Always include the house style.
alwaysApply: true
globs:
  - "**/*.css"
---
Use the design tokens.
`;
  const skill = parseSkill({ filename: "style.mdc", content: mdc, sourceFormat: "cursor_mdc" });
  assert.equal(skill.metadata.alwaysApply, true);
  assert.deepEqual(skill.metadata.globs, ["**/*.css"]);
  const emitted = emitSkill(skill, "cursor_mdc");
  assert.match(emitted, /alwaysApply: true/);
  assert.match(emitted, /\*\*\/\*\.css/);
});

test("AGENTS.md and Codex prompts take the heading and first paragraph", () => {
  const markdown = "# Git hygiene\n\nKeep history readable.\n\nStage related files together.\n";
  const agents = parseSkill({ filename: "AGENTS.md", content: markdown, sourceFormat: "agents_md" });
  const prompt = parseSkill({ filename: "hygiene.md", content: markdown, sourceFormat: "codex_prompt" });
  assert.equal(agents.slug, "git-hygiene");
  assert.equal(agents.description, "Keep history readable.");
  assert.match(agents.body, /Stage related files/);
  assert.equal(prompt.description, agents.description);
  const back = parseSkill({ content: emitSkill(agents, "agents_md"), filename: "AGENTS.md", sourceFormat: "agents_md" });
  assert.equal(back.slug, agents.slug);
  assert.equal(back.description, agents.description);
  assert.equal(back.body.trim(), agents.body.trim());
});

test("JSON and YAML preserve helper files", () => {
  const original = sample();
  for (const format of ["json", "yaml"] as const) {
    const parsed = parseSkill({
      content: emitSkill(original, format),
      filename: `skill.${format}`,
      sourceFormat: format,
    });
    assert.deepEqual(canonicalFingerprint(parsed).files, canonicalFingerprint(original).files);
  }
});

test("curated catalogue has at least 12 skills with name and description", async () => {
  const catalogue = await loadCatalogueFromDisk();
  assert.ok(catalogue.length >= 12, `catalogue size ${catalogue.length}`);
  const slugs = new Set<string>();
  for (const skill of catalogue) {
    assert.equal(skill.origin, "curated");
    assert.ok(skill.slug);
    assert.ok(skill.description.length >= 20);
    assert.ok(skill.body.includes("##"));
    assert.equal(slugs.has(skill.slug), false, `duplicate ${skill.slug}`);
    slugs.add(skill.slug);
  }
});
