/** Studio: video, presentations, finance artefacts, jobs, and streaming. */

export const STUDIO_KINDS = ["video", "presentations", "finance"] as const;
export type StudioKind = (typeof STUDIO_KINDS)[number];

export const STUDIO_JOB_STATES = ["queued", "running", "succeeded", "failed", "cancelled"] as const;
export type StudioJobState = (typeof STUDIO_JOB_STATES)[number];

export const STUDIO_JOB_KINDS = [
  "video_probe",
  "video_preview",
  "video_render",
  "slides_preview",
  "slides_export",
  "slides_import_pptx",
  "finance_export",
  "finance_parse",
  "document_pdf",
] as const;
export type StudioJobKind = (typeof STUDIO_JOB_KINDS)[number];

export type StudioJob = {
  id: string;
  kind: StudioJobKind;
  state: StudioJobState;
  progress: number;
  artifactId: string | null;
  outputPath: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
};

export type StudioJobResponse = { job: StudioJob };
export type StudioJobListResponse = { jobs: StudioJob[]; nextCursor: string | null; total: number };

export type StudioArtifact = {
  id: string;
  kind: StudioKind;
  slug: string;
  title: string;
  project: string | null;
  revision: number;
  path: string;
  updatedAt: string;
};

export type StudioVideoProject = StudioArtifact & { timeline: unknown };
export type StudioDeck = StudioArtifact & { deck: unknown; slides?: unknown[] };
export type StudioFinanceModel = StudioArtifact & { model: unknown; results: unknown };

export type StudioListQuery = {
  cursor?: string;
  limit?: number;
  kind?: StudioKind;
  state?: StudioJobState;
  q?: string;
  project?: string;
  from?: string;
  to?: string;
};

export type StudioCreateVideoRequest = {
  title: string;
  project?: string;
  aspect?: "16:9" | "9:16" | "1:1";
  clips?: unknown[];
  idempotencyKey?: string;
};

export type StudioPatchVideoRequest = {
  expectedRevision: number;
  operations: unknown[];
};

export type StudioRenderRequest = {
  format?: "mp4" | "webm" | "gif";
  idempotencyKey?: string;
};

export type StudioCreateDeckRequest = {
  title: string;
  project?: string;
  theme?: string;
  aspect?: "16:9" | "4:3";
  language?: string;
  slides?: unknown[];
  markdown?: string;
  template?: string;
  idempotencyKey?: string;
};

export type StudioPatchDeckRequest = {
  expectedRevision: number;
  operations: unknown[];
};

export type StudioExportDeckRequest = {
  formats: Array<"html" | "pdf" | "pptx">;
  idempotencyKey?: string;
};

export type StudioCreateModelRequest = {
  title: string;
  project?: string;
  assumptions: unknown;
  seedActuals?: boolean;
  idempotencyKey?: string;
};

export type StudioPatchModelRequest = {
  expectedRevision: number;
  assumptions: unknown;
};

export type StudioExportFinanceRequest = {
  formats: Array<"xlsx" | "md" | "html" | "csv" | "pdf">;
  idempotencyKey?: string;
};

export type StudioStreamTicketRequest = { path: string };
export type StudioStreamTicket = {
  ticket: string;
  url: string;
  expiresAt: string;
  mime: string;
  size: number;
};

export type StudioFileMeta = {
  path: string;
  mime: string;
  size: number;
  kind: "video" | "audio" | "pdf" | "pptx" | "xlsx" | "csv" | "html" | "image" | "other";
};

export type StudioProbe = {
  durationSec: number;
  format: string;
  width: number;
  height: number;
  videoCodec: string | null;
  audioCodec: string | null;
  hasAudio: boolean;
  hasVideo: boolean;
  captionStreams: number;
};

export type StudioActualsResponse = {
  months: Array<{
    month: string;
    project: string | null;
    currency: string;
    category: string;
    direction: "in" | "out";
    totalMinor: number;
  }>;
  totals: Array<{ currency: string; inMinor: number; outMinor: number }>;
  warnings: string[];
  sources: Array<{ path: string }>;
};

export type StudioInvoice = {
  id: string;
  number: string | null;
  state: "draft" | "issued" | "paid" | "void";
  customer: string;
  currency: string;
  totalMinor: number;
};

export type StudioSpreadsheetPage = {
  sheets: string[];
  sheet: string;
  columns: string[];
  rows: unknown[][];
  nextCursor: string | null;
  totalCells: number;
};

export type StudioListArtifactsResponse = {
  items: StudioArtifact[];
  nextCursor: string | null;
  total: number;
};
