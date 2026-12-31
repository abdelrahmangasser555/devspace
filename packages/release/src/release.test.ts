import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { PLATFORM_VERSION } from "@devspace/contracts";
import { buildPlatformManifest, type CompatibilityFile } from "./build.js";
import { canonicalJson } from "./canonical.js";
import { generateReleaseKeyPair } from "./keys.js";
import { parsePlatformManifest, parseSignedPlatformRelease } from "./parse.js";
import { assertValidSignature, signCanonical, verifyCanonical } from "./sign.js";
import { toTauriUpdater } from "./tauri.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");

function loadCompat(): CompatibilityFile {
  return JSON.parse(readFileSync(join(root, "docs/releases/compatibility.json"), "utf8")) as CompatibilityFile;
}

test("canonical JSON sorts keys and is stable", () => {
  assert.equal(canonicalJson({ b: 1, a: { z: true, m: [2, { k: 1, j: 0 }] } }), '{"a":{"m":[2,{"j":0,"k":1}],"z":true},"b":1}');
  assert.equal(canonicalJson({ a: 1, b: 2 }), canonicalJson({ b: 2, a: 1 }));
});

test("Ed25519 sign verifies and detects tamper or missing signature", () => {
  const keys = generateReleaseKeyPair();
  const manifest = buildPlatformManifest({
    channel: "stable",
    compatibility: loadCompat(),
    gitCommit: "a".repeat(40),
    createdAt: "2026-12-31T00:00:00.000Z",
  });
  const signature = signCanonical(manifest, keys.privateKeyPem);
  assert.equal(verifyCanonical(manifest, signature, keys.publicKeyPem), true);
  assert.equal(verifyCanonical(manifest, signature, keys.publicKeyRawB64), true);
  assertValidSignature(manifest, signature, keys.publicKeyPem);

  const tampered = { ...manifest, platformVersion: "9.9.9" };
  assert.equal(verifyCanonical(tampered, signature, keys.publicKeyPem), false);
  assert.throws(() => assertValidSignature(tampered, signature, keys.publicKeyPem), /tampered|invalid/);

  assert.equal(verifyCanonical(manifest, "", keys.publicKeyPem), false);
  assert.throws(() => assertValidSignature(manifest, "", keys.publicKeyPem), /unsigned/);
  assert.throws(() => assertValidSignature(manifest, null, keys.publicKeyPem), /unsigned/);

  const other = generateReleaseKeyPair();
  assert.equal(verifyCanonical(manifest, signature, other.publicKeyPem), false);
});

test("generated manifest matches the platform version and compatibility pins", () => {
  const compat = loadCompat();
  const manifest = buildPlatformManifest({
    channel: "beta",
    compatibility: compat,
    gitCommit: "b".repeat(40),
    createdAt: "2026-12-31T12:00:00.000Z",
  });
  assert.equal(manifest.platformVersion, PLATFORM_VERSION);
  assert.equal(manifest.platformVersion, compat.devspaceVersion);
  assert.equal(manifest.desktop["dev-box"].version, PLATFORM_VERSION);
  assert.equal(manifest.desktop["admin-desktop"].version, PLATFORM_VERSION);
  assert.equal(manifest.images.api.tag, PLATFORM_VERSION);
  assert.equal(manifest.images["studio-worker"].image.endsWith("devspace-studio-worker"), true);
  assert.equal(manifest.forks.t3code.version, compat.apps.t3code.version);
  assert.equal(manifest.forks.openbot.displayName, "Devsist");
  parsePlatformManifest(manifest);
});

test("signed envelope round-trips and Tauri updater payload uses artefact URLs", () => {
  const keys = generateReleaseKeyPair();
  const manifest = buildPlatformManifest({
    channel: "stable",
    compatibility: loadCompat(),
    createdAt: "2026-12-31T00:00:00.000Z",
  });
  const envelope = {
    manifest,
    signature: signCanonical(manifest, keys.privateKeyPem),
    algorithm: "ed25519" as const,
  };
  const parsed = parseSignedPlatformRelease(envelope);
  assertValidSignature(parsed.manifest, parsed.signature, keys.publicKeyPem);
  const updater = toTauriUpdater(parsed.manifest, "dev-box", { "linux-x86_64": "minisign-placeholder" });
  assert.equal(updater.version, PLATFORM_VERSION);
  assert.ok(updater.platforms["linux-x86_64"]?.url.includes("AppImage"));
  assert.equal(updater.platforms["linux-x86_64"]?.signature, "minisign-placeholder");
  assert.ok(updater.platforms["windows-x86_64"]?.url.includes("setup.exe") || updater.platforms["windows-x86_64"]?.url.includes(".msi"));
});

test("parse rejects a channel other than stable or beta", () => {
  const manifest = buildPlatformManifest({ channel: "stable", compatibility: loadCompat() });
  assert.throws(() => parsePlatformManifest({ ...manifest, channel: "canary" }), /channel/);
});
