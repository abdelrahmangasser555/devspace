import type { UsageDetailResponse, WorkspaceDoctorResponse, WorkspaceStatusResponse } from "@devspace/contracts";
import { readJson, type ApiTransport } from "./http.js";

export function createWorkspaceClient(transport: ApiTransport) {
  return {
    getUsageDetail(query: { provider?: string; from?: string; to?: string } = {}) {
      const params = new URLSearchParams();
      if (query.provider) params.set("provider", query.provider);
      if (query.from) params.set("from", query.from);
      if (query.to) params.set("to", query.to);
      const suffix = params.size ? `?${params}` : "";
      return transport.request(`/v1/usage${suffix}`).then((response) => readJson<UsageDetailResponse>(response));
    },
    getWorkspace() {
      return transport.request("/v1/workspace").then((response) => readJson<WorkspaceStatusResponse>(response));
    },
    doctorWorkspace(userId: string, repair = true) {
      return transport
        .request(`/v1/admin/users/${userId}/workspace/doctor`, {
          method: "POST",
          body: JSON.stringify({ repair }),
        })
        .then((response) => readJson<WorkspaceDoctorResponse>(response));
    },
  };
}
