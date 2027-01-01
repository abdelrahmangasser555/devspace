import { PLATFORM_VERSION } from "@devspace/contracts";
import {
  DESKTOP_APP_IDS,
  FORK_APP_IDS,
  isPlatformChannel,
  isSha256Hex,
  PLATFORM_RELEASE_SCHEMA_VERSION,
  RELEASE_IMAGE_IDS,
  type PlatformReleaseManifest,
  type SignedPlatformRelease,
} from "./schema.js";

export class ManifestParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ManifestParseError";
  }
}

function fail(message: string): never {
  throw new ManifestParseError(message);
}

function asObject(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(label + " must be an object");
  return value as Record<string, unknown>;
}

function asString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value) fail(label + " must be a non-empty string");
  return value;
}

export function parsePlatformManifest(input: unknown): PlatformReleaseManifest {
  const raw = asObject(input, "manifest");
  if (raw.schemaVersion !== PLATFORM_RELEASE_SCHEMA_VERSION) fail("unsupported schemaVersion");
  const platformVersion = asString(raw.platformVersion, "platformVersion");
  const channel = asString(raw.channel, "channel");
  if (!isPlatformChannel(channel)) fail("channel must be stable or beta");
  const minPlatformVersion = asString(raw.minPlatformVersion, "minPlatformVersion");
  const contracts = asObject(raw.contracts, "contracts");
  for (const key of ["launch", "status", "mcp"] as const) {
    if (!Number.isInteger(contracts[key])) fail("contracts." + key + " must be an integer");
  }

  const desktop = asObject(raw.desktop, "desktop");
  for (const id of DESKTOP_APP_IDS) {
    const app = asObject(desktop[id], "desktop." + id);
    if (asString(app.version, id + ".version") !== platformVersion) {
      fail("desktop." + id + " version must match platformVersion");
    }
    asString(app.minVersion, id + ".minVersion");
    if (!Array.isArray(app.artifacts)) fail(id + ".artifacts must be an array");
    for (const artifact of app.artifacts) {
      const item = asObject(artifact, id + " artifact");
      const sha = item.sha256;
      if (sha !== null && sha !== undefined && !isSha256Hex(String(sha))) fail(id + " artifact sha256 must be 64 hex chars or null");
    }
  }

  const images = asObject(raw.images, "images");
  for (const id of RELEASE_IMAGE_IDS) {
    const image = asObject(images[id], "images." + id);
    asString(image.image, id + ".image");
    if (asString(image.tag, id + ".tag") !== platformVersion && image.tag !== "devspace") {
      fail("images." + id + " tag must be the platform version or the development tag");
    }
  }

  const forks = asObject(raw.forks, "forks");
  for (const id of FORK_APP_IDS) {
    const fork = asObject(forks[id], "forks." + id);
    asString(fork.version, id + ".version");
    asString(fork.commit, id + ".commit");
    asString(fork.minVersion, id + ".minVersion");
  }

  return raw as unknown as PlatformReleaseManifest;
}

export function parseSignedPlatformRelease(input: unknown): SignedPlatformRelease {
  const raw = asObject(input, "signed release");
  const manifest = parsePlatformManifest(raw.manifest);
  const signature = asString(raw.signature, "signature");
  if (raw.algorithm !== "ed25519") fail("algorithm must be ed25519");
  return { manifest, signature, algorithm: "ed25519" };
}

export function assertManifestMatchesPlatform(manifest: PlatformReleaseManifest, platformVersion = PLATFORM_VERSION): void {
  if (manifest.platformVersion !== platformVersion) {
    fail("manifest platformVersion " + manifest.platformVersion + " != " + platformVersion);
  }
}
