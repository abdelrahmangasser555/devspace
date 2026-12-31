import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { PLATFORM_VERSION } from "@devspace/contracts";
import { RELEASE_IMAGE_IDS } from "./schema.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

test("Dockerfiles are multi-stage and drop to a non-root user", () => {
  const files = [
    "deploy/docker/api.Dockerfile",
    "deploy/docker/mcp-gateway.Dockerfile",
    "deploy/docker/cloud.Dockerfile",
    "deploy/docker/ai-proxy.Dockerfile",
    "deploy/docker/harness.Dockerfile",
    "deploy/cluster/jobs/studio-worker.Dockerfile",
  ];
  for (const file of files) {
    assert.equal(existsSync(join(root, file)), true, file);
    const body = read(file);
    assert.match(body, /FROM /);
    assert.match(body, /USER (1000|nonroot)/, file);
    assert.doesNotMatch(body, /USER root\s*$/m);
  }
  assert.match(read("deploy/docker/ai-proxy.Dockerfile"), /distroless/);
  assert.match(read("deploy/compose.yml"), /deploy\/docker\/api.Dockerfile/);
  assert.match(read("deploy/compose.yml"), /studio-worker.Dockerfile/);
});

test("release workflow builds Windows and Linux and signs the manifest", () => {
  const workflow = read(".github/workflows/release.yml");
  assert.match(workflow, /windows-latest/);
  assert.match(workflow, /ubuntu-latest/);
  assert.match(workflow, /tauri:build/);
  assert.match(workflow, /licenses\.mjs --strict/);
  assert.match(workflow, /sbom\.mjs/);
  assert.match(workflow, /DEVSPACE_RELEASE_PRIVATE_KEY/);
  assert.match(workflow, /TAURI_SIGNING_PRIVATE_KEY/);
  assert.match(read("apps/dev-box/src-tauri/tauri.conf.json"), /"devspace"/);
  assert.match(read("apps/dev-box/src-tauri/tauri.conf.json"), /createUpdaterArtifacts/);
  assert.match(read("apps/dev-box/src-tauri/src/windows.rs"), /g3-code/);
  assert.match(read("apps/dev-box/src-tauri/src/windows.rs"), /openbot/);
  for (const id of RELEASE_IMAGE_IDS) {
    assert.ok(id.length > 0);
  }
  assert.ok(existsSync(join(root, "docs/install/linux.md")));
  assert.ok(existsSync(join(root, "docs/install/windows.md")));
});

test("generate-manifest writes a version-synced unsigned envelope", () => {
  const dir = mkdtempSync(join(tmpdir(), "devspace-manifest-"));
  const result = spawnSync(
    "pnpm",
    ["exec", "tsx", "scripts/release/generate-manifest.mjs", "--channel", "stable", "--out-dir", dir],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const envelope = JSON.parse(readFileSync(join(dir, "current.json"), "utf8")) as {
    manifest: { platformVersion: string; desktop: Record<string, { version: string }>; forks: Record<string, { displayName: string }> };
    signature: string;
  };
  assert.equal(envelope.manifest.platformVersion, PLATFORM_VERSION);
  assert.equal(envelope.manifest.desktop["dev-box"].version, PLATFORM_VERSION);
  assert.equal(envelope.manifest.forks.openbot.displayName, "Devsist");
  assert.equal(envelope.signature, "");
});
