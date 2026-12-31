import type {
  StudioActualsResponse,
  StudioAudioProcessRequest,
  StudioCreateDeckRequest,
  StudioCreateDiagramRequest,
  StudioCreateDocumentRequest,
  StudioCreateModelRequest,
  StudioCreateVideoRequest,
  StudioDataQueryRequest,
  StudioDeck,
  StudioDiagram,
  StudioDocument,
  StudioExportDeckRequest,
  StudioExportDocumentRequest,
  StudioExportFinanceRequest,
  StudioFileMeta,
  StudioFinanceModel,
  StudioImageInfo,
  StudioImageTransformRequest,
  StudioInvoice,
  StudioJobListResponse,
  StudioJobResponse,
  StudioListArtifactsResponse,
  StudioListQuery,
  StudioPatchDeckRequest,
  StudioPatchModelRequest,
  StudioPatchVideoRequest,
  StudioPdfOpRequest,
  StudioProbe,
  StudioRenderDiagramRequest,
  StudioRenderRequest,
  StudioSpreadsheetPage,
  StudioStreamTicket,
  StudioStreamTicketRequest,
  StudioVideoProject,
} from "@devspace/contracts";
import { readJson, type ApiTransport } from "./http.js";

function qs(params?: StudioListQuery): string {
  const search = new URLSearchParams();
  if (params?.q) search.set("q", params.q);
  if (params?.project) search.set("project", params.project);
  if (params?.kind) search.set("kind", params.kind);
  if (params?.state) search.set("state", params.state);
  if (params?.from) search.set("from", params.from);
  if (params?.to) search.set("to", params.to);
  if (params?.cursor) search.set("cursor", params.cursor);
  if (params?.limit) search.set("limit", String(params.limit));
  const value = search.toString();
  return value ? `?${value}` : "";
}

