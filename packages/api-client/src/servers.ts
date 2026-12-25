import type {
  AnalyticsUsageResponse,
  ServerCreateRequest,
  ServerCreateResponse,
  ServerHealth,
  ServerListResponse,
  ServerLogLine,
  ServerPin,
  ServerRecord,
  DeviceMetricsSnapshot,
} from "@devspace/contracts";
import { readJson, type ApiTransport } from "./http.js";

function queryString(query: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === "") continue;
    params.set(key, String(value));
  }
  const encoded = params.toString();
  return encoded ? `?${encoded}` : "";
}

/** Area (b) client methods. Add them here; `createApiClient` already spreads this object. */
export function createServersClient(transport: ApiTransport) {
  return {
    listServers(regionId?: string) {
      return transport
        .request(`/v1/admin/servers${queryString({ regionId })}`)
        .then((response) => readJson<ServerListResponse>(response));
    },
    addServer(body: ServerCreateRequest) {
      return transport
        .request("/v1/admin/servers", { method: "POST", body: JSON.stringify(body) })
        .then((response) => readJson<ServerCreateResponse>(response));
    },
    removeServer(id: string) {
      return transport
        .request(`/v1/admin/servers/${id}`, { method: "DELETE" })
        .then((response) => readJson<{ ok: true }>(response));
    },
    listServerHealth() {
      return transport
        .request("/v1/admin/servers/health")
        .then((response) => readJson<{ servers: Array<ServerRecord & { metrics: DeviceMetricsSnapshot | null }> }>(response));
    },
    serverHealth(id: string) {
      return transport
        .request(`/v1/admin/servers/${id}/health`)
        .then((response) => readJson<{ server: ServerRecord; health: ServerHealth }>(response));
    },
    serverMetrics(id: string, query: { from?: string; to?: string; limit?: number } = {}) {
      return transport
        .request(`/v1/admin/servers/${id}/metrics${queryString(query)}`)
        .then((response) => readJson<{ server: ServerRecord; metrics: DeviceMetricsSnapshot[] }>(response));
    },
    serverLogs(
      id: string,
      query: { q?: string; source?: string; level?: string; from?: string; to?: string; afterSeq?: number; limit?: number } = {},
    ) {
      return transport
        .request(`/v1/admin/servers/${id}/logs${queryString(query)}`)
        .then((response) => readJson<{ lines: ServerLogLine[] }>(response));
    },
    pinUserToServer(userId: string, serverId: string) {
      return transport
        .request("/v1/admin/servers/pins", { method: "PUT", body: JSON.stringify({ userId, serverId }) })
        .then((response) => readJson<{ pin: ServerPin }>(response));
    },
    userServerPin(userId: string) {
      return transport
        .request(`/v1/admin/servers/pins/${userId}`)
        .then((response) => readJson<{ pin: ServerPin }>(response));
    },
    analyticsUsage(query: {
      userId?: string;
      regionId?: string;
      provider?: string;
      from?: string;
      to?: string;
      groupBy?: string;
    } = {}) {
      return transport
        .request(`/v1/admin/analytics/usage${queryString(query)}`)
        .then((response) => readJson<AnalyticsUsageResponse>(response));
    },
    analyticsUser(id: string, query: { provider?: string; from?: string; to?: string } = {}) {
      return transport
        .request(`/v1/admin/analytics/users/${id}${queryString(query)}`)
        .then((response) =>
          readJson<{
            user: { id: string; email: string; regionId: string | null };
            totals: AnalyticsUsageResponse["totals"];
            providers: Array<{ provider: string; units: number; costUnits: number; records: number }>;
          }>(response),
        );
    },
  };
}
