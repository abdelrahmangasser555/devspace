import type {
  CreateConnectionRequest,
  CreateConnectionResponse,
  ListConnectionsResponse,
} from "@devspace/contracts";
import { readJson, type ApiTransport } from "./http.js";

/** Area (c) client methods. Add them here; `createApiClient` already spreads this object. */
export function createConnectionsClient(transport: ApiTransport) {
  return {
    listConnections() {
      return transport.request("/v1/connections").then((response) => readJson<ListConnectionsResponse>(response));
    },
    createConnection(body: CreateConnectionRequest) {
      return transport
        .request("/v1/connections", {
          method: "POST",
          body: JSON.stringify(body),
        })
        .then((response) => readJson<CreateConnectionResponse>(response));
    },
    deleteConnection(id: string) {
      return transport
        .request(`/v1/connections/${encodeURIComponent(id)}`, { method: "DELETE" })
        .then((response) => readJson<{ ok: true }>(response));
    },
  };
}
