import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createHarnessMcpServer, manifestTools, parseManifest } from "@devspace/mcp-kit";
import { createApiCaller } from "../src/api.js";
import { TOOL_EXAMPLES, registerTools } from "../src/tools.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = parseManifest(JSON.parse(readFileSync(join(root, "manifest.json"), "utf8")));
const source = readFileSync(join(root, "src/tools.ts"), "utf8");

test("list_servers is registered and has an example call", () => {
  assert.ok(manifestTools(manifest).includes("list_servers"));
  assert.match(source, /"list_servers"/);
  assert.equal(TOOL_EXAMPLES.list_servers.regionId, "roushdy");
});

test("server_health is registered and has an example call", () => {
  assert.ok(manifestTools(manifest).includes("server_health"));
  assert.match(source, /"server_health"/);
});

test("server_metrics is registered and has an example call", () => {
  assert.ok(manifestTools(manifest).includes("server_metrics"));
  assert.match(source, /"server_metrics"/);
});

test("query_logs is registered and has an example call", () => {
  assert.ok(manifestTools(manifest).includes("query_logs"));
  assert.match(source, /"query_logs"/);
});

test("live_logs is registered and has an example call", () => {
  assert.ok(manifestTools(manifest).includes("live_logs"));
  assert.match(source, /"live_logs"/);
});

test("analytics_usage is registered and has an example call", () => {
  assert.ok(manifestTools(manifest).includes("analytics_usage"));
  assert.match(source, /"analytics_usage"/);
});

test("every manifest tool is registered and has an example call", () => {
  const server = createHarnessMcpServer(manifest.id, manifest.version);
  registerTools(server, "usr_test", async () => ({ ok: true }));
  for (const tool of manifestTools(manifest)) {
    assert.match(source, new RegExp(`"${tool}"`));
    assert.ok(tool in TOOL_EXAMPLES, `${tool} needs an example in TOOL_EXAMPLES`);
  }
});

test("release notes exist for the current version", () => {
  const notes = readFileSync(join(root, "releases", `${manifest.version}.md`), "utf8");
  assert.match(notes, /## Features/);
});

test("API caller forwards the DevSpace token to server health", async () => {
  const calls: Array<{ url: string; authorization: string | null }> = [];
  const caller = createApiCaller("dsp_test", async (url, init) => {
    const headers = new Headers(init?.headers);
    calls.push({ url: String(url), authorization: headers.get("authorization") });
    return new Response(JSON.stringify({ servers: [] }), { status: 200 });
  });
  await caller("/v1/admin/servers/health");
  assert.equal(calls[0]?.authorization, "Bearer dsp_test");
  assert.match(calls[0]?.url ?? "", /\/v1\/admin\/servers\/health$/);
});
