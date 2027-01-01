/** Platform release manifests (phase 6). Desktop updater and admin publish use these shapes. */

export const PLATFORM_CHANNELS = ["stable", "beta"] as const;
export type PlatformChannel = (typeof PLATFORM_CHANNELS)[number];

export type ReleaseChecksum = {
  sha256: string | null;
};

export type PlatformReleaseEnvelope = {
  manifest: unknown;
  signature: string;
  algorithm: "ed25519";
};

export type PlatformReleaseListItem = {
  id: string;
  version: string;
  channel: PlatformChannel;
  createdAt: string;
};

export type PlatformReleaseListResponse = {
  releases: PlatformReleaseListItem[];
};

export type PublishPlatformReleaseRequest = {
  channel: PlatformChannel;
  manifest: unknown;
  signature: string;
};

export type TauriUpdaterPlatform = {
  signature: string;
  url: string;
};

export type TauriUpdaterResponse = {
  version: string;
  notes: string;
  pub_date: string;
  platforms: Record<string, TauriUpdaterPlatform>;
};
