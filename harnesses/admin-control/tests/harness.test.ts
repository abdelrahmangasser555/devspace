import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createHarnessMcpServer, manifestTools, parseManifest } from "@devspace/mcp-kit";
import { callAdminApi, toolText } from "../src/api.js";
import { TOOL_EXAMPLES, registerTools } from "../src/tools.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = parseManifest(JSON.parse(readFileSync(join(root, "manifest.json"), "utf8")));
const source = readFileSync(join(root, "src/tools.ts"), "utf8");

const tools = [
  "admin_permissions",
  "get_user_devbox_access",
  "set_user_apps",
  "set_user_channels",
  "set_user_quota",
  "list_features",
  "set_feature",
  "list_app_releases",
  "register_app_release",
  "rollback_app_release",
  "get_devbox_defaults",
  "set_devbox_defaults",
  "list_region_migrations",
  "migrate_user_region",
  "list_pending_skills",
  "approve_skill",
  "reject_skill",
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

test("API failures become MCP tool errors without throwing", () => {
  const result = toolText({ status: 403, body: { error: "Admin access required." } });
  assert.equal(result.isError, true);
  assert.match(result.content[0]?.text ?? "", /Admin access required/);
});

test("callAdminApi sends the DevSpace token to the control API", async () => {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; authorization: string | null }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({ url: String(input), authorization: headers.get("authorization") });
    return new Response(JSON.stringify({ features: [] }), { status: 200 });
  }) as typeof fetch;
  try {
    const result = await callAdminApi("dsp_test", "/v1/admin/features");
    assert.equal(result.status, 200);
    assert.equal(calls[0]?.authorization, "Bearer dsp_test");
    assert.match(calls[0]?.url ?? "", /\/v1\/admin\/features$/);
  } finally {
    globalThis.fetch = original;
  }
});
