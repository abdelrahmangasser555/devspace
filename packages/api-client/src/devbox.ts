import type {
  AppReleaseState,
  DevboxAppId,
  DevboxDefaults,
  FeatureReservation,
  FeatureSwitch,
  RegionMigration,
  ReleaseChannel,
  UserDevboxAccess,
} from "@devspace/contracts";
import { readJson, type ApiTransport } from "./http.js";

/** Area (a) client methods. Add them here; `createApiClient` already spreads this object. */
export function createDevboxClient(transport: ApiTransport) {
  return {
    getUserDevboxAccess(userId: string) {
      return transport
        .request(`/v1/admin/users/${userId}/devbox-access`)
        .then((response) => readJson<UserDevboxAccess>(response));
    },
    setUserDevboxApps(userId: string, apps: { appId: DevboxAppId; enabled: boolean }[]) {
      return transport
        .request(`/v1/admin/users/${userId}/apps`, {
          method: "PUT",
          body: JSON.stringify({ apps }),
        })
        .then((response) => readJson<UserDevboxAccess>(response));
    },
    setUserDevboxChannels(userId: string, channels: { appId: DevboxAppId; channel: ReleaseChannel }[]) {
      return transport
        .request(`/v1/admin/users/${userId}/channels`, {
          method: "PUT",
          body: JSON.stringify({ channels }),
        })
        .then((response) => readJson<UserDevboxAccess>(response));
    },
    setUserDevboxRegion(userId: string, regionId: string | null) {
      return transport
        .request(`/v1/admin/users/${userId}/devbox-region`, {
          method: "PUT",
          body: JSON.stringify({ regionId }),
        })
        .then((response) => readJson<UserDevboxAccess>(response));
    },
    setUserProviderQuota(
      userId: string,
      body: { provider: string; period: string; limitUnits: number },
    ) {
      return transport
        .request(`/v1/admin/users/${userId}/quotas`, {
          method: "PUT",
          body: JSON.stringify(body),
        })
        .then((response) => readJson<UserDevboxAccess>(response));
    },
    listFeatureSwitches() {
      return transport
        .request("/v1/admin/features")
        .then((response) => readJson<{ features: FeatureSwitch[] }>(response));
    },
    setFeatureSwitch(featureId: string, enabled: boolean) {
      return transport
        .request(`/v1/admin/features/${featureId}`, {
          method: "PUT",
          body: JSON.stringify({ enabled }),
        })
        .then((response) => readJson<{ feature: FeatureSwitch; released: number }>(response));
    },
    listFeatureReservations(featureId: string) {
      return transport
        .request(`/v1/admin/features/${featureId}/reservations`)
        .then((response) => readJson<{ reservations: FeatureReservation[] }>(response));
    },
    reserveFeature(featureId: string, body: { userId?: string; resourceKind: string }) {
      return transport
        .request(`/v1/admin/features/${featureId}/reservations`, {
          method: "POST",
          body: JSON.stringify(body),
        })
        .then((response) => readJson<{ reservation: FeatureReservation }>(response));
    },
    getAppReleases(appId: DevboxAppId, channel: ReleaseChannel = "stable") {
      return transport
        .request(`/v1/admin/apps/${appId}/releases?channel=${channel}`)
        .then((response) => readJson<AppReleaseState>(response));
    },
    registerAppRelease(
      appId: DevboxAppId,
      body: { version: string; notes: string; channel?: ReleaseChannel },
    ) {
      return transport
        .request(`/v1/admin/apps/${appId}/releases`, {
          method: "POST",
          body: JSON.stringify(body),
        })
        .then((response) => readJson<AppReleaseState>(response));
    },
    rollbackAppRelease(appId: DevboxAppId, channel: ReleaseChannel = "stable") {
      return transport
        .request(`/v1/admin/apps/${appId}/rollback`, {
          method: "POST",
          body: JSON.stringify({ channel }),
        })
        .then((response) => readJson<AppReleaseState>(response));
    },
    getDevboxDefaults(regionId?: string | null) {
      const query = regionId ? `?regionId=${encodeURIComponent(regionId)}` : "";
      return transport
        .request(`/v1/admin/devbox-defaults${query}`)
        .then((response) => readJson<{ defaults: DevboxDefaults }>(response));
    },
    setDevboxDefaults(body: {
      regionId?: string | null;
      apps: DevboxAppId[];
      channel: ReleaseChannel;
      openbotInstance: DevboxDefaults["openbotInstance"];
    }) {
      return transport
        .request("/v1/admin/devbox-defaults", {
          method: "PUT",
          body: JSON.stringify(body),
        })
        .then((response) => readJson<{ defaults: DevboxDefaults }>(response));
    },
    listRegionMigrations(userId: string) {
      return transport
        .request(`/v1/admin/users/${userId}/region-migrations`)
        .then((response) => readJson<{ migrations: RegionMigration[] }>(response));
    },
    migrateUserRegion(userId: string, body: { toRegionId: string; reason?: string }) {
      return transport
        .request(`/v1/admin/users/${userId}/region-migrations`, {
          method: "POST",
          body: JSON.stringify(body),
        })
        .then((response) => readJson<{ migration: RegionMigration; access: UserDevboxAccess }>(response));
    },
  };
}
