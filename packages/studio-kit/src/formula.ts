import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { StudioError } from "./errors.js";
import { STUDIO_LIMITS } from "./limits.js";

export type CellValue = number | string | null;
export type Sheet = Map<string, { value?: CellValue; formula?: string }>;

const CELL = /^(\$?)([A-Z]+)(\$?)(\d+)$/i;
const EXTERNAL = /https?:|file:|WEBSERVICE|IMPORTRANGE|HYPERLINK/i;

type IronModel = {
  getCellType(sheet: number, row: number, column: number): number;
  setUserInput(sheet: number, row: number, column: number, input: string): void;
  evaluate(): void;
  getFormattedCellValue(sheet: number, row: number, column: number): string;
  free(): void;
};

type IronMod = {
  default?: (input?: { module_or_path?: Buffer } | Buffer) => Promise<unknown>;
  Model: new (name: string, locale: string, timezone: string, language_id: string) => IronModel;
};

let ironReady: Promise<IronMod> | null = null;

async function loadIronCalc(): Promise<IronMod> {
  if (!ironReady) {
    ironReady = (async () => {
      const mod = (await import("@ironcalc/wasm")) as unknown as IronMod;
      const init = mod.default;
      if (typeof init === "function") {
        const require = createRequire(import.meta.url);
        const wasmPath = require.resolve("@ironcalc/wasm/wasm_bg.wasm");
        const bytes = await readFile(wasmPath);
        await init({ module_or_path: bytes });
      }
      return mod;
    })();
  }
  return ironReady;
}

export function colName(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rest = (n - 1) % 26;
    out = String.fromCharCode(65 + rest) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function cellKey(col: number, row: number): string {
  return `${colName(col)}${row + 1}`;
}

export function parseCellRef(ref: string): { col: number; row: number } {
  const m = CELL.exec(ref.trim());
  if (!m) throw new StudioError("invalid_formula", `Bad cell reference ${ref}.`);
  const letters = m[2].toUpperCase();
  let col = 0;
  for (const ch of letters) col = col * 26 + (ch.charCodeAt(0) - 64);
  return { col: col - 1, row: Number(m[4]) - 1 };
}

/** IronCalc (default). Loads WASM on first call so API idle stays thin. */
export async function evaluateSheet(sheet: Sheet): Promise<Map<string, CellValue>> {
  if (sheet.size > STUDIO_LIMITS.maxWorkbookCells) {
    throw new StudioError("too_many_cells", "Workbook is too large.", 413);
  }
  for (const cell of sheet.values()) {
    if (cell.formula) {
      if (cell.formula.length > STUDIO_LIMITS.maxFormulaLength) {
        throw new StudioError("formula_too_long", "Formula is too long.");
      }
      if (EXTERNAL.test(cell.formula)) {
        throw new StudioError("external_formula", "External formulas are not allowed.");
      }
    }
  }
  const { Model } = await loadIronCalc();
  const model = new Model("Workbook", "en", "UTC", "en");
  try {
    for (const [key, cell] of sheet) {
      const { col, row } = parseCellRef(key);
      const input = cell.formula
        ? cell.formula.startsWith("=")
          ? cell.formula
          : `=${cell.formula}`
        : cell.value === null || cell.value === undefined
          ? ""
          : typeof cell.value === "string"
            ? "'" + cell.value
            : String(cell.value);
      if (input) model.setUserInput(0, row + 1, col + 1, input);
    }
    model.evaluate();
    const values = new Map<string, CellValue>();
    for (const key of sheet.keys()) {
      const { col, row } = parseCellRef(key);
      const raw = model.getFormattedCellValue(0, row + 1, col + 1);
      // IronCalc cell type 2 is text; text such as "#1" is not a formula error.
      const isText = model.getCellType(0, row + 1, col + 1) === 2;
      values.set(
        key.toUpperCase(),
        isText ? (raw === "" ? null : raw) : interpretIronValue(raw),
      );
    }
    return values;
  } finally {
    model.free();
  }
}

function interpretIronValue(raw: string): CellValue {
  const text = raw.trim();
  if (!text) return null;
  if (text.startsWith("#")) {
    const code = text.replace(/[^A-Z]/g, "");
    if (code.includes("CIRC")) throw new StudioError("circular_formula", "Circular reference.");
    if (code.includes("DIV")) throw new StudioError("div_zero", "Division by zero.");
    if (code.includes("REF") || code.includes("NAME") || code.includes("ERROR") || code.includes("NIMPL")) {
      throw new StudioError("invalid_formula", `Formula error ${text}.`);
    }
    throw new StudioError("invalid_formula", `Formula error ${text}.`);
  }
  const num = Number(text.replace(/,/g, ""));
  if (text !== "" && Number.isFinite(num) && /^-?\d/.test(text)) return num;
  return text;
}

export function formulaEngine(): "ironcalc" {
  return "ironcalc";
}

export function neutraliseFormulaInjection(text: string): string {
  if (/^[=+\-@\t\r]/.test(text)) return `'${text}`;
  return text;
}
