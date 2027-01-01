import { promises as fs } from "node:fs";
import path from "node:path";
import { StudioError } from "./errors.js";
import { writeAtomic } from "./paths.js";
import { withJobMetrics, flagEnabled } from "./metrics.js";
import {
  markdownToDocument,
  parseDocumentBody,
  renderDocumentHtml,
  renderDocumentPdfLib,
  renderDocumentDocx,
  exportDocumentWithPandoc,
  mergePdfs,
  splitPdf,
  extractPdfPages,
  extractPdfText,
  renderPdfThumbnails,
  inspectDocxOrThrow,
  runTesseractOcr,
  documentToMarkdown,
} from "./documents.js";
import { assertDiagramSource, renderMermaid, renderD2, validateMermaid } from "./diagrams.js";
import { inspectDataFile, queryDataFile, summariseDataFile, toVegaLite, exportQuery } from "./data.js";
import { inspectImage, transformImage, stripImageMeta, removeImageBackground } from "./images-engine.js";
import {
  trimAudio,
  concatAudio,
  normaliseAudio,
  convertAudio,
  waveformPeaks,
  transcribeWhisper,
  writeCaptionsFile,
} from "./audio-engine.js";
import { parseSrt } from "./captions.js";

type ExtraJob = {
  kind: string;
  workDir: string;
  outputDir: string;
  payload: Record<string, unknown>;
};

export async function runExtraJob(job: ExtraJob): Promise<{ outputPath: string; summary: Record<string, unknown> }> {
  const { result, wallMs, peakRss } = await withJobMetrics(() => dispatch(job));
  return { outputPath: result.outputPath, summary: { ...result.summary, wallMs, peakRss } };
}

async function dispatch(job: ExtraJob): Promise<{ outputPath: string; summary: Record<string, unknown> }> {
  const p = job.payload;
  if (job.kind === "docs_export") return docsExport(job);
  if (job.kind === "docs_pdf") return docsPdf(job);
  if (job.kind === "docs_ocr") {
    if (!flagEnabled("DEVSPACE_STUDIO_OCR")) throw new StudioError("unsupported_conversion", "OCR is disabled.", 400);
    const text = await runTesseractOcr(String(p.file), job.workDir, typeof p.lang === "string" ? p.lang : "eng");
    const out = path.join(job.outputDir, "ocr.txt");
    await writeAtomic(out, text);
    return { outputPath: out, summary: { chars: text.length } };
  }
  if (job.kind === "diagrams_render") return diagramsRender(job);
  if (job.kind === "data_query") return dataQuery(job);
  if (job.kind === "data_export") return dataExport(job);
  if (job.kind === "images_transform") return imagesTransform(job);
  if (job.kind === "audio_process") return audioProcess(job);
  if (job.kind === "audio_transcribe") return audioTranscribe(job);
  throw new StudioError("unknown_job", `Unknown job kind ${job.kind}.`);
}

async function docsExport(job: ExtraJob) {
  const title = typeof job.payload.title === "string" ? job.payload.title : "Document";
  const markdown = typeof job.payload.markdown === "string" ? job.payload.markdown : "";
  const doc = job.payload.document
    ? parseDocumentBody(job.payload.document)
    : markdownToDocument(markdown, title);
  const formats = (job.payload.formats as string[]) ?? ["html"];
  const md = documentToMarkdown(doc);
  let last = job.outputDir;
  const summary: Record<string, unknown> = { title: doc.title };
  if (formats.includes("html")) {
    const html = renderDocumentHtml(doc);
    last = path.join(job.outputDir, "document.html");
    const viaPandoc = await exportDocumentWithPandoc({
      markdown: md,
      format: "html",
      workDir: job.workDir,
      outputPath: last,
    });
    if (!viaPandoc) await writeAtomic(last, html.html);
    summary.htmlEngine = viaPandoc ? "pandoc" : html.engine;
  }
  if (formats.includes("pdf")) {
    last = path.join(job.outputDir, "document.pdf");
    const viaPandoc = await exportDocumentWithPandoc({
      markdown: md,
      format: "pdf",
      workDir: job.workDir,
      outputPath: last,
    });
    if (!viaPandoc) {
      const pdf = await renderDocumentPdfLib(doc);
      await writeAtomic(last, Buffer.from(pdf.bytes));
      summary.pdfPages = pdf.pageCount;
      summary.pdfEngine = pdf.engine;
    } else {
      summary.pdfEngine = "pandoc";
    }
  }
  if (formats.includes("docx")) {
    last = path.join(job.outputDir, "document.docx");
    const viaPandoc = await exportDocumentWithPandoc({
      markdown: md,
      format: "docx",
      workDir: job.workDir,
      outputPath: last,
    });
    if (!viaPandoc) {
      const docx = await renderDocumentDocx(doc);
      await writeAtomic(last, docx.bytes);
      summary.docxEngine = docx.engine;
    } else {
      summary.docxEngine = "pandoc";
    }
  }
  await writeAtomic(path.join(job.outputDir, "source.md"), md);
  return { outputPath: last, summary };
}

