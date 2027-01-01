export { StudioError } from "./errors.js";
export { STUDIO_LIMITS, VIDEO_ASPECTS, DECK_THEMES, DECK_LAYOUTS, JOB_KINDS, JOB_STATES, HIDDEN_STUDIO_ROOT, CACHE_ROOT } from "./limits.js";
export { slugify, assertSlug, sanitiseTitle } from "./slug.js";
export {
  virtualStudioPath,
  virtualCachePath,
  virtualToRelative,
  resolveInside,
  isInside,
  writeAtomic,
  pageSize,
  assertNotSymlinkEscape,
} from "./paths.js";
export { inspectOfficeZip, zipEntry } from "./zip-guard.js";
export {
  parseTimeline,
  emptyTimeline,
  applyVideoOps,
  timelineDurationMs,
  type VideoTimeline,
  type VideoEditOp,
  type TimelineClip,
} from "./timeline.js";
export {
  compileTimeline,
  runFfmpeg,
  runFfprobe,
  summariseProbe,
  generateSyntheticClip,
  ffmpegArgvLooksSafe,
  type FfprobeResult,
} from "./ffmpeg.js";
export { spawnArgv, killTree, commandAvailable } from "./spawn.js";
export {
  parseDeck,
  importMarkdown,
  deckToMarkdown,
  applySlideOps,
  sampleDeck,
  type Deck,
  type DeckSlide,
  type SlideOp,
} from "./deck.js";
export { renderDeckHtml } from "./html.js";
export { renderDeckPdf, renderDeckPdfLib, pdfPageCount } from "./pdf.js";
export { renderDeckPptx, countPptxSlides, pptxHasNotes } from "./pptx.js";
export { findChromium, pdfEnginePreference } from "./chrome.js";
export { findSoffice, convertWithSoffice } from "./soffice.js";
export { compileWithVideoEngine, videoEngine } from "./video-engine.js";
export { npv, irr, pmt, FINANCIAL_LIB } from "./financial-lib.js";
export {
  parseAssumptions,
  runProjection,
  roushdyAssumptions,
  compareScenarios,
  invoiceTotals,
  type FinanceAssumptions,
  type FinanceResults,
  type MonthlyRow,
} from "./finance-model.js";
export { evaluateSheet, cellKey, colName, formulaEngine, neutraliseFormulaInjection, type Sheet, type CellValue } from "./formula.js";
export { parseCsv } from "./csv.js";
export type { SheetGrid } from "./xlsx.js";

/** Load ExcelJS only when a workbook is parsed in-process (prefer the worker). */
export async function parseXlsx(buffer: Buffer) {
  const { parseXlsx: impl } = await import("./xlsx.js");
  return impl(buffer);
}
export { parseSrt, toWebVtt } from "./captions.js";
export type { WorkerJob } from "./worker.js";
export { withJobMetrics, flagEnabled } from "./metrics.js";
export { assertLocalFileSrc } from "./media-src.js";
export { assertSafeDuckSql, clampRowLimit } from "./sql-guard.js";
export {
  parseDocumentBody,
  markdownToDocument,
  documentToMarkdown,
  renderDocumentHtml,
  renderDocumentPdfLib,
  renderDocumentDocx,
  mergePdfs,
  splitPdf,
  extractPdfPages,
  extractPdfText,
  renderPdfThumbnails,
} from "./documents.js";
export { validateMermaid, renderMermaid, exampleMermaidFromData, assertDiagramSource } from "./diagrams.js";
export { inspectDataFile, queryDataFile, summariseDataFile, toVegaLite, exportQuery } from "./data.js";
export { inspectImage, transformImage, stripImageMeta } from "./images-engine.js";
export {
  generateSyntheticTone,
  trimAudio,
  concatAudio,
  normaliseAudio,
  convertAudio,
  waveformPeaks,
  captionsFromCues,
} from "./audio-engine.js";
export {
  renderStudioJobManifest,
  renderStudioNetworkPolicy,
  renderStudioReaperCronJob,
  renderStudioDispatchCronJob,
  type RenderJobSpec,
} from "./k8s.js";
export { applyBps, roundHalfAway, assertMinor } from "./money.js";
