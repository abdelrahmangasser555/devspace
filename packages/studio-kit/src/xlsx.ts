import { deflateRawSync } from "node:zlib";
import { inspectOfficeZip, zipEntry } from "./zip-guard.js";
import { cellKey, evaluateSheet, type CellValue, type Sheet, colName, neutraliseFormulaInjection } from "./formula.js";
import type { FinanceResults } from "./finance-model.js";
import { StudioError } from "./errors.js";

export type SheetGrid = {
  name: string;
  rows: CellValue[][];
  formulas: Array<{ r: number; c: number; formula: string }>;
};

export function parseXlsx(buffer: Buffer): SheetGrid[] {
  const zip = inspectOfficeZip(buffer, { kind: "xlsx" });
  const workbook = zipEntry(zip, "xl/workbook.xml")?.toString("utf8") ?? "";
  const names = [...workbook.matchAll(/<sheet[^>]*name="([^"]+)"/g)].map((m) => decodeXml(m[1]));
  const rels = zipEntry(zip, "xl/_rels/workbook.xml.rels")?.toString("utf8") ?? "";
  if (/TargetMode\s*=\s*"External"/i.test(rels) || /Target\s*=\s*"(https?|file|ftp):/i.test(rels)) {
    throw new StudioError("external_relationship", "External workbook links are not allowed.");
  }
  const shared = parseSharedStrings(zipEntry(zip, "xl/sharedStrings.xml")?.toString("utf8") ?? "");
  const sheets: SheetGrid[] = [];
  const sheetFiles = zip.names.filter((n) => /xl\/worksheets\/sheet\d+\.xml$/i.test(n)).sort();
  sheetFiles.forEach((file, index) => {
    const xml = zipEntry(zip, file)?.toString("utf8") ?? "";
    sheets.push(parseSheetXml(names[index] ?? `Sheet${index + 1}`, xml, shared));
  });
  return sheets;
}

function parseSharedStrings(xml: string): string[] {
  const out: string[] = [];
  const re = /<si>([\s\S]*?)<\/si>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const texts = [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => decodeXml(t[1]));
    out.push(texts.join(""));
  }
  return out;
}

function parseSheetXml(name: string, xml: string, shared: string[]): SheetGrid {
  const rows: CellValue[][] = [];
  const formulas: Array<{ r: number; c: number; formula: string }> = [];
  const re = /<c r="([A-Z]+)(\d+)"([^>]*)>([\s\S]*?)<\/c>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const col = colIndex(m[1]);
    const row = Number(m[2]) - 1;
    while (rows.length <= row) rows.push([]);
    while (rows[row].length <= col) rows[row].push(null);
    const attrs = m[3];
    const inner = m[4];
    const formula = /<f[^>]*>([\s\S]*?)<\/f>/.exec(inner);
    if (formula) {
      formulas.push({ r: row, c: col, formula: `=${decodeXml(formula[1])}` });
    }
    const v = /<v>([\s\S]*?)<\/v>/.exec(inner);
    if (/\bt="s"/.test(attrs) && v) rows[row][col] = shared[Number(v[1])] ?? "";
    else if (v) {
      const n = Number(v[1]);
      rows[row][col] = Number.isFinite(n) ? n : decodeXml(v[1]);
    }
  }
  return { name, rows, formulas };
}

