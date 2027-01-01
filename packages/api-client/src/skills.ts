import type {
  SkillDetailResponse,
  SkillInstallResponse,
  SkillInstalledListResponse,
  SkillListResponse,
  SkillOkResponse,
  SkillPreviewResponse,
  SkillRejectRequest,
  SkillUploadRequest,
} from "@devspace/contracts";
import { readJson, type ApiTransport } from "./http.js";

function catalogueQuery(params?: { q?: string; category?: string; cursor?: string; limit?: number }): string {
  const search = new URLSearchParams();
  if (params?.q) search.set("q", params.q);
  if (params?.category) search.set("category", params.category);
  if (params?.cursor) search.set("cursor", params.cursor);
  if (params?.limit) search.set("limit", String(params.limit));
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

export function createSkillsClient(transport: ApiTransport) {
  return {
    listSkillsCatalogue(params?: { q?: string; category?: string; cursor?: string; limit?: number }) {
      return transport
        .request(`/v1/skills/catalogue${catalogueQuery(params)}`)
        .then((response) => readJson<SkillListResponse>(response));
    },
    getSkill(id: string) {
      return transport
        .request(`/v1/skills/catalogue/${encodeURIComponent(id)}`)
        .then((response) => readJson<SkillDetailResponse>(response));
    },
    installSkill(id: string) {
      return transport
        .request(`/v1/skills/catalogue/${encodeURIComponent(id)}/install`, { method: "POST" })
        .then((response) => readJson<SkillInstallResponse>(response));
    },
    listInstalledSkills() {
      return transport.request("/v1/skills/installed").then((response) => readJson<SkillInstalledListResponse>(response));
    },
    uninstallSkill(slug: string) {
      return transport
        .request(`/v1/skills/installed/${encodeURIComponent(slug)}`, { method: "DELETE" })
        .then((response) => readJson<SkillOkResponse>(response));
    },
    updateInstalledSkill(slug: string) {
      return transport
        .request(`/v1/skills/installed/${encodeURIComponent(slug)}/update`, { method: "POST" })
        .then((response) => readJson<SkillInstallResponse>(response));
    },
    listMySkills(params?: { cursor?: string; limit?: number }) {
      return transport
        .request(`/v1/skills/mine${catalogueQuery(params)}`)
        .then((response) => readJson<SkillListResponse>(response));
    },
    previewSkillUpload(body: SkillUploadRequest) {
      return transport
        .request("/v1/skills/preview", { method: "POST", body: JSON.stringify(body) })
        .then((response) => readJson<SkillPreviewResponse>(response));
    },
    uploadSkill(body: SkillUploadRequest) {
      return transport
        .request("/v1/skills/upload", { method: "POST", body: JSON.stringify(body) })
        .then((response) => readJson<SkillDetailResponse>(response));
    },
    publishSkill(id: string) {
      return transport
        .request(`/v1/skills/${encodeURIComponent(id)}/publish`, { method: "POST" })
        .then((response) => readJson<SkillDetailResponse>(response));
    },
    listPendingSkills(params?: { cursor?: string; limit?: number }) {
      return transport
        .request(`/v1/admin/skills/pending${catalogueQuery(params)}`)
        .then((response) => readJson<SkillListResponse>(response));
    },
    approveSkill(id: string) {
      return transport
        .request(`/v1/admin/skills/${encodeURIComponent(id)}/approve`, { method: "POST" })
        .then((response) => readJson<SkillDetailResponse>(response));
    },
    rejectSkill(id: string, body?: SkillRejectRequest) {
      return transport
        .request(`/v1/admin/skills/${encodeURIComponent(id)}/reject`, {
          method: "POST",
          body: JSON.stringify(body ?? {}),
        })
        .then((response) => readJson<SkillDetailResponse>(response));
    },
  };
}
