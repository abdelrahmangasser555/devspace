import { LAYOUT } from "@devspace/workspace";

export const STUDIO_LIMITS = {
  maxSlugLength: 63,
  maxTitleLength: 200,
  maxPageSize: 100,
  defaultPageSize: 50,
  maxClips: 100,
  maxAudioTracks: 8,
  maxOverlays: 100,
  maxOutputMs: 20 * 60 * 1000,
  maxVideoWidth: 1920,
  maxVideoHeight: 1920,
  maxFps: 60,
  maxSlides: 100,
  maxBlocksPerSlide: 30,
  maxDeckJsonBytes: 1024 * 1024,
  maxImageBytes: 20 * 1024 * 1024,
  maxMarkdownBytes: 512 * 1024,
  maxProjectionMonths: 120,
  maxTiers: 100,
  maxScenarios: 20,
  maxWorkbookCells: 100_000,
  maxSpreadsheetBytes: 20 * 1024 * 1024,
  maxCsvBytes: 10 * 1024 * 1024,
  maxFormulaLength: 2048,
  maxFormulaDepth: 32,
  maxZipEntries: 2000,
  maxZipUncompressedBytes: 100 * 1024 * 1024,
  maxZipRatio: 100,
  maxZipBytes: 50 * 1024 * 1024,
  maxVideoUploadBytes: 1024 * 1024 * 1024,
  maxDocumentBytes: 50 * 1024 * 1024,
  maxRevisions: 5,
  maxRenders: 3,
  maxQueuedPerUser: 3,
  maxQueuedCluster: 30,
  maxHeavyJobsPerUser: 1,
  maxReadsPerMinute: 60,
  maxEditsPerMinute: 30,
  maxHeavyJobsPerTenMinutes: 6,
  maxHeavyJobsPerDay: 40,
  streamTicketTtlMs: 10 * 60 * 1000,
  probeTimeoutMs: 15_000,
  financeTimeoutMs: 60_000,
  slidesTimeoutMs: 90_000,
  previewTimeoutMs: 120_000,
  videoTimeoutMs: 10 * 60 * 1000,
} as const;

export const VIDEO_ASPECTS = {
  "16:9": { width: 1920, height: 1080 },
  "9:16": { width: 1080, height: 1920 },
  "1:1": { width: 1080, height: 1080 },
} as const;

export const DECK_THEMES = ["gaming", "sketchbook", "studio", "export"] as const;
export const DECK_LAYOUTS = [
  "title",
  "section",
  "bullets",
  "two-column",
  "image",
  "code",
  "table",
  "chart",
  "quote",
  "closing",
] as const;

export const JOB_KINDS = [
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

export const JOB_STATES = ["queued", "running", "succeeded", "failed", "cancelled"] as const;

export const HIDDEN_STUDIO_ROOT = LAYOUT.studio;
export const CACHE_ROOT = `${LAYOUT.cache}/studio`;
