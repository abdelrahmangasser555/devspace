#!/usr/bin/env node
// Build a platform release manifest from the repo version, compatibility matrix,
// and optional artefact checksums. Signs when DEVSPACE_RELEASE_PRIVATE_KEY is set.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildPlatformManifest, parsePlatformManifest, signCanonical } from "../../packages/release/src/index.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

function arg(name, fallback) {
  const idx = process.argv.indexOf("--" + name);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

function gitCommit() {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return null;
  }
}

const channel = arg("channel", "stable");
if (channel !== "stable" && channel !== "beta") {
  console.error("release: --channel must be stable or beta");
  process.exit(1);
}

const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const compatibility = JSON.parse(readFileSync(join(root, "docs/releases/compatibility.json"), "utf8"));
const checksumsPath = arg("checksums", join(root, "docs/releases/checksums.json"));
let checksums = {};
try {
  checksums = JSON.parse(readFileSync(checksumsPath, "utf8"));
} catch {
  checksums = {};
}

const manifest = buildPlatformManifest({
  channel,
  compatibility,
  platformVersion: pkg.version,
  gitCommit: gitCommit(),
  createdAt: new Date().toISOString(),
  images: checksums.images,
  artifacts: checksums.artifacts,
});
parsePlatformManifest(manifest);

const envelope = { manifest, signature: "", algorithm: "ed25519" };
const key = process.env.DEVSPACE_RELEASE_PRIVATE_KEY?.trim();
if (key) {
  envelope.signature = signCanonical(manifest, key);
} else {
  console.warn("release: DEVSPACE_RELEASE_PRIVATE_KEY is unset; writing an unsigned envelope");
}

const outDir = arg("out-dir", join(root, "docs/releases"));
mkdirSync(outDir, { recursive: true });
const stem = `manifest-${pkg.version}-${channel}`;
const outPath = arg("out", join(outDir, stem + ".json"));
writeFileSync(outPath, JSON.stringify(envelope, null, 2) + "\n");
writeFileSync(join(outDir, "current.json"), JSON.stringify(envelope, null, 2) + "\n");
console.log("Wrote " + outPath + (envelope.signature ? " (signed)" : " (unsigned)"));