async function docsPdf(job: ExtraJob) {
  const op = String(job.payload.op ?? "merge");
  if (op === "merge") {
    const files = (job.payload.files as string[]) ?? [];
    const buffers = await Promise.all(files.map((f) => fs.readFile(f)));
    const merged = await mergePdfs(buffers);
    const out = path.join(job.outputDir, "merged.pdf");
    await writeAtomic(out, Buffer.from(merged.bytes));
    return { outputPath: out, summary: { pageCount: merged.pageCount, op } };
  }
  const file = String(job.payload.file);
  const buf = await fs.readFile(file);
  if (op === "split") {
    const parts = await splitPdf(buf);
    for (const part of parts) {
      await writeAtomic(path.join(job.outputDir, `page-${part.page}.pdf`), Buffer.from(part.bytes));
    }
    return { outputPath: job.outputDir, summary: { pageCount: parts.length, op } };
  }
  if (op === "extract-pages") {
    const pages = (job.payload.pages as number[]) ?? [1];
    const extracted = await extractPdfPages(buf, pages);
    const out = path.join(job.outputDir, "pages.pdf");
    await writeAtomic(out, Buffer.from(extracted.bytes));
    return { outputPath: out, summary: { pageCount: extracted.pageCount, op } };
  }
  if (op === "extract-text") {
    const text = await extractPdfText(buf);
    const out = path.join(job.outputDir, "text.json");
    await writeAtomic(out, JSON.stringify(text, null, 2));
    return { outputPath: out, summary: { pages: text.pages.length, op } };
  }
  if (op === "thumbnails") {
    const thumbs = await renderPdfThumbnails(buf, { width: Number(job.payload.width ?? 256) });
    for (const thumb of thumbs) {
      await writeAtomic(path.join(job.outputDir, `page-${thumb.page}.png`), thumb.png);
    }
    return { outputPath: job.outputDir, summary: { pages: thumbs.length, op, width: thumbs[0] ? 256 : 0 } };
  }
  if (op === "inspect-docx") {
    await inspectDocxOrThrow(buf);
    return { outputPath: job.outputDir, summary: { op } };
  }
  throw new StudioError("unknown_job", `Unknown PDF op ${op}.`);
}

async function diagramsRender(job: ExtraJob) {
  const source = assertDiagramSource(job.payload.source);
  const engine = job.payload.engine === "d2" ? "d2" : "mermaid";
  const formats = (job.payload.formats as Array<"svg" | "png">) ?? ["svg", "png"];
  await writeAtomic(path.join(job.outputDir, engine === "d2" ? "source.d2" : "source.mmd"), source);
  if (engine === "d2") {
    const svgPath = path.join(job.outputDir, "diagram.svg");
    await renderD2({ source, workDir: job.workDir, outputSvg: svgPath });
    return { outputPath: svgPath, summary: { engine: "d2" } };
  }
  const parsed = await validateMermaid(source);
  if (!parsed.ok) throw new StudioError("invalid_diagram", parsed.error);
  const rendered = await renderMermaid({ source, workDir: job.workDir, formats });
  let last = job.outputDir;
  if (rendered.svg) {
    last = path.join(job.outputDir, "diagram.svg");
    await writeAtomic(last, rendered.svg);
  }
  if (rendered.png) {
    last = path.join(job.outputDir, "diagram.png");
    await writeAtomic(last, rendered.png);
  }
  return { outputPath: last, summary: { engine: rendered.engine, hasSvg: Boolean(rendered.svg), hasPng: Boolean(rendered.png) } };
}

async function dataQuery(job: ExtraJob) {
  const file = String(job.payload.file);
  const op = String(job.payload.op ?? "query");
  if (op === "inspect") {
    const inspected = await inspectDataFile(file, job.workDir);
    const out = path.join(job.outputDir, "schema.json");
    await writeAtomic(out, JSON.stringify(inspected, null, 2));
    return { outputPath: out, summary: { columns: inspected.columns.length } };
  }
  if (op === "summarise") {
    const stats = await summariseDataFile(file, job.workDir);
    const out = path.join(job.outputDir, "summary.json");
    await writeAtomic(out, JSON.stringify(stats, null, 2));
    return { outputPath: out, summary: { columns: stats.columns.length } };
  }
  const sql = String(job.payload.sql ?? "SELECT * FROM input");
  const result = await queryDataFile(file, job.workDir, sql, Number(job.payload.limit ?? 0) || undefined);
  if (job.payload.chart) {
    const spec = toVegaLite(result, {
      x: typeof job.payload.x === "string" ? job.payload.x : undefined,
      y: typeof job.payload.y === "string" ? job.payload.y : undefined,
      mark: typeof job.payload.mark === "string" ? job.payload.mark : undefined,
    });
    const out = path.join(job.outputDir, "chart.json");
    await writeAtomic(out, JSON.stringify(spec, null, 2));
    await writeAtomic(path.join(job.outputDir, "query-result.json"), JSON.stringify(result));
    return { outputPath: out, summary: { rows: result.rowCount, mark: spec.mark } };
  }
  const out = path.join(job.outputDir, "query-result.json");
  await writeAtomic(out, JSON.stringify(result));
  return { outputPath: out, summary: { rows: result.rowCount, truncated: result.truncated } };
}

