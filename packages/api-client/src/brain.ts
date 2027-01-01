import type {
  BrainAppendLogRequest,
  BrainAppendLogResponse,
  BrainCreateProjectRequest,
  BrainDigestListResponse,
  BrainDigestResponse,
  BrainFileResponse,
  BrainJournalResponse,
  BrainListQuery,
  BrainLogListResponse,
  BrainMoneyListResponse,
  BrainMoneyResponse,
  BrainOverviewResponse,
  BrainProjectDetailResponse,
  BrainProjectListResponse,
  BrainRecordMoneyRequest,
  BrainReindexResponse,
  BrainSearchResponse,
  BrainTreeResponse,
  BrainUpdateProjectRequest,
} from "@devspace/contracts";
import { readJson, type ApiTransport } from "./http.js";

function qs(params?: BrainListQuery): string {
  const search = new URLSearchParams();
  if (params?.q) search.set("q", params.q);
  if (params?.project) search.set("project", params.project);
  if (params?.day) search.set("day", params.day);
  if (params?.kind) search.set("kind", params.kind);
  if (params?.cursor) search.set("cursor", params.cursor);
  if (params?.limit) search.set("limit", String(params.limit));
  const value = search.toString();
  return value ? `?${value}` : "";
}

export function createBrainClient(transport: ApiTransport) {
  return {
    ensureBrain() {
      return transport
        .request("/v1/brain/ensure", { method: "POST", body: JSON.stringify({}) })
        .then((response) => readJson<BrainOverviewResponse>(response));
    },
    getBrain() {
      return transport.request("/v1/brain").then((response) => readJson<BrainOverviewResponse>(response));
    },
    getBrainTree() {
      return transport.request("/v1/brain/tree").then((response) => readJson<BrainTreeResponse>(response));
    },
    getBrainFile(pathName: string) {
      return transport
        .request(`/v1/brain/file?path=${encodeURIComponent(pathName)}`)
        .then((response) => readJson<BrainFileResponse>(response));
    },
    listBrainProjects(params?: BrainListQuery) {
      return transport
        .request(`/v1/brain/projects${qs(params)}`)
        .then((response) => readJson<BrainProjectListResponse>(response));
    },
    createBrainProject(body: BrainCreateProjectRequest) {
      return transport
        .request("/v1/brain/projects", { method: "POST", body: JSON.stringify(body) })
        .then((response) => readJson<BrainProjectDetailResponse>(response));
    },
    getBrainProject(slug: string) {
      return transport
        .request(`/v1/brain/projects/${encodeURIComponent(slug)}`)
        .then((response) => readJson<BrainProjectDetailResponse>(response));
    },
    updateBrainProject(slug: string, body: BrainUpdateProjectRequest) {
      return transport
        .request(`/v1/brain/projects/${encodeURIComponent(slug)}`, { method: "PATCH", body: JSON.stringify(body) })
        .then((response) => readJson<BrainProjectDetailResponse>(response));
    },
    listBrainLogs(params?: BrainListQuery) {
      return transport.request(`/v1/brain/logs${qs(params)}`).then((response) => readJson<BrainLogListResponse>(response));
    },
    appendBrainLog(body: BrainAppendLogRequest) {
      return transport
        .request("/v1/brain/logs", { method: "POST", body: JSON.stringify(body) })
        .then((response) => readJson<BrainAppendLogResponse>(response));
    },
    searchBrain(params: BrainListQuery & { q: string }) {
      return transport.request(`/v1/brain/search${qs(params)}`).then((response) => readJson<BrainSearchResponse>(response));
    },
    listBrainMoney(params?: BrainListQuery) {
      return transport
        .request(`/v1/brain/money${qs(params)}`)
        .then((response) => readJson<BrainMoneyListResponse>(response));
    },
    recordBrainMoney(body: BrainRecordMoneyRequest) {
      return transport
        .request("/v1/brain/money", { method: "POST", body: JSON.stringify(body) })
        .then((response) => readJson<BrainMoneyResponse>(response));
    },
    getBrainJournal(day: string) {
      return transport
        .request(`/v1/brain/journal/${encodeURIComponent(day)}`)
        .then((response) => readJson<BrainJournalResponse>(response));
    },
    listBrainDigests(params?: BrainListQuery) {
      return transport
        .request(`/v1/brain/digests${qs(params)}`)
        .then((response) => readJson<BrainDigestListResponse>(response));
    },
    getBrainDigest(day: string) {
      return transport
        .request(`/v1/brain/digests/${encodeURIComponent(day)}`)
        .then((response) => readJson<BrainDigestResponse>(response));
    },
    recordBrainEvent(body: BrainAppendLogRequest) {
      return transport
        .request("/v1/brain/events", { method: "POST", body: JSON.stringify(body) })
        .then((response) => readJson<BrainAppendLogResponse>(response));
    },
    reindexBrain() {
      return transport
        .request("/v1/brain/reindex", { method: "POST", body: JSON.stringify({}) })
        .then((response) => readJson<BrainReindexResponse>(response));
    },
  };
}
