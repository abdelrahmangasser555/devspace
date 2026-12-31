import type {
  PlatformReleaseEnvelope,
  PlatformReleaseListResponse,
  PublishPlatformReleaseRequest,
  TauriUpdaterResponse,
} from "@devspace/contracts";
import { readJson, type ApiTransport } from "./http.js";

export function createReleaseClient(transport: ApiTransport) {
  return {
    getLatestPlatformRelease(channel: "stable" | "beta" = "stable") {
      return transport
        .request(`/v1/releases/latest?channel=${encodeURIComponent(channel)}`)
        .then((response) => readJson<PlatformReleaseEnvelope>(response));
    },
    getTauriUpdater(target: string, arch: string, currentVersion: string, channel: "stable" | "beta" = "stable") {
      return transport
        .request(
          `/v1/releases/tauri/${encodeURIComponent(target)}/${encodeURIComponent(arch)}/${encodeURIComponent(currentVersion)}?channel=${encodeURIComponent(channel)}`,
        )
        .then((response) => readJson<TauriUpdaterResponse>(response));
    },
    listPlatformReleases(channel: "stable" | "beta" = "stable") {
      return transport
        .request(`/v1/admin/platform-releases?channel=${encodeURIComponent(channel)}`)
        .then((response) => readJson<PlatformReleaseListResponse>(response));
    },
    publishPlatformRelease(body: PublishPlatformReleaseRequest) {
      return transport
        .request("/v1/admin/platform-releases", {
          method: "POST",
          body: JSON.stringify(body),
        })
        .then((response) => readJson<PlatformReleaseEnvelope>(response));
    },
  };
}