function colIndex(letters: string): number {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function encodeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function resultsToWorkbook(results: { title: string; assumptionsJson: string; results: FinanceResults }): Buffer {
  const header = ["Month", "Paying", "Revenue", "Office cut", "Retained", "Salary", "Net", "Closing cash"];
  const rows: string[][] = [header];
  results.results.months.forEach((m, i) => {
    const r = i + 2;
    rows.push([
      String(m.month),
      String(m.payingCustomers),
      String(m.revenueMinor / 100),
      `=ROUND(C${r}*${results.results.months[0] ? results.results.months[0] && 0.3 : 0.3},2)`,
      `=C${r}-D${r}`,
      String(m.salaryMinor / 100),
      `=E${r}-F${r}`,
      m.closingCashMinor === null ? "" : String(m.closingCashMinor / 100),
    ]);
  });
  // Use exact office cut bps from last month ratio if possible
  const cut = results.results.months.find((m) => m.revenueMinor > 0);
  const bps = cut ? cut.officeCutMinor / cut.revenueMinor : 0.3;
  for (let i = 1; i < rows.length; i++) {
    const r = i + 1;
    rows[i][3] = `=ROUND(C${r}*${bps},2)`;
  }
  return writeXlsx([
    { name: "Monthly", rows: rows.map((row, ri) => row.map((cell, ci) => (ri === 0 ? cell : coerce(cell)))) as CellValue[][], formulas: extractFormulas(rows) },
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

export function writeXlsx(sheets: SheetGrid[]): Buffer {
  const files: Array<{ name: string; data: Buffer }> = [];
  files.push({
    name: "[Content_Types].xml",
    data: Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}
</Types>`,
    ),
  });
  files.push({
    name: "_rels/.rels",
    data: Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
    ),
  });
  files.push({
    name: "xl/_rels/workbook.xml.rels",
    data: Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}
<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId${sheets.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
</Relationships>`,
    ),
  });
  files.push({
    name: "xl/workbook.xml",
    data: Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets>${sheets.map((s, i) => `<sheet name="${encodeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets>
</workbook>`,
    ),
  });
  files.push({
    name: "xl/styles.xml",
    data: Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="1"><fill><patternFill patternType="none"/></fill></fills>
<borders count="1"><border/></borders>
<cellXfs count="1"><xf/></cellXfs>
</styleSheet>`,
    ),
  });

  const strings: string[] = [];
  const stringIndex = new Map<string, number>();
  function intern(text: string): number {
    const safe = neutraliseFormulaInjection(text);
    const existing = stringIndex.get(safe);
    if (existing !== undefined) return existing;
    const idx = strings.length;
    strings.push(safe);
    stringIndex.set(safe, idx);
    return idx;
  }

  sheets.forEach((sheet, index) => {
    const formulaAt = new Map(sheet.formulas.map((f) => [`${f.r}:${f.c}`, f.formula]));
    const cells: string[] = [];
    sheet.rows.forEach((row, r) => {
      row.forEach((value, c) => {
        const ref = `${colName(c)}${r + 1}`;
        const formula = formulaAt.get(`${r}:${c}`);
        if (formula) {
          const cached = typeof value === "number" ? value : "";
          cells.push(`<c r="${ref}"><f>${encodeXml(formula.replace(/^=/, ""))}</f><v>${cached}</v></c>`);
        } else if (typeof value === "number") {
          cells.push(`<c r="${ref}"><v>${value}</v></c>`);
        } else if (value !== null && value !== undefined && value !== "") {
          cells.push(`<c r="${ref}" t="s"><v>${intern(String(value))}</v></c>`);
        }
      });
    });
    const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheet.rows
      .map((_, r) => {
        const inRow = cells.filter((c) => new RegExp(`r="[A-Z]+${r + 1}"`).test(c));
        return inRow.length ? `<row r="${r + 1}">${inRow.join("")}</row>` : "";
      })
      .join("")}</sheetData></worksheet>`;
    files.push({ name: `xl/worksheets/sheet${index + 1}.xml`, data: Buffer.from(xml) });
  });

  files.push({
    name: "xl/sharedStrings.xml",
    data: Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">
${strings.map((s) => `<si><t>${encodeXml(s)}</t></si>`).join("")}
</sst>`,
    ),
  });

  return packZip(files);
}

function packZip(files: Array<{ name: string; data: Buffer }>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name);
    const compressed = deflateRawSync(file.data);
    const crc = crc32(file.data);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(file.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    name.copy(local, 30);
    locals.push(local, compressed);
    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(file.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centrals.push(central);
    offset += local.length + compressed.length;
  }
  const centralDir = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, centralDir, eocd]);
}

function crc32(buf: Buffer): number {
  let crc = ~0;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (~crc) >>> 0;
}

export function recalcWorkbook(sheets: SheetGrid[]): SheetGrid[] {
  return sheets.map((sheet) => {
    const map: Sheet = new Map();
    sheet.rows.forEach((row, r) => {
      row.forEach((value, c) => {
        map.set(cellKey(c, r), { value });
      });
    });
    for (const f of sheet.formulas) map.set(cellKey(f.c, f.r), { formula: f.formula, value: sheet.rows[f.r]?.[f.c] });
    const values = evaluateSheet(map);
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
    return { ...sheet, rows };
  });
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
