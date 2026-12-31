#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PLATFORM_VERSION } from "../../packages/contracts/src/index.ts";
import { assertManifestMatchesPlatform, assertValidSignature, parseSignedPlatformRelease } from "../../packages/release/src/index.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

function arg(name, fallback) {
  const idx = process.argv.indexOf("--" + name);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

const file = arg("file", join(root, "docs/releases/current.json"));
const pub =
  process.env.DEVSPACE_RELEASE_PUBLIC_KEY?.trim() ||
  arg("public-key", join(root, "docs/releases/ed25519.pub"));
const envelope = JSON.parse(readFileSync(file, "utf8"));
const parsed = parseSignedPlatformRelease(envelope);
assertManifestMatchesPlatform(parsed.manifest, PLATFORM_VERSION);
const publicKey = pub.includes("BEGIN") || pub.length > 120 ? pub : readFileSync(pub, "utf8");
assertValidSignature(parsed.manifest, parsed.signature, publicKey);
console.log("Verified " + file + " (DevSpace " + parsed.manifest.platformVersion + " " + parsed.manifest.channel + ")");
