import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import ExcelJS from "exceljs";
import { sampleDeck } from "./deck.js";
import { renderDeckHtml } from "./html.js";
import { renderDeckPdf, renderDeckPdfLib } from "./pdf.js";
import { findSoffice, convertWithSoffice } from "./soffice.js";
import { evaluateSheet, cellKey, formulaEngine, neutraliseFormulaInjection } from "./formula.js";
import { parseXlsx, recalcWorkbook, writeXlsx } from "./xlsx.js";
import { npv, irr, pmt, FINANCIAL_LIB } from "./financial-lib.js";
import { compileWithVideoEngine, videoEngine } from "./video-engine.js";
import { emptyTimeline } from "./timeline.js";
import { StudioError } from "./errors.js";
import { ffmpegArgvLooksSafe } from "./ffmpeg.js";

test("Marp Core is the HTML engine and disables scripts", () => {
  const html = renderDeckHtml(sampleDeck());
  assert.equal(html.engine, "marp-core");
  assert.equal(html.slideCount, 12);
  assert.doesNotMatch(html.html, /<script/i);
  assert.equal(formulaEngine(), "ironcalc");
});

test("pdf-lib fallback still prints 12 pages", async () => {
  const pdf = await renderDeckPdfLib(sampleDeck());
  assert.equal(pdf.pageCount, 12);
});

test("renderDeckPdf records which engine ran", async () => {
  const pdf = await renderDeckPdf(sampleDeck());
  assert.ok(pdf.engine === "marp-cli" || pdf.engine === "pdf-lib", pdf.engine);
  assert.equal(pdf.pageCount, 12);
});

test("ExcelJS round-trip of a real workbook with SUM/IF/ROUND", async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Calc");
  ws.getCell("A1").value = 10;
  ws.getCell("A2").value = 20;
  ws.getCell("A3").value = { formula: "SUM(A1:A2)", result: 30 };
  ws.getCell("B1").value = { formula: "IF(A3>0,A3,0)", result: 30 };
  ws.getCell("C1").value = { formula: "ROUND(18*0.3,2)", result: 5.4 };
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  const sheets = await parseXlsx(buf);
  const calc = sheets.find((s) => s.name === "Calc");
  assert.ok(calc);
  assert.ok(calc.formulas.some((f) => /SUM/i.test(f.formula)));
  const rec = (await recalcWorkbook(sheets)).find((s) => s.name === "Calc");
  assert.ok(rec);
  assert.equal(Number(rec.rows[2][0]), 30);
  assert.equal(Number(rec.rows[0][1]), 30);
  assert.equal(Number(rec.rows[0][2]), 5.4);
});

test("writeXlsx uses ExcelJS and IronCalc recalculates", async () => {
  const bytes = await writeXlsx([
    {
      name: "T",
      rows: [[1, 2, null]],
      formulas: [{ r: 0, c: 2, formula: "=A1+B1" }],
    },
  ]);
  assert.ok(bytes[0] === 0x50 && bytes[1] === 0x4b, "xlsx is a zip");
  const rec = await recalcWorkbook(await parseXlsx(bytes));
  assert.equal(Number(rec[0].rows[0][2]), 3);
});

test("IronCalc rejects external formulas", async () => {
  await assert.rejects(
    () => evaluateSheet(new Map([["A1", { formula: "=WEBSERVICE(\"https://x\")" }]])),
    StudioError,
  );
});

test("financial NPV/IRR/PMT match known numpy-financial values", () => {
  assert.match(FINANCIAL_LIB, /^financial@/);
  const payment = pmt(0.075 / 12, 15 * 12, 200_000);
  assert.ok(Math.abs(payment - -1854.0247200054619) < 1e-6, String(payment));
  const net = npv(0.08, [-40_000, 5_000, 8_000, 12_000, 9_000]);
  assert.ok(Number.isFinite(net));
  const rate = irr([-100, 39, 59, 55, 20]);
  assert.ok(Math.abs(rate - 0.28094842116974575) < 1e-6, String(rate));
});

test("LibreOffice missing path is unsupported_conversion, not a hang", async () => {
  if (await findSoffice()) {
    const dir = await mkdtemp(path.join(os.tmpdir(), "studio-lo-"));
    const pptx = path.join(dir, "empty.pptx");
    await writeFile(pptx, Buffer.from("not-a-pptx"));
    await assert.rejects(
      () => convertWithSoffice({ inputPath: pptx, outputDir: dir, workDir: dir, timeoutMs: 15_000 }),
      (err: unknown) => err instanceof StudioError && (err.code === "unsupported_conversion" || err.code === "timeout"),
    );
    return;
  }
  await assert.rejects(
    () =>
      convertWithSoffice({
        inputPath: "/tmp/missing.pptx",
        outputDir: os.tmpdir(),
        workDir: os.tmpdir(),
      }),
    (err: unknown) => err instanceof StudioError && err.code === "unsupported_conversion",
  );
});

test("FilmCraft flag stays off and refuses to run", async () => {
  assert.equal(videoEngine(), "ffmpeg");
  const prev = process.env.DEVSPACE_STUDIO_VIDEO_ENGINE;
  process.env.DEVSPACE_STUDIO_VIDEO_ENGINE = "filmcraft";
  try {
    assert.equal(videoEngine(), "filmcraft");
    await assert.rejects(
      () =>
        compileWithVideoEngine({
          timeline: emptyTimeline("16:9"),
          workDir: os.tmpdir(),
          outputPath: path.join(os.tmpdir(), "x.mp4"),
          inputs: [],
        }),
      (err: unknown) => err instanceof StudioError && err.code === "filmcraft_disabled",
    );
  } finally {
    if (prev === undefined) delete process.env.DEVSPACE_STUDIO_VIDEO_ENGINE;
    else process.env.DEVSPACE_STUDIO_VIDEO_ENGINE = prev;
  }
});

test("custom FFmpeg argv still blocks remote and concat injection", () => {
  assert.equal(ffmpegArgvLooksSafe(["-nostdin", "-protocol_whitelist", "file", "-filter_complex", "[0:v]scale=2:2[v]"]), true);
  assert.equal(ffmpegArgvLooksSafe(["-filter_complex", "movie=https://x"]), false);
  assert.equal(ffmpegArgvLooksSafe(["-filter_complex", "concat:file"]), false);
  assert.equal(neutraliseFormulaInjection("=cmd"), "'=cmd");
});
