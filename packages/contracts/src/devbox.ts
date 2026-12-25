/** Area (a) devbox control. Add request and response types here. */

export type DevboxArea = "devbox-control";

export const DEVBOX_APPS = ["t3code", "openbot"] as const;
export type DevboxAppId = (typeof DEVBOX_APPS)[number];

export const RELEASE_CHANNELS = ["stable", "beta", "canary"] as const;
export type ReleaseChannel = (typeof RELEASE_CHANNELS)[number];

export const QUOTA_PERIODS = ["session", "weekly", "monthly", "other"] as const;
export type QuotaPeriod = (typeof QUOTA_PERIODS)[number];

export type UserDevboxApp = {
  appId: DevboxAppId;
  enabled: boolean;
  channel: ReleaseChannel;
  updatedAt: string;
};

export type ProviderQuota = {
  id: string;
  userId: string;
  provider: string;
  period: QuotaPeriod;
  limitUnits: number;
  usedUnits: number;
  updatedAt: string;
};

export type UserDevboxAccess = {
  userId: string;
  regionId: string | null;
  devboxEnabled: boolean;
  apps: UserDevboxApp[];
  quotas: ProviderQuota[];
};

export type FeatureSwitch = {
  id: string;
  name: string;
  enabled: boolean;
  updatedAt: string;
};

export type FeatureReservation = {
  id: string;
  featureId: string;
  userId: string | null;
  regionId: string | null;
  resourceKind: string;
  status: "reserved" | "released";
  reservedAt: string;
  releasedAt: string | null;
};

export type AppRelease = {
  id: string;
  appId: DevboxAppId;
  version: string;
  notes: string;
  channel: ReleaseChannel;
  createdAt: string;
};

export type AppReleaseState = {
  appId: DevboxAppId;
  channel: ReleaseChannel;
  current: AppRelease | null;
  previous: AppRelease | null;
  releases: AppRelease[];
};

export type OpenBotInstanceDefault = {
  enabled: boolean;
  instanceId: string;
  displayName: string;
};

export type DevboxDefaults = {
  id: string;
  regionId: string | null;
  apps: DevboxAppId[];
  channel: ReleaseChannel;
  openbotInstance: OpenBotInstanceDefault;
  updatedAt: string;
};

export type RegionMigration = {
  id: string;
  userId: string;
  fromRegionId: string | null;
  toRegionId: string;
  status: "completed" | "failed";
  reason: string;
  actorUserId: string | null;
  createdAt: string;
};