async function dataExport(job: ExtraJob) {
  const file = String(job.payload.file);
  const sql = String(job.payload.sql ?? "SELECT * FROM input");
  const format = job.payload.format === "xlsx" ? "xlsx" : "csv";
  const out = path.join(job.outputDir, `result.${format}`);
  const exported = await exportQuery(file, job.workDir, sql, format, out);
  return { outputPath: out, summary: exported };
}

async function imagesTransform(job: ExtraJob) {
  const file = String(job.payload.file);
  const op = String(job.payload.op ?? "transform");
  if (op === "info") {
    const { stat } = await import("node:fs/promises");
    const info = await inspectImage(file, (await stat(file)).size);
    const out = path.join(job.outputDir, "info.json");
    await writeAtomic(out, JSON.stringify(info, null, 2));
    return { outputPath: out, summary: info };
  }
  if (op === "strip") {
    const out = path.join(job.outputDir, "stripped.png");
    const info = await stripImageMeta(file, out);
    return { outputPath: out, summary: info };
  }
  if (op === "remove-bg") {
    const out = path.join(job.outputDir, "cutout.png");
    await removeImageBackground(file, out, job.workDir);
    return { outputPath: out, summary: { op } };
  }
  const format = (job.payload.format as "jpeg" | "png" | "webp" | "avif") ?? "png";
  const out = path.join(job.outputDir, `out.${format === "jpeg" ? "jpg" : format}`);
  const info = await transformImage(file, out, {
    width: typeof job.payload.width === "number" ? job.payload.width : undefined,
    height: typeof job.payload.height === "number" ? job.payload.height : undefined,
    crop: job.payload.crop as { left: number; top: number; width: number; height: number } | undefined,
    format,
    quality: typeof job.payload.quality === "number" ? job.payload.quality : undefined,
    thumbnail: Boolean(job.payload.thumbnail),
    watermark: typeof job.payload.watermark === "string" ? job.payload.watermark : undefined,
    stripMeta: job.payload.stripMeta !== false,
  });
  return { outputPath: out, summary: info };
}

async function audioProcess(job: ExtraJob) {
  const op = String(job.payload.op ?? "trim");
  const file = typeof job.payload.file === "string" ? job.payload.file : "";
  if (op === "trim") {
    const out = path.join(job.outputDir, "trim.wav");
    await trimAudio(file, out, Number(job.payload.startMs ?? 0), Number(job.payload.endMs ?? 1000));
    return { outputPath: out, summary: { op } };
  }
  if (op === "concat") {
    const out = path.join(job.outputDir, "concat.wav");
    await concatAudio((job.payload.files as string[]) ?? [], out, job.workDir);
    return { outputPath: out, summary: { op } };
  }
  if (op === "normalise") {
    const out = path.join(job.outputDir, "loudnorm.wav");
    await normaliseAudio(file, out);
    return { outputPath: out, summary: { op } };
  }
  if (op === "convert") {
    const format = (job.payload.format as "wav" | "mp3" | "ogg" | "flac") ?? "wav";
    const out = path.join(job.outputDir, `out.${format}`);
    await convertAudio(file, out, format);
    return { outputPath: out, summary: { op, format } };
  }
  if (op === "waveform") {
    const peaks = await waveformPeaks(file, Number(job.payload.points ?? 128), job.workDir);
    const out = path.join(job.outputDir, "peaks.json");
    await writeAtomic(out, JSON.stringify(peaks));
    return { outputPath: out, summary: { points: peaks.peaks.length, durationSec: peaks.durationSec } };
  }
  if (op === "captions") {
    const format = job.payload.format === "vtt" ? "vtt" : "srt";
    const raw = typeof job.payload.srt === "string" ? job.payload.srt : "";
    const cues = parseSrt(raw);
    const out = path.join(job.outputDir, `captions.${format}`);
    await writeCaptionsFile(out, cues, format);
    return { outputPath: out, summary: { cues: cues.length, format } };
  }
  throw new StudioError("unknown_job", `Unknown audio op ${op}.`);
}

async function audioTranscribe(job: ExtraJob) {
  const file = String(job.payload.file);
  const result = await transcribeWhisper(file, job.workDir, typeof job.payload.lang === "string" ? job.payload.lang : "en");
  const out = path.join(job.outputDir, "transcript.txt");
  await writeAtomic(out, result.text);
  if (result.srtPath) {
    try {
      await fs.copyFile(result.srtPath, path.join(job.outputDir, "transcript.srt"));
    } catch {
      // optional
    }
  }
  return { outputPath: out, summary: { chars: result.text.length } };
}
