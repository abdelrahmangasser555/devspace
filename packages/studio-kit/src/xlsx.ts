import ExcelJS from "exceljs";
import { inspectOfficeZip } from "./zip-guard.js";
import { cellKey, evaluateSheet, type CellValue, type Sheet, neutraliseFormulaInjection } from "./formula.js";
import type { FinanceResults } from "./finance-model.js";
import { StudioError } from "./errors.js";

export type SheetGrid = {
  name: string;
  rows: CellValue[][];
  formulas: Array<{ r: number; c: number; formula: string }>;
};

function workbook(): ExcelJS.Workbook {
  return new ExcelJS.Workbook();
}

export async function parseXlsx(buffer: Buffer): Promise<SheetGrid[]> {
  inspectOfficeZip(buffer, { kind: "xlsx" });
  const wb = workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheets: SheetGrid[] = [];
  wb.eachSheet((ws) => {
    const rows: CellValue[][] = [];
    const formulas: Array<{ r: number; c: number; formula: string }> = [];
    ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
      const r = rowNumber - 1;
      while (rows.length <= r) rows.push([]);
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        const c = colNumber - 1;
        while (rows[r].length <= c) rows[r].push(null);
        const hyperlink = (cell.value as { hyperlink?: string } | null)?.hyperlink;
        if (typeof hyperlink === "string" && /^(https?|file|ftp):/i.test(hyperlink)) {
          throw new StudioError("external_relationship", "External workbook links are not allowed.");
        }
        const formulaText = typeof cell.formula === "string" ? cell.formula : undefined;
        if (formulaText) {
          formulas.push({ r, c, formula: formulaText.startsWith("=") ? formulaText : `=${formulaText}` });
        }
        rows[r][c] = cellToValue(cell);
      });
    });
    sheets.push({ name: ws.name, rows, formulas });
  });
  return sheets;
}

function cellToValue(cell: ExcelJS.Cell): CellValue {
  const value = cell.value;
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string") return value;
  if (typeof value === "object") {
    const formula = value as ExcelJS.CellFormulaValue;
    if ("formula" in formula || "sharedFormula" in (value as object)) {
      // ExcelJS omits zero and false results from cell.value; cell.result keeps them.
      const result = cell.result ?? formula.result;
      if (typeof result === "number") return result;
      if (typeof result === "string") return result;
      if (typeof result === "boolean") return result ? 1 : 0;
      return null;
    }
    const rich = value as ExcelJS.CellRichTextValue;
    if (Array.isArray(rich.richText)) return rich.richText.map((t) => t.text).join("");
    const link = value as ExcelJS.CellHyperlinkValue;
    if (typeof link.text === "string") return link.text;
  }
  return String(value);
}

export async function resultsToWorkbook(results: {
  title: string;
  assumptionsJson: string;
  results: FinanceResults;
}): Promise<Buffer> {
  const header = ["Month", "Paying", "Revenue", "Office cut", "Retained", "Salary", "Net", "Closing cash"];
  const rows: string[][] = [header];
  const cut = results.results.months.find((m) => m.revenueMinor > 0);
  const bps = cut ? cut.officeCutMinor / cut.revenueMinor : 0.3;
  results.results.months.forEach((m, i) => {
    const r = i + 2;
    rows.push([
      String(m.month),
      String(m.payingCustomers),
      String(m.revenueMinor / 100),
      `=ROUND(C${r}*${bps},2)`,
      `=C${r}-D${r}`,
      String(m.salaryMinor / 100),
      `=E${r}-F${r}`,
      m.closingCashMinor === null ? "" : String(m.closingCashMinor / 100),
    ]);
  });
  const formulas = extractFormulas(rows);
  const calculated = (await recalcWorkbook([{
    name: "Monthly",
    rows: rows.map((row, ri) => row.map((cell) => (ri === 0 ? cell : coerce(cell)))) as CellValue[][],
    formulas,
  }]))[0];
  return writeXlsx([
    calculated,
    { name: "Assumptions", rows: [["key", "value"], ["json", results.assumptionsJson]], formulas: [] },
  ]);
}

function coerce(cell: string): CellValue {
  if (cell.startsWith("=")) return null;
  const n = Number(cell);
  return cell !== "" && Number.isFinite(n) ? n : cell;
}

function extractFormulas(rows: string[][]): Array<{ r: number; c: number; formula: string }> {
  const out: Array<{ r: number; c: number; formula: string }> = [];
  rows.forEach((row, r) => {
    row.forEach((cell, c) => {
      if (typeof cell === "string" && cell.startsWith("=")) out.push({ r, c, formula: cell });
    });
  });
  return out;
}

export async function writeXlsx(sheets: SheetGrid[]): Promise<Buffer> {
  const wb = workbook();
  wb.creator = "DevSpace";
  for (const sheet of sheets) {
    const ws = wb.addWorksheet(sheet.name.slice(0, 31) || "Sheet");
    const formulaAt = new Map(sheet.formulas.map((f) => [`${f.r}:${f.c}`, f.formula]));
    sheet.rows.forEach((row, r) => {
      row.forEach((value, c) => {
        const cell = ws.getCell(r + 1, c + 1);
        const formula = formulaAt.get(`${r}:${c}`);
        if (formula) {
          const expr = formula.replace(/^=/, "");
          cell.value = {
            formula: expr,
            result: typeof value === "number" ? value : undefined,
          };
        } else if (typeof value === "number") {
          cell.value = value;
        } else if (value !== null && value !== undefined && value !== "") {
          cell.value = neutraliseFormulaInjection(String(value));
        }
      });
    });
  }
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

export async function recalcWorkbook(sheets: SheetGrid[]): Promise<SheetGrid[]> {
  const out: SheetGrid[] = [];
  for (const sheet of sheets) {
    const map: Sheet = new Map();
    sheet.rows.forEach((row, r) => {
      row.forEach((value, c) => {
        map.set(cellKey(c, r), { value });
      });
    });
    for (const f of sheet.formulas) map.set(cellKey(f.c, f.r), { formula: f.formula, value: sheet.rows[f.r]?.[f.c] });
    const values = await evaluateSheet(map);
    const rows = sheet.rows.map((row) => [...row]);
    for (const [key, value] of values) {
      const m = /^([A-Z]+)(\d+)$/.exec(key);
      if (!m) continue;
      const c = colIndex(m[1]);
      const r = Number(m[2]) - 1;
      while (rows.length <= r) rows.push([]);
      while (rows[r].length <= c) rows[r].push(null);
      rows[r][c] = value;
    }
    out.push({ ...sheet, rows });
  }
  return out;
}

function colIndex(letters: string): number {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function parseCsv(text: string, maxRows = 10_000): { headers: string[]; rows: string[][] } {
  if (Buffer.byteLength(text, "utf8") > 10 * 1024 * 1024) {
    throw new StudioError("too_large", "CSV is too large.", 413);
  }
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.length);
  if (lines.length === 0) return { headers: [], rows: [] };
  const headers = splitCsvLine(lines[0]);
  const rows = lines.slice(1, maxRows + 1).map(splitCsvLine);
  return { headers, rows };
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') inQuotes = false;
      else cur += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}