export function createStudioClient(transport: ApiTransport) {
  return {
    listStudioJobs(params?: StudioListQuery) {
      return transport.request(`/v1/studio/jobs${qs(params)}`).then((r) => readJson<StudioJobListResponse>(r));
    },
    getStudioJob(jobId: string) {
      return transport.request(`/v1/studio/jobs/${encodeURIComponent(jobId)}`).then((r) => readJson<StudioJobResponse>(r));
    },
    cancelStudioJob(jobId: string) {
      return transport
        .request(`/v1/studio/jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST", body: JSON.stringify({}) })
        .then((r) => readJson<StudioJobResponse>(r));
    },
    createStudioStreamTicket(body: StudioStreamTicketRequest) {
      return transport
        .request("/v1/studio/stream-ticket", { method: "POST", body: JSON.stringify(body) })
        .then((r) => readJson<StudioStreamTicket>(r));
    },
    getStudioFileMeta(pathName: string) {
      return transport
        .request(`/v1/studio/file-meta?path=${encodeURIComponent(pathName)}`)
        .then((r) => readJson<StudioFileMeta>(r));
    },
    probeStudioFile(pathName: string) {
      return transport
        .request(`/v1/studio/probe?path=${encodeURIComponent(pathName)}`)
        .then((r) => readJson<{ probe: StudioProbe } | StudioJobResponse>(r));
    },
    getStudioSpreadsheet(pathName: string, sheet?: string, cursor?: string, limit?: number) {
      const search = new URLSearchParams({ path: pathName });
      if (sheet) search.set("sheet", sheet);
      if (cursor) search.set("cursor", cursor);
      if (limit) search.set("limit", String(limit));
      return transport.request(`/v1/studio/spreadsheet?${search}`).then((r) => readJson<StudioSpreadsheetPage>(r));
    },
    listStudioVideo(params?: StudioListQuery) {
      return transport.request(`/v1/studio/video${qs(params)}`).then((r) => readJson<StudioListArtifactsResponse>(r));
    },
    createStudioVideo(body: StudioCreateVideoRequest) {
      return transport
        .request("/v1/studio/video", { method: "POST", body: JSON.stringify(body) })
        .then((r) => readJson<{ project: StudioVideoProject }>(r));
    },
    getStudioVideo(id: string) {
      return transport.request(`/v1/studio/video/${encodeURIComponent(id)}`).then((r) => readJson<{ project: StudioVideoProject }>(r));
    },
    patchStudioVideo(id: string, body: StudioPatchVideoRequest) {
      return transport
        .request(`/v1/studio/video/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) })
        .then((r) => readJson<{ project: StudioVideoProject }>(r));
    },
    renderStudioVideo(id: string, body: StudioRenderRequest = {}) {
      return transport
        .request(`/v1/studio/video/${encodeURIComponent(id)}/render`, { method: "POST", body: JSON.stringify(body) })
        .then((r) => readJson<StudioJobResponse>(r));
    },
    listStudioPresentations(params?: StudioListQuery) {
      return transport.request(`/v1/studio/presentations${qs(params)}`).then((r) => readJson<StudioListArtifactsResponse>(r));
    },
    createStudioPresentation(body: StudioCreateDeckRequest) {
      return transport
        .request("/v1/studio/presentations", { method: "POST", body: JSON.stringify(body) })
        .then((r) => readJson<{ deck: StudioDeck }>(r));
    },
    getStudioPresentation(id: string) {
      return transport.request(`/v1/studio/presentations/${encodeURIComponent(id)}`).then((r) => readJson<{ deck: StudioDeck }>(r));
    },
    patchStudioPresentation(id: string, body: StudioPatchDeckRequest) {
      return transport
        .request(`/v1/studio/presentations/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) })
        .then((r) => readJson<{ deck: StudioDeck }>(r));
    },
    exportStudioPresentation(id: string, body: StudioExportDeckRequest) {
      return transport
        .request(`/v1/studio/presentations/${encodeURIComponent(id)}/export`, { method: "POST", body: JSON.stringify(body) })
        .then((r) => readJson<StudioJobResponse>(r));
    },
    getStudioPresentationManifest(id: string) {
      return transport
        .request(`/v1/studio/presentations/${encodeURIComponent(id)}/manifest`)
        .then((r) => readJson<{ title: string; theme: string; aspect: string; slides: Array<{ id: string; title: string }> }>(r));
    },
    listStudioFinanceModels(params?: StudioListQuery) {
      return transport.request(`/v1/studio/finance/models${qs(params)}`).then((r) => readJson<StudioListArtifactsResponse>(r));
    },
    createStudioFinanceModel(body: StudioCreateModelRequest) {
      return transport
        .request("/v1/studio/finance/models", { method: "POST", body: JSON.stringify(body) })
        .then((r) => readJson<{ model: StudioFinanceModel }>(r));
    },
    getStudioFinanceModel(id: string) {
      return transport
        .request(`/v1/studio/finance/models/${encodeURIComponent(id)}`)
        .then((r) => readJson<{ model: StudioFinanceModel }>(r));
    },
    patchStudioFinanceModel(id: string, body: StudioPatchModelRequest) {
      return transport
        .request(`/v1/studio/finance/models/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) })
        .then((r) => readJson<{ model: StudioFinanceModel }>(r));
    },
    exportStudioFinance(id: string, body: StudioExportFinanceRequest) {
      return transport
        .request(`/v1/studio/finance/models/${encodeURIComponent(id)}/export`, { method: "POST", body: JSON.stringify(body) })
        .then((r) => readJson<StudioJobResponse>(r));
    },
    getStudioFinanceActuals(params?: StudioListQuery) {
      return transport.request(`/v1/studio/finance/actuals${qs(params)}`).then((r) => readJson<StudioActualsResponse>(r));
    },
    createStudioInvoice(body: { customer: string; currency?: string; lines: unknown[]; confirm?: boolean }) {
      return transport
        .request("/v1/studio/finance/invoices", { method: "POST", body: JSON.stringify(body) })
        .then((r) => readJson<{ invoice: StudioInvoice }>(r));
    },
    transitionStudioInvoice(id: string, action: "issue" | "paid" | "void", confirm: boolean) {
      return transport
        .request(`/v1/studio/finance/invoices/${encodeURIComponent(id)}/transition`, {
          method: "POST",
          body: JSON.stringify({ action, confirm }),
        })
        .then((r) => readJson<{ invoice: StudioInvoice } | { pending_confirmation: true }>(r));
    },
    listStudioDocuments(params?: StudioListQuery) {
      return transport.request(`/v1/studio/documents${qs(params)}`).then((r) => readJson<StudioListArtifactsResponse>(r));
    },
    createStudioDocument(body: StudioCreateDocumentRequest) {
      return transport
        .request("/v1/studio/documents", { method: "POST", body: JSON.stringify(body) })
        .then((r) => readJson<{ document: StudioDocument }>(r));
    },
    getStudioDocument(id: string) {
      return transport.request(`/v1/studio/documents/${encodeURIComponent(id)}`).then((r) => readJson<{ document: StudioDocument }>(r));
    },
    exportStudioDocument(id: string, body: StudioExportDocumentRequest) {
      return transport
        .request(`/v1/studio/documents/${encodeURIComponent(id)}/export`, { method: "POST", body: JSON.stringify(body) })
        .then((r) => readJson<StudioJobResponse>(r));
    },
    mergeStudioDocuments(body: StudioPdfOpRequest) {
      return transport.request("/v1/studio/documents/merge", { method: "POST", body: JSON.stringify(body) }).then((r) => readJson<StudioJobResponse>(r));
    },
    splitStudioDocument(body: StudioPdfOpRequest) {
      return transport.request("/v1/studio/documents/split", { method: "POST", body: JSON.stringify(body) }).then((r) => readJson<StudioJobResponse>(r));
    },
    extractStudioDocumentText(body: StudioPdfOpRequest) {
      return transport
        .request("/v1/studio/documents/extract-text", { method: "POST", body: JSON.stringify(body) })
        .then((r) => readJson<StudioJobResponse>(r));
    },
    extractStudioDocumentPages(body: StudioPdfOpRequest) {
      return transport
        .request("/v1/studio/documents/extract-pages", { method: "POST", body: JSON.stringify(body) })
        .then((r) => readJson<StudioJobResponse>(r));
    },
    thumbnailStudioDocument(body: StudioPdfOpRequest) {
      return transport
        .request("/v1/studio/documents/thumbnails", { method: "POST", body: JSON.stringify(body) })
        .then((r) => readJson<StudioJobResponse>(r));
    },
    ocrStudioDocument(body: StudioPdfOpRequest) {
      return transport.request("/v1/studio/documents/ocr", { method: "POST", body: JSON.stringify(body) }).then((r) => readJson<StudioJobResponse>(r));
    },
    listStudioDiagrams(params?: StudioListQuery) {
      return transport.request(`/v1/studio/diagrams${qs(params)}`).then((r) => readJson<StudioListArtifactsResponse>(r));
    },
    createStudioDiagram(body: StudioCreateDiagramRequest) {
      return transport
        .request("/v1/studio/diagrams", { method: "POST", body: JSON.stringify(body) })
        .then((r) => readJson<{ diagram: StudioDiagram }>(r));
    },
    getStudioDiagram(id: string) {
      return transport.request(`/v1/studio/diagrams/${encodeURIComponent(id)}`).then((r) => readJson<{ diagram: StudioDiagram }>(r));
    },
    validateStudioDiagram(body: { source: string; engine?: string }) {
      return transport.request("/v1/studio/diagrams/validate", { method: "POST", body: JSON.stringify(body) }).then((r) => readJson<{ ok: boolean; error?: string }>(r));
    },
    renderStudioDiagram(id: string, body: StudioRenderDiagramRequest) {
      return transport
        .request(`/v1/studio/diagrams/${encodeURIComponent(id)}/render`, { method: "POST", body: JSON.stringify(body) })
        .then((r) => readJson<StudioJobResponse>(r));
    },
    createStudioDiagramFromData(body: { title: string; kind: "brain" | "project"; project?: string }) {
      return transport
        .request("/v1/studio/diagrams/from-data", { method: "POST", body: JSON.stringify(body) })
        .then((r) => readJson<{ diagram: StudioDiagram }>(r));
    },
    inspectStudioData(body: StudioDataQueryRequest) {
      return transport.request("/v1/studio/data/inspect", { method: "POST", body: JSON.stringify(body) }).then((r) => readJson<StudioJobResponse>(r));
    },
    queryStudioData(body: StudioDataQueryRequest) {
      return transport.request("/v1/studio/data/query", { method: "POST", body: JSON.stringify(body) }).then((r) => readJson<StudioJobResponse>(r));
    },
    summariseStudioData(body: StudioDataQueryRequest) {
      return transport.request("/v1/studio/data/summarise", { method: "POST", body: JSON.stringify(body) }).then((r) => readJson<StudioJobResponse>(r));
    },
    chartStudioData(body: StudioDataQueryRequest) {
      return transport.request("/v1/studio/data/chart-spec", { method: "POST", body: JSON.stringify(body) }).then((r) => readJson<StudioJobResponse>(r));
    },
    exportStudioData(body: StudioDataQueryRequest) {
      return transport.request("/v1/studio/data/export", { method: "POST", body: JSON.stringify(body) }).then((r) => readJson<StudioJobResponse>(r));
    },
    getStudioImageInfo(pathName: string) {
      return transport.request(`/v1/studio/images/info?path=${encodeURIComponent(pathName)}`).then((r) => readJson<StudioImageInfo>(r));
    },
    transformStudioImage(body: StudioImageTransformRequest) {
      return transport.request("/v1/studio/images/transform", { method: "POST", body: JSON.stringify(body) }).then((r) => readJson<StudioJobResponse>(r));
    },
    stripStudioImageMeta(body: { path: string; idempotencyKey?: string }) {
      return transport.request("/v1/studio/images/strip-meta", { method: "POST", body: JSON.stringify(body) }).then((r) => readJson<StudioJobResponse>(r));
    },
    removeStudioImageBackground(body: { path: string; idempotencyKey?: string }) {
      return transport.request("/v1/studio/images/remove-bg", { method: "POST", body: JSON.stringify(body) }).then((r) => readJson<StudioJobResponse>(r));
    },
    probeStudioAudio(pathName: string) {
      return transport.request(`/v1/studio/audio/probe?path=${encodeURIComponent(pathName)}`).then((r) => readJson<{ probe: StudioProbe }>(r));
    },
    trimStudioAudio(body: StudioAudioProcessRequest) {
      return transport.request("/v1/studio/audio/trim", { method: "POST", body: JSON.stringify(body) }).then((r) => readJson<StudioJobResponse>(r));
    },
    concatStudioAudio(body: StudioAudioProcessRequest) {
      return transport.request("/v1/studio/audio/concat", { method: "POST", body: JSON.stringify(body) }).then((r) => readJson<StudioJobResponse>(r));
    },
    normaliseStudioAudio(body: StudioAudioProcessRequest) {
      return transport.request("/v1/studio/audio/normalise", { method: "POST", body: JSON.stringify(body) }).then((r) => readJson<StudioJobResponse>(r));
    },
    convertStudioAudio(body: StudioAudioProcessRequest) {
      return transport.request("/v1/studio/audio/convert", { method: "POST", body: JSON.stringify(body) }).then((r) => readJson<StudioJobResponse>(r));
    },
    waveformStudioAudio(body: StudioAudioProcessRequest) {
      return transport.request("/v1/studio/audio/waveform", { method: "POST", body: JSON.stringify(body) }).then((r) => readJson<StudioJobResponse>(r));
    },
    transcribeStudioAudio(body: StudioAudioProcessRequest) {
      return transport.request("/v1/studio/audio/transcribe", { method: "POST", body: JSON.stringify(body) }).then((r) => readJson<StudioJobResponse>(r));
    },
    captionsStudioAudio(body: StudioAudioProcessRequest) {
      return transport.request("/v1/studio/audio/captions", { method: "POST", body: JSON.stringify(body) }).then((r) => readJson<StudioJobResponse>(r));
    },
  };
}
