import assert from "node:assert/strict";
import test from "node:test";
import { hashToken, claudeCodeMcpConfig, codexMcpConfigToml } from "./index.js";

test("token hashes are stable", () => {
  assert.equal(hashToken("dsp_test"), hashToken("dsp_test"));
  assert.notEqual(hashToken("dsp_test"), "dsp_test");
});

test("CLI configs mention the DevSpace token env var", () => {
  const claude = claudeCodeMcpConfig("http://127.0.0.1:3100/mcp");
  assert.match(JSON.stringify(claude), /DEVSPACE_TOKEN/);
  assert.match(codexMcpConfigToml("http://127.0.0.1:3100/mcp"), /DEVSPACE_TOKEN/);
});
