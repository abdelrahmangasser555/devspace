import assert from "node:assert/strict";
import test from "node:test";
import { generateMcpConfigs } from "./configs.js";
import { featuresFromReleaseNotes, parseManifest } from "./manifest.js";

test("manifest requires a tool for every feature", () => {
  assert.throws(() =>
    parseManifest({
      id: "demo",
      name: "Demo",
      version: "0.1.0",
      minPlatformVersion: "0.1.0",
      requiredPermissions: [],
      features: [{ id: "echo", name: "Echo", tools: [] }],
    }),
  );
});

test("release notes list features under a Features heading", () => {
  const notes = "# demo 0.1.0\n\n## Features\n- echo\n- ping\n\n## Notes\n- first release\n";
  assert.deepEqual(featuresFromReleaseNotes(notes), ["echo", "ping"]);
});

test("generated configs point every client at the gateway", () => {
  const configs = generateMcpConfigs({
    platformVersion: "0.1.0",
    tokenEnv: "DEVSPACE_TOKEN",
    harnesses: [
      {
        id: "test-echo",
        packageName: "@devspace/harness-test-echo",
        dir: "harnesses/test-echo",
        port: 3100,
        currentVersion: "0.1.0",
        previousVersion: null,
        versions: [{ version: "0.1.0", notes: "releases/0.1.0.md" }],
      },
    ],
  });
  assert.equal(configs.claudeCode.mcpServers.devspace?.url, "http://127.0.0.1:3200/mcp");
  assert.match(configs.codexToml, /devspace/);
  assert.equal(configs.openbot.servers[0]?.transport, "streamable-http");
  assert.equal(configs.openbot.servers[0]?.url, "http://127.0.0.1:3200/mcp");
  assert.match(JSON.stringify(configs.cursor), /DEVSPACE_TOKEN/);
});
