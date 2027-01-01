import type {
  AdminCatalogueUpsertRequest,
  AppMcpConfigResponse,
  CreateMarketplaceConnectionRequest,
  EnableMarketplaceAppsRequest,
  ListMarketplaceConnectionsResponse,
  MarketplaceAppId,
  McpCatalogueDetailResponse,
  McpCatalogueListQuery,
  McpCatalogueListResponse,
  PatchMarketplaceConnectionRequest,
  SkillOrgPublishRequest,
  TestMarketplaceConnectionResponse,
} from "@devspace/contracts";
import { readJson, type ApiTransport } from "./http.js";

function catalogueQuery(params?: McpCatalogueListQuery): string {
  const search = new URLSearchParams();
  if (params?.q) search.set("q", params.q);
  if (params?.category) search.set("category", params.category);
  if (params?.status) search.set("status", params.status);
  if (params?.cursor) search.set("cursor", params.cursor);
  if (params?.limit) search.set("limit", String(params.limit));
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

export function createMarketplaceClient(transport: ApiTransport) {
  return {
    listMcpCatalogue(params?: McpCatalogueListQuery) {
      return transport
        .request(`/v1/marketplace/catalogue${catalogueQuery(params)}`)
        .then((response) => readJson<McpCatalogueListResponse>(response));
    },
    getMcpCatalogueEntry(id: string) {
      return transport
        .request(`/v1/marketplace/catalogue/${encodeURIComponent(id)}`)
        .then((response) => readJson<McpCatalogueDetailResponse>(response));
    },
    listMarketplaceConnections() {
      return transport
        .request("/v1/marketplace/connections")
        .then((response) => readJson<ListMarketplaceConnectionsResponse>(response));
    },
    getMarketplaceConnection(id: string) {
      return transport
        .request(`/v1/marketplace/connections/${encodeURIComponent(id)}`)
        .then((response) => readJson<{ connection: ListMarketplaceConnectionsResponse["connections"][number] }>(response));
    },
    createMarketplaceConnection(body: CreateMarketplaceConnectionRequest) {
      return transport
        .request("/v1/marketplace/connections", {
          method: "POST",
          headers: body.idempotencyKey ? { "Idempotency-Key": body.idempotencyKey } : undefined,
          body: JSON.stringify(body),
        })
        .then((response) => readJson<{ connection: ListMarketplaceConnectionsResponse["connections"][number] }>(response));
    },
    updateMarketplaceConnection(id: string, body: PatchMarketplaceConnectionRequest) {
      return transport
        .request(`/v1/marketplace/connections/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) })
        .then((response) => readJson<{ connection: ListMarketplaceConnectionsResponse["connections"][number] }>(response));
    },
    enableMarketplaceConnection(id: string, body: EnableMarketplaceAppsRequest) {
      return transport
        .request(`/v1/marketplace/connections/${encodeURIComponent(id)}/enable`, {
          method: "POST",
          body: JSON.stringify(body),
        })
        .then((response) => readJson<{ connection: ListMarketplaceConnectionsResponse["connections"][number] }>(response));
    },
    deleteMarketplaceConnection(id: string) {
      return transport
        .request(`/v1/marketplace/connections/${encodeURIComponent(id)}`, { method: "DELETE" })
        .then((response) => readJson<{ ok: true }>(response));
    },
    testMarketplaceConnection(id: string) {
      return transport
        .request(`/v1/marketplace/connections/${encodeURIComponent(id)}/test`, { method: "POST" })
        .then((response) => readJson<TestMarketplaceConnectionResponse>(response));
    },
    startMarketplaceOAuth(id: string) {
      return transport
        .request(`/v1/marketplace/connections/${encodeURIComponent(id)}/oauth/start`, { method: "POST" })
        .then((response) => readJson<{ authorizeUrl: string; state: string; connectionId: string }>(response));
    },
    refreshMarketplaceOAuth(id: string) {
      return transport
        .request(`/v1/marketplace/connections/${encodeURIComponent(id)}/oauth/refresh`, { method: "POST" })
        .then((response) => readJson<{ connection: ListMarketplaceConnectionsResponse["connections"][number] }>(response));
    },
    getAppMcpConfig(appId: MarketplaceAppId) {
      return transport
        .request(`/v1/apps/${encodeURIComponent(appId)}/mcp-config`)
        .then((response) => readJson<AppMcpConfigResponse>(response));
    },
    upsertAdminMcpCatalogue(body: AdminCatalogueUpsertRequest) {
      return transport
        .request("/v1/admin/marketplace/catalogue", { method: "POST", body: JSON.stringify(body) })
        .then((response) => readJson<McpCatalogueDetailResponse>(response));
    },
    orgPublishSkill(id: string, body?: SkillOrgPublishRequest) {
      return transport
        .request(`/v1/admin/skills/${encodeURIComponent(id)}/org-publish`, {
          method: "POST",
          body: JSON.stringify(body ?? {}),
        })
        .then((response) => readJson<{ skill: unknown }>(response));
    },
  };
}
