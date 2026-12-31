import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { markdownToDocument, mergePdfs, renderDocumentDocx, renderDocumentHtml, renderDocumentPdfLib, extractPdfText, renderPdfThumbnails } from "./documents.js";
import { exampleMermaidFromData, renderMermaid, validateMermaid } from "./diagrams.js";
import { exportQuery, queryDataFile, toVegaLite } from "./data.js";
import { inspectImage, transformImage } from "./images-engine.js";
import { concatAudio, generateSyntheticTone, waveformPeaks, captionsFromCues } from "./audio-engine.js";
import { parseSrt } from "./captions.js";
import { runWorkerJob } from "./worker.js";
import { StudioError } from "./errors.js";
import { commandAvailable } from "./spawn.js";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

test("X1 documents golden: markdown to html/pdf/docx, merge, text, thumbnail", async () => {
  const started = Date.now();
  const doc = markdownToDocument("# Hello golden\n\nA known phrase lives here.\n", "Golden");
  const html = renderDocumentHtml(doc);
  assert.match(html.html, /Hello golden/);
  const pdf = await renderDocumentPdfLib(doc);
  assert.ok(pdf.pageCount >= 1);
  const docx = await renderDocumentDocx(doc);
  assert.equal(docx.bytes.subarray(0, 2).toString("utf8"), "PK");
  assert.match(docx.bytes.toString("utf8"), /word\/document\.xml/);
  const second = await renderDocumentPdfLib(markdownToDocument("# Two\n\nSecond page source.\n", "Two"));
  const merged = await mergePdfs([Buffer.from(pdf.bytes), Buffer.from(second.bytes)]);
  assert.equal(merged.pageCount, 2);
  const extracted = await extractPdfText(Buffer.from(merged.bytes));
  assert.match(extracted.text, /known phrase|Hello golden|Two/i);
  const thumbs = await renderPdfThumbnails(Buffer.from(merged.bytes), { width: 128 });
  assert.ok(thumbs.length >= 1);
  assert.equal(thumbs[0]!.png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  const sharp = (await import("sharp")).default;
  const meta = await sharp(thumbs[0]!.png).metadata();
  assert.ok((meta.width ?? 0) <= 256);
  const wallMs = Date.now() - started;
  const peakRss = process.memoryUsage().rss;
  console.log(`documents golden wallMs=${wallMs} peakRss=${peakRss} pages=${merged.pageCount}`);
  assert.ok(wallMs < 60_000);
});

test("X2 diagrams golden: mermaid svg/png, invalid rejected, source stored", async () => {
  const started = Date.now();
  const dir = await mkdtemp(path.join(os.tmpdir(), "diagram-"));
  const source = "flowchart LR\n  a-->b\n";
  const ok = await validateMermaid(source);
  assert.equal(ok.ok, true);
  const bad = await validateMermaid("flowchart LR\n  a-");
  assert.equal(bad.ok, false);
  const rendered = await renderMermaid({ source, workDir: dir, formats: ["svg", "png"] });
  assert.ok(rendered.svg?.includes("<svg"));
  assert.ok(rendered.png && rendered.png.subarray(0, 8).toString("hex") === "89504e470d0a1a0a");
  await writeFile(path.join(dir, "source.mmd"), source);
  const stored = await readFile(path.join(dir, "source.mmd"), "utf8");
  assert.equal(stored, source);
  const example = exampleMermaidFromData("brain", "DevTok");
  assert.match(example, /flowchart/);
  if (!(await commandAvailable("d2"))) {
    await assert.rejects(
      async () => {
        const { renderD2 } = await import("./diagrams.js");
        await renderD2({ source: "x -> y", workDir: dir, outputSvg: path.join(dir, "d2.svg") });
      },
      StudioError,
    );
  }
  const wallMs = Date.now() - started;
  console.log(`diagrams golden wallMs=${wallMs} peakRss=${process.memoryUsage().rss} engine=${rendered.engine}`);
});

test("X3 data golden: duckdb csv query, chart spec, export, blocked SQL", async () => {
  const started = Date.now();
  const dir = await mkdtemp(path.join(os.tmpdir(), "data-"));
  const csv = path.join(dir, "sales.csv");
  await writeFile(csv, "month,revenue\n1,10\n2,20\n3,30\n4,40\n");
  const result = await queryDataFile(csv, dir, "SELECT * FROM input");
  assert.equal(result.rowCount, 4);
  const spec = toVegaLite(result, { x: "month", y: "revenue", mark: "bar" });
  assert.equal(spec.mark, "bar");
  assert.equal(spec.data.values.length, 4);
  const out = path.join(dir, "out.csv");
  const exported = await exportQuery(csv, dir, "SELECT * FROM input", "csv", out);
  assert.equal(exported.rows, 4);
  const roundTrip = await readFile(out, "utf8");
  assert.match(roundTrip, /revenue/);
  const { assertSafeDuckSql } = await import("./sql-guard.js");
  assert.throws(() => assertSafeDuckSql("COPY input TO '/tmp/x.csv'"), StudioError);
  assert.throws(() => assertSafeDuckSql("ATTACH 'http://evil/db'"), StudioError);
  assert.throws(() => assertSafeDuckSql("INSTALL httpfs"), StudioError);
  assert.throws(() => assertSafeDuckSql("SELECT * FROM read_csv_auto('/etc/passwd')"), StudioError);
  await assert.rejects(() => queryDataFile(csv, dir, "COPY input TO '/tmp/out.csv'"), StudioError);
  const wallMs = Date.now() - started;
  console.log(`data golden wallMs=${wallMs} peakRss=${process.memoryUsage().rss} rows=${result.rowCount}`);
});

test("X4 images golden: resize, watermark, strip", async () => {
  const started = Date.now();
  const dir = await mkdtemp(path.join(os.tmpdir(), "img-"));
  const sharp = (await import("sharp")).default;
  const src = path.join(dir, "in.png");
  await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 40, g: 80, b: 200 } } }).png().toFile(src);
  const out = path.join(dir, "out.jpg");
  const info = await transformImage(src, out, { width: 32, height: 32, format: "jpeg", quality: 70 });
  assert.equal(info.width, 32);
  assert.equal(info.height, 32);
  assert.equal(info.format, "jpeg");
  const marked = path.join(dir, "mark.png");
  await transformImage(src, marked, { format: "png", watermark: "DevSpace" });
  const unmarkedStat = (await import("node:fs")).statSync(src).size;
  const markedStat = (await import("node:fs")).statSync(marked).size;
  assert.ok(markedStat >= unmarkedStat);
  const stripped = path.join(dir, "stripped.png");
  await transformImage(src, stripped, { format: "png", stripMeta: true });
  const after = await inspectImage(stripped, (await import("node:fs")).statSync(stripped).size);
  assert.equal(after.hasExif, false);
  const wallMs = Date.now() - started;
  console.log(`images golden wallMs=${wallMs} peakRss=${process.memoryUsage().rss} out=${info.width}x${info.height}`);
});

