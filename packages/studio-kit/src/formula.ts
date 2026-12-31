import { StudioError } from "./errors.js";
import { STUDIO_LIMITS } from "./limits.js";
import { roundHalfAway } from "./money.js";

export type CellValue = number | string | null;
export type Sheet = Map<string, { value?: CellValue; formula?: string }>;

const CELL = /^(\$?)([A-Z]+)(\$?)(\d+)$/i;

export function colName(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function cellKey(col: number, row: number): string {
  return `${colName(col)}${row + 1}`;
}

function parseRef(ref: string): { col: number; row: number } {
  const m = CELL.exec(ref.trim());
  if (!m) throw new StudioError("invalid_formula", `Bad cell reference ${ref}.`);
  const letters = m[2].toUpperCase();
  let col = 0;
  for (const ch of letters) col = col * 26 + (ch.charCodeAt(0) - 64);
  return { col: col - 1, row: Number(m[4]) - 1 };
}

export function evaluateSheet(sheet: Sheet): Map<string, CellValue> {
  const values = new Map<string, CellValue>();
  const visiting = new Set<string>();
  let cells = 0;

  function valueOf(key: string): CellValue {
    const norm = key.toUpperCase();
    if (values.has(norm)) return values.get(norm) ?? null;
    if (visiting.has(norm)) throw new StudioError("circular_formula", "Circular reference.");
    const cell = sheet.get(norm) ?? sheet.get(key);
    if (!cell) return null;
    cells += 1;
    if (cells > STUDIO_LIMITS.maxWorkbookCells) throw new StudioError("too_many_cells", "Workbook is too large.", 413);
    if (cell.formula) {
      visiting.add(norm);
      const result = evalFormula(cell.formula, valueOf);
      visiting.delete(norm);
      values.set(norm, result);
      return result;
    }
    values.set(norm, cell.value ?? null);
    return cell.value ?? null;
  }

  for (const key of sheet.keys()) valueOf(key);
  return values;
}

function evalFormula(formula: string, lookup: (key: string) => CellValue, depth = 0): number {
  if (depth > STUDIO_LIMITS.maxFormulaDepth) throw new StudioError("formula_depth", "Formula nested too deeply.");
  const src = formula.trim().replace(/^=/, "");
  if (src.length > STUDIO_LIMITS.maxFormulaLength) throw new StudioError("formula_too_long", "Formula is too long.");
  if (/https?:|file:|WEBSERVICE|IMPORTRANGE|HYPERLINK/i.test(src)) {
    throw new StudioError("external_formula", "External formulas are not allowed.");
  }
  return expr(src, 0, lookup, depth).value;
}

function expr(
  src: string,
  i: number,
  lookup: (key: string) => CellValue,
  depth: number,
): { value: number; i: number } {
  let { value, i: j } = term(src, i, lookup, depth);
  while (j < src.length) {
    const op = src[j];
    if (op !== "+" && op !== "-") break;
    const next = term(src, j + 1, lookup, depth);
    value = op === "+" ? value + next.value : value - next.value;
    j = next.i;
  }
  return { value, i: j };
}

function term(
  src: string,
  i: number,
  lookup: (key: string) => CellValue,
  depth: number,
): { value: number; i: number } {
  let { value, i: j } = factor(src, skip(src, i), lookup, depth);
  while (j < src.length) {
    const op = src[j];
    if (op !== "*" && op !== "/") break;
    const next = factor(src, skip(src, j + 1), lookup, depth);
    if (op === "/" && next.value === 0) throw new StudioError("div_zero", "Division by zero.");
    value = op === "*" ? value * next.value : value / next.value;
    j = next.i;
  }
  return { value, i: skip(src, j) };
}

function factor(
  src: string,
  i: number,
  lookup: (key: string) => CellValue,
  depth: number,
): { value: number; i: number } {
  i = skip(src, i);
  if (src[i] === "(") {
    const inner = expr(src, i + 1, lookup, depth);
    i = skip(src, inner.i);
    if (src[i] !== ")") throw new StudioError("invalid_formula", "Unbalanced parentheses.");
    return { value: inner.value, i: i + 1 };
  }
  if (src[i] === "-") {
    const inner = factor(src, i + 1, lookup, depth);
    return { value: -inner.value, i: inner.i };
  }
  const ident = /^([A-Z]+)(\d+)/i.exec(src.slice(i));
  const fn = /^([A-Z]+)\(/i.exec(src.slice(i));
  if (fn && (!ident || fn[0].length > ident[0].length)) {
    return callFn(src, i, lookup, depth);
  }
  if (ident && CELL.test(ident[0])) {
    const key = ident[0].toUpperCase();
    const raw = lookup(key);
    const num = typeof raw === "number" ? raw : Number(raw);
    if (!Number.isFinite(num)) throw new StudioError("invalid_formula", `Cell ${key} is not numeric.`);
    return { value: num, i: i + ident[0].length };
  }
  const num = /^(\d+(?:\.\d+)?)/.exec(src.slice(i));
  if (num) return { value: Number(num[1]), i: i + num[1].length };
  throw new StudioError("invalid_formula", `Unexpected token at ${src.slice(i, i + 12)}.`);
}

function callFn(
  src: string,
  i: number,
  lookup: (key: string) => CellValue,
  depth: number,
): { value: number; i: number } {
  const m = /^([A-Z]+)\(/i.exec(src.slice(i));
  if (!m) throw new StudioError("invalid_formula", "Bad function.");
  const name = m[1].toUpperCase();
  let j = i + m[0].length;
  const args: string[] = [];
  let depthParens = 1;
  let start = j;
  while (j < src.length && depthParens > 0) {
    if (src[j] === "(") depthParens += 1;
    else if (src[j] === ")") {
      depthParens -= 1;
      if (depthParens === 0) {
        args.push(src.slice(start, j));
        j += 1;
        break;
      }
    } else if (src[j] === "," && depthParens === 1) {
      args.push(src.slice(start, j));
      start = j + 1;
    }
    j += 1;
  }
  const nums = args.filter((a) => a.trim()).flatMap((a) => expandArg(a.trim(), lookup, depth));
  if (name === "SUM") return { value: nums.reduce((s, n) => s + n, 0), i: j };
  if (name === "MIN") return { value: nums.length ? Math.min(...nums) : 0, i: j };
  if (name === "MAX") return { value: nums.length ? Math.max(...nums) : 0, i: j };
  if (name === "AVERAGE") return { value: nums.length ? nums.reduce((s, n) => s + n, 0) / nums.length : 0, i: j };
  if (name === "ROUND") return { value: roundHalfAway(nums[0] * 10 ** (nums[1] ?? 0)) / 10 ** (nums[1] ?? 0), i: j };
  if (name === "IF") {
    const cond = expandArg(args[0] ?? "0", lookup, depth)[0] ?? 0;
    const pick = cond ? args[1] : args[2];
    return { value: expandArg(pick ?? "0", lookup, depth)[0] ?? 0, i: j };
  }
  throw new StudioError("unsupported_formula", `Function ${name} is not supported.`);
}

function expandArg(arg: string, lookup: (key: string) => CellValue, depth: number): number[] {
  const range = /^(\$?[A-Z]+\$?\d+):(\$?[A-Z]+\$?\d+)$/i.exec(arg.trim());
  if (range) {
    const a = parseRef(range[1]);
    const b = parseRef(range[2]);
    const out: number[] = [];
    for (let r = Math.min(a.row, b.row); r <= Math.max(a.row, b.row); r++) {
      for (let c = Math.min(a.col, b.col); c <= Math.max(a.col, b.col); c++) {
        const raw = lookup(cellKey(c, r));
        const num = typeof raw === "number" ? raw : Number(raw);
        if (Number.isFinite(num)) out.push(num);
      }
    }
    return out;
  }
  if (/[=<>]/.test(arg) && !CELL.test(arg)) {
    const cmp = /(.+?)(>=|<=|<>|=|>|<)(.+)/.exec(arg);
    if (cmp) {
      const left = expr(cmp[1], 0, lookup, depth + 1).value;
      const right = expr(cmp[3], 0, lookup, depth + 1).value;
      const op = cmp[2];
      const ok =
        op === "=" ? left === right
        : op === "<>" ? left !== right
        : op === ">" ? left > right
        : op === "<" ? left < right
        : op === ">=" ? left >= right
        : left <= right;
      return [ok ? 1 : 0];
    }
  }
  return [expr(arg, 0, lookup, depth + 1).value];
}

function skip(src: string, i: number): number {
  while (src[i] === " ") i += 1;
  return i;
}

export function neutraliseFormulaInjection(text: string): string {
  if (/^[=+\-@\t\r]/.test(text)) return `'${text}`;
  return text;
}
