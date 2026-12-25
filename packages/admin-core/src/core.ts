import type { ApiClient } from "@devspace/api-client";
import type { DevboxAppId, ReleaseChannel } from "@devspace/contracts";

export type AdminCore = ReturnType<typeof createAdminCore>;

export function createAdminCore(client: ApiClient) {
  return {
    me: () => client.me(),
    permissions: () => client.permissions(),
    listFeatures: () => client.listFeatureSwitches(),
    setFeature: (featureId: string, enabled: boolean) => client.setFeatureSwitch(featureId, enabled),
    userAccess: (userId: string) => client.getUserDevboxAccess(userId),
    setUserApps: (userId: string, apps: { appId: DevboxAppId; enabled: boolean }[]) =>
      client.setUserDevboxApps(userId, apps),
    setUserChannels: (userId: string, channels: { appId: DevboxAppId; channel: ReleaseChannel }[]) =>
      client.setUserDevboxChannels(userId, channels),
    setUserQuota: (userId: string, body: { provider: string; period: string; limitUnits: number }) =>
      client.setUserProviderQuota(userId, body),
    listReleases: (appId: DevboxAppId, channel?: ReleaseChannel) => client.getAppReleases(appId, channel),
    registerRelease: (
      appId: DevboxAppId,
      body: { version: string; notes: string; channel?: ReleaseChannel },
    ) => client.registerAppRelease(appId, body),
    rollbackRelease: (appId: DevboxAppId, channel?: ReleaseChannel) => client.rollbackAppRelease(appId, channel),
    defaults: (regionId?: string | null) => client.getDevboxDefaults(regionId),
    setDefaults: (body: Parameters<ApiClient["setDevboxDefaults"]>[0]) => client.setDevboxDefaults(body),
    migrateRegion: (userId: string, body: { toRegionId: string; reason?: string }) =>
      client.migrateUserRegion(userId, body),
    listMigrations: (userId: string) => client.listRegionMigrations(userId),
  };
}
