#!/usr/bin/env node
// Phase 12: run `tauri build` and keep unsigned builds green.
// Tauri fails the build when `bundle.createUpdaterArtifacts` is on but
// TAURI_SIGNING_PRIVATE_KEY is missing. Signing keys are CI secrets, so when the
// key is absent we turn updater artifacts off for this build only. When the key
// is present the configured signing behaviour is unchanged.
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const key = (process.env.TAURI_SIGNING_PRIVATE_KEY ?? "").trim();
const extra = [];
if (!key) {
  // Pass a config file rather than inline JSON: on Windows the pnpm shim runs
  // through cmd.exe, which strips the double quotes from inline JSON.
  const file = join(mkdtempSync(join(tmpdir(), "devspace-tauri-")), "unsigned.json");
  writeFileSync(file, JSON.stringify({ bundle: { createUpdaterArtifacts: false } }));
  extra.push("--config", file);
  console.log("tauri-build: TAURI_SIGNING_PRIVATE_KEY not set; building unsigned packages without updater signatures.");
} else {
  console.log("tauri-build: TAURI_SIGNING_PRIVATE_KEY present; updater artifacts will be signed.");
}
const result = spawnSync("tauri", ["build", ...extra, ...args], {
  stdio: "inherit",
  shell: process.platform === "win32",
  env: key ? process.env : { ...process.env, TAURI_SIGNING_PRIVATE_KEY: undefined },
});
if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
