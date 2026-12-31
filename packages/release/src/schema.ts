import { PLATFORM_VERSION, type ReleaseChannel } from "@devspace/contracts";

export const PLATFORM_RELEASE_SCHEMA_VERSION = 1 as const;
export const PLATFORM_CHANNELS = ["stable", "beta"] as const;
export type PlatformChannel = (typeof PLATFORM_CHANNELS)[number];

export const RELEASE_IMAGE_IDS = [
  "api",
  "ai-proxy",
  "mcp-gateway",
  "cloud",
  "studio-worker",
  "harness-test-echo",
  "harness-admin-control",
  "harness-servers-ops",
  "harness-skills",
  "harness-brain",
  "harness-video",
  "harness-presentations",
  "harness-finance",
] as const;
export type ReleaseImageId = (typeof RELEASE_IMAGE_IDS)[number];

export const DESKTOP_APP_IDS = ["dev-box", "admin-desktop"] as const;
export type DesktopAppId = (typeof DESKTOP_APP_IDS)[number];

export const FORK_APP_IDS = ["t3code", "openbot"] as const;
export type ForkAppId = (typeof FORK_APP_IDS)[number];

export type ChecksumSha256 = string;

export type ReleaseArtifact = {
  os: "linux" | "windows" | "darwin";
  arch: "x86_64" | "aarch64";
  kind: "appimage" | "deb" | "nsis" | "msi" | "dmg";
  filename: string;
  url: string;
  sha256: ChecksumSha256 | null;
};

export type DesktopRelease = {
  id: DesktopAppId;
  displayName: string;
  version: string;
  identifier: string;
  minVersion: string;
  artifacts: ReleaseArtifact[];
};

export type ImageRelease = {
  id: ReleaseImageId;
  image: string;
  tag: string;
  digest: string | null;
  sha256: ChecksumSha256 | null;
};

export type ForkRelease = {
  id: ForkAppId;
  displayName: string;
  version: string;
  minVersion: string;
  channel: ReleaseChannel;
  repository: string;
  commit: string;
  image: string;
  imageDigest: string | null;
  sha256: ChecksumSha256 | null;
  contracts: { launch: number; status: number; mcp: number };
};

export type CompatibilityContracts = { launch: number; status: number; mcp: number };

export type PlatformReleaseManifest = {
  schemaVersion: typeof PLATFORM_RELEASE_SCHEMA_VERSION;
  platformVersion: string;
  channel: PlatformChannel;
  createdAt: string;
  gitCommit: string | null;
  minPlatformVersion: string;
  contracts: CompatibilityContracts;
  desktop: Record<DesktopAppId, DesktopRelease>;
  images: Record<ReleaseImageId, ImageRelease>;
  forks: Record<ForkAppId, ForkRelease>;
};

export type SignedPlatformRelease = {
  manifest: PlatformReleaseManifest;
  signature: string;
  algorithm: "ed25519";
};

export const IMAGE_REPOSITORY_PREFIX = "ghcr.io/abdelrahmangasser555/devspace";

export function imageRef(id: ReleaseImageId, version = PLATFORM_VERSION): string {
  return `${IMAGE_REPOSITORY_PREFIX}-${id}:${version}`;
}

export function isPlatformChannel(value: string): value is PlatformChannel {
  return (PLATFORM_CHANNELS as readonly string[]).includes(value);
}

export function isSha256Hex(value: string | null | undefined): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

export function isDigest(value: string | null | undefined): boolean {
  return value === null || value === undefined || /^sha256:[0-9a-f]{64}$/.test(value);
}