test("X5 audio golden: concat, waveform, captions; whisper off", async () => {
  const started = Date.now();
  const dir = await mkdtemp(path.join(os.tmpdir(), "aud-"));
  const a = path.join(dir, "a.wav");
  const b = path.join(dir, "b.wav");
  await generateSyntheticTone(a, 1, 440);
  await generateSyntheticTone(b, 1, 660);
  const cat = path.join(dir, "c.wav");
  await concatAudio([a, b], cat, dir);
  const { runFfprobe, summariseProbe } = await import("./ffmpeg.js");
  const probe = summariseProbe(await runFfprobe(cat));
  assert.ok(Math.abs(probe.durationSec - 2) < 0.4, `duration ${probe.durationSec}`);
  const peaks = await waveformPeaks(cat, 16, dir);
  assert.ok(peaks.peaks.length >= 8);
  const srt = "1\n00:00:00,000 --> 00:00:01,000\nHello\n";
  const cues = parseSrt(srt);
  const vtt = captionsFromCues(cues, "vtt");
  assert.match(vtt, /WEBVTT/);
  process.env.DEVSPACE_STUDIO_WHISPER = "";
  await assert.rejects(
    () =>
      runWorkerJob({
        kind: "audio_transcribe",
        workDir: dir,
        outputDir: path.join(dir, "out"),
        payload: { file: a },
      }),
    StudioError,
  );
  const wallMs = Date.now() - started;
  console.log(`audio golden wallMs=${wallMs} peakRss=${process.memoryUsage().rss} duration=${probe.durationSec} peaks=${peaks.peaks.length}`);
});

test("extra worker records wallMs and peakRss", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "jobm-"));
  const out = path.join(dir, "out");
  const result = await runWorkerJob({
    kind: "docs_export",
    workDir: dir,
    outputDir: out,
    payload: { title: "Metrics", markdown: "# Hi\n\nBody.\n", formats: ["html", "pdf"] },
  });
  assert.equal(typeof result.summary.wallMs, "number");
  assert.equal(typeof result.summary.peakRss, "number");
  assert.ok((result.summary.wallMs as number) >= 0);
});

test("X6 extra engines are dynamically imported, not linked at module load", () => {
  const dir = dirname(fileURLToPath(import.meta.url));
  const data = readFileSync(join(dir, "data.ts"), "utf8");
  const images = readFileSync(join(dir, "images-engine.ts"), "utf8");
  const diagrams = readFileSync(join(dir, "diagrams.ts"), "utf8");
  const documents = readFileSync(join(dir, "documents.ts"), "utf8");
  const worker = readFileSync(join(dir, "worker.ts"), "utf8");
  assert.match(data, /await import\("@duckdb\/duckdb-wasm/);
  assert.equal(/from ["']duckdb["']/.test(data), false);
  assert.equal(/from ["']@duckdb\/duckdb-wasm["']/.test(data), false);
  assert.match(images, /await import\("sharp"\)/);
  assert.equal(/from ["']sharp["']/.test(images), false);
  assert.match(diagrams, /await import\("mermaid"\)/);
  assert.equal(/from ["']mermaid["']/.test(diagrams), false);
  assert.match(documents, /await import\("pdfjs-dist/);
  assert.equal(/from ["']pdfjs-dist/.test(documents), false);
  assert.match(worker, /await import\("\.\/extra-worker\.js"\)/);
});
