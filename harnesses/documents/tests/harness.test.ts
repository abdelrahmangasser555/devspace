import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createHarnessMcpServer, manifestTools, parseManifest } from "@devspace/mcp-kit";
import { TOOL_EXAMPLES, registerTools } from "../src/tools.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = parseManifest(JSON.parse(readFileSync(join(root, "manifest.json"), "utf8")));
const source = readFileSync(join(root, "src/tools.ts"), "utf8");

const tools = [
  "docs_create",
  "docs_list",
  "docs_get",
  "docs_export",
  "docs_merge",
  "docs_split",
  "docs_extract_text",
  "docs_extract_pages",
  "docs_thumbnails",
  "docs_ocr",
  "docs_job_status",
  "docs_job_cancel",
];

for (const tool of tools) {
  test(`${tool} is registered and has an example call`, () => {
    assert.ok(manifestTools(manifest).includes(tool));
    assert.match(source, new RegExp(`"${tool}"`));
    assert.ok(tool in TOOL_EXAMPLES, `${tool} needs an example in TOOL_EXAMPLES`);
  });
}

test("every manifest tool is registered and has an example call", () => {
  const server = createHarnessMcpServer(manifest.id, manifest.version);
  registerTools(server, "usr_test", "dsp_test");
  for (const tool of manifestTools(manifest)) {
    assert.match(source, new RegExp(`"${tool}"`));
    assert.ok(tool in TOOL_EXAMPLES, `${tool} needs an example in TOOL_EXAMPLES`);
  }
});

test("release notes exist for the current version", () => {
  const notes = readFileSync(join(root, "releases", `${manifest.version}.md`), "utf8");
  assert.match(notes, /## Features/);
});
