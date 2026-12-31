/**
 * On-demand render worker CLI. Reads a job JSON file (argv[2]) and writes outputs.
 * No network, no DevSpace token. Invoked by the local executor and the Kata Job.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { parseDeck } from "./deck.js";
import { renderDeckHtml } from "./html.js";
import { renderDeckPdf } from "./pdf.js";
import { renderDeckPptx } from "./pptx.js";
import { compileWithVideoEngine } from "./video-engine.js";
import { generateSyntheticClip, runFfmpeg, runFfprobe, summariseProbe } from "./ffmpeg.js";
import { parseAssumptions, runProjection } from "./finance-model.js";
import { resultsToWorkbook, parseXlsx, parseCsv } from "./xlsx.js";
import { parseTimeline } from "./timeline.js";
import { writeAtomic } from "./paths.js";
import { StudioError } from "./errors.js";
import { convertWithSoffice } from "./soffice.js";
import { inspectOfficeZip } from "./zip-guard.js";
import { STUDIO_LIMITS } from "./limits.js";

export type WorkerJob = {
  kind: string;
  workDir: string;
  outputDir: string;
  payload: Record<string, unknown>;
};

export async function runWorkerJob(job: WorkerJob): Promise<{ outputPath: string; summary: Record<string, unknown> }> {
  await fs.mkdir(job.outputDir, { recursive: true });
  await fs.mkdir(job.workDir, { recursive: true });
  if (job.kind === "video_probe") {
    const file = String(job.payload.file);
    const probe = summariseProbe(await runFfprobe(file));
    const out = path.join(job.outputDir, "probe.json");
    await writeAtomic(out, JSON.stringify(probe, null, 2));
    return { outputPath: out, summary: probe };
  }
  if (job.kind === "video_render" || job.kind === "video_preview") {
    const timeline = parseTimeline(job.payload.timeline);
    const inputs = (job.payload.inputs as Array<{ id: string; absPath: string }>) ?? [];
    const format = (job.payload.format as "mp4" | "webm" | "gif") ?? "mp4";
    const outputPath = path.join(job.outputDir, `render.${format === "gif" ? "gif" : format}`);
    const plan = await compileWithVideoEngine({
      timeline,
      workDir: job.workDir,
      outputPath,
      inputs,
      preview: job.kind === "video_preview",
      format,
    });
    await runFfmpeg(plan.argv, job.kind === "video_preview" ? 120_000 : 600_000, job.workDir);
    const probe = summariseProbe(await runFfprobe(outputPath));
    return { outputPath, summary: { ...probe, durationMs: plan.durationMs } };
  }
  if (job.kind === "slides_export" || job.kind === "slides_preview") {
    const deck = parseDeck(job.payload.deck);
    const formats = (job.payload.formats as string[]) ?? ["html"];
    const summary: Record<string, unknown> = { slides: deck.slides.length };
    let last = job.outputDir;
    if (formats.includes("html") || job.kind === "slides_preview") {
      const html = renderDeckHtml(deck);
      last = path.join(job.outputDir, "deck.html");
      await writeAtomic(last, html.html);
      summary.htmlSlides = html.slideCount;
      summary.htmlEngine = html.engine;
    }
    if (formats.includes("pdf")) {
      const pdf = await renderDeckPdf(deck);
      last = path.join(job.outputDir, "deck.pdf");
      await writeAtomic(last, Buffer.from(pdf.bytes));
      summary.pdfPages = pdf.pageCount;
      summary.pdfEngine = pdf.engine;
    }
    if (formats.includes("pptx")) {
      const pptx = await renderDeckPptx(deck);
      last = path.join(job.outputDir, "deck.pptx");
      await writeAtomic(last, pptx.bytes);
      summary.pptxSlides = pptx.slideCount;
    }
    return { outputPath: last, summary };
  }
  if (job.kind === "finance_export") {
    const assumptions = parseAssumptions(job.payload.assumptions);
    const results = runProjection(assumptions);
    const formats = (job.payload.formats as string[]) ?? ["xlsx"];
    let last = job.outputDir;
    if (formats.includes("xlsx")) {
      last = path.join(job.outputDir, "report.xlsx");
      await writeAtomic(
        last,
        await resultsToWorkbook({ title: "Finance", assumptionsJson: JSON.stringify(assumptions), results }),
      );
    }
    if (formats.includes("md")) {
      last = path.join(job.outputDir, "report.md");
      await writeAtomic(last, financeMarkdown(results));
    }
    if (formats.includes("html")) {
      last = path.join(job.outputDir, "report.html");
      await writeAtomic(last, financeHtml(results));
    }
    if (formats.includes("csv")) {
      last = path.join(job.outputDir, "monthly.csv");
      await writeAtomic(last, financeCsv(results));
    }
    return { outputPath: last, summary: { months: results.months.length, warnings: results.warnings } };
  }
  if (job.kind === "finance_parse") {
    const file = String(job.payload.file);
    const buf = await fs.readFile(file);
    if (file.endsWith(".csv") || file.endsWith(".tsv")) {
      const parsed = parseCsv(buf.toString("utf8"));
      const out = path.join(job.outputDir, "parsed.json");
      await writeAtomic(out, JSON.stringify(parsed));
      return { outputPath: out, summary: { rows: parsed.rows.length } };
    }
    const sheets = await parseXlsx(buf);
    const out = path.join(job.outputDir, "parsed.json");
    await writeAtomic(out, JSON.stringify({ sheets: sheets.map((s) => ({ name: s.name, rows: s.rows.length })) }));
    return { outputPath: out, summary: { sheets: sheets.length } };
  }
  if (job.kind === "document_pdf" || job.kind === "slides_import_pptx") {
    const file = String(job.payload.file);
    const ext = path.extname(file).toLowerCase();
    const allowed = job.kind === "slides_import_pptx" ? [".pptx"] : [".pptx", ".docx", ".xlsx"];
    if (!allowed.includes(ext)) {
      throw new StudioError("unsupported_conversion", "This document type cannot be converted.", 400);
    }
    const info = await fs.stat(file);
    if (!info.isFile()) throw new StudioError("invalid_zip", "The document is not a file.");
    if (info.size > STUDIO_LIMITS.maxZipBytes) throw new StudioError("too_large", "The document is too large.", 413);
    const bytes = await fs.readFile(file);
    inspectOfficeZip(bytes, { kind: ext === ".xlsx" ? "xlsx" : "pptx" });
    const inputDir = await fs.mkdtemp(path.join(job.workDir, "office-input-"));
    const checkedInput = path.join(inputDir, "document" + ext);
    try {
      await fs.writeFile(checkedInput, bytes);
      const converted = await convertWithSoffice({
        inputPath: checkedInput,
        outputDir: job.outputDir,
        workDir: job.workDir,
        format: "pdf",
      });
      const outputPath = path.join(job.outputDir, path.basename(file, path.extname(file)) + ".pdf");
      if (converted.outputPath !== outputPath) await fs.rename(converted.outputPath, outputPath);
      return { outputPath, summary: { engine: "soffice", format: "pdf" } };
    } finally {
      await fs.rm(inputDir, { recursive: true, force: true });
    }
  }
  if (job.kind === "synthetic_clip") {
    const file = path.join(job.outputDir, String(job.payload.name ?? "clip.mp4"));
    await generateSyntheticClip(file, Number(job.payload.seconds ?? 2));
    return { outputPath: file, summary: { seconds: job.payload.seconds } };
  }
  if (
    job.kind.startsWith("docs_") ||
    job.kind.startsWith("diagrams_") ||
    job.kind.startsWith("data_") ||
    job.kind.startsWith("images_") ||
    job.kind.startsWith("audio_")
  ) {
    const { runExtraJob } = await import("./extra-worker.js");
    return runExtraJob(job);
  }
  throw new StudioError("unknown_job", `Unknown job kind ${job.kind}.`);
}

function financeMarkdown(results: ReturnType<typeof runProjection>): string {
  const lines = [
    `# Finance report (${results.currency}, cash-basis)`,
    "",
    "| Month | Paying | Revenue | Office cut | Net | Closing |",
    "|---|---:|---:|---:|---:|---:|",
    ...results.months.map(
      (m) =>
        `| ${m.month} | ${m.payingCustomers} | ${(m.revenueMinor / 100).toFixed(2)} | ${(m.officeCutMinor / 100).toFixed(2)} | ${(m.netMinor / 100).toFixed(2)} | ${m.closingCashMinor === null ? "—" : (m.closingCashMinor / 100).toFixed(2)} |`,
    ),
  ];
  if (results.warnings.length) lines.push("", "Warnings: " + results.warnings.join(", "));
  return `${lines.join("\n")}\n`;
}

function financeHtml(results: ReturnType<typeof runProjection>): string {
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"/><title>Finance report</title></head><body><pre>${escapeHtml(financeMarkdown(results))}</pre></body></html>`;
}

function financeCsv(results: ReturnType<typeof runProjection>): string {
  const header = "month,paying,revenue,office_cut,net,closing";
  const rows = results.months.map(
    (m) =>
      `${m.month},${m.payingCustomers},${m.revenueMinor / 100},${m.officeCutMinor / 100},${m.netMinor / 100},${m.closingCashMinor === null ? "" : m.closingCashMinor / 100}`,
  );
  return [header, ...rows].join("\n");
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const isMain = process.argv[1]?.includes("worker");
if (isMain && process.argv[2]) {
  const raw = await fs.readFile(process.argv[2], "utf8");
  const job = JSON.parse(raw) as WorkerJob;
  try {
    const result = await runWorkerJob(job);
    await fs.writeFile(path.join(job.outputDir, "result.json"), JSON.stringify({ ok: true, ...result }));
  } catch (err) {
    const message = err instanceof Error ? err.message : "worker failed";
    const code = err instanceof StudioError ? err.code : "worker_failed";
    await fs.writeFile(path.join(job.outputDir, "result.json"), JSON.stringify({ ok: false, code, error: message }));
    process.exitCode = 1;
  }
}
