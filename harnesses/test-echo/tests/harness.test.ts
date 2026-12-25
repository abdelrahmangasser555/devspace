import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { manifestTools, parseManifest } from "@devspace/mcp-kit";
import { TOOL_EXAMPLES, registerTools } from "../src/tools.js";
import { createHarnessMcpServer } from "@devspace/mcp-kit";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = parseManifest(JSON.parse(readFileSync(join(root, "manifest.json"), "utf8")));
const source = readFileSync(join(root, "src/tools.ts"), "utf8");

test("echo is registered and has an example call", () => {
  assert.ok(manifestTools(manifest).includes("echo"));
  assert.match(source, /"echo"/);
  assert.deepEqual(TOOL_EXAMPLES.echo, { message: "hello" });
});

test("ping is registered and has an example call", () => {
  assert.ok(manifestTools(manifest).includes("ping"));
  assert.match(source, /"ping"/);
  assert.deepEqual(TOOL_EXAMPLES.ping, {});
});

test("every manifest tool is registered and has an example call", () => {
  const server = createHarnessMcpServer(manifest.id, manifest.version);
  registerTools(server, "usr_test");
  for (const tool of manifestTools(manifest)) {
    assert.match(source, new RegExp(`"${tool}"`));
    assert.ok(tool in TOOL_EXAMPLES, `${tool} needs an example in TOOL_EXAMPLES`);
  }
});

test("release notes exist for the current version", () => {
  const notes = readFileSync(join(root, "releases", `${manifest.version}.md`), "utf8");
  assert.match(notes, /## Features/);
});
