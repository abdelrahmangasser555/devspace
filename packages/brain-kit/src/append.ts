import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { BRAIN_LIMITS } from "./limits.js";
import { absInside, journalFile, projectDailyFile } from "./paths.js";
import { sanitiseText } from "./sanitise.js";
import { assertDay, utcWeekday } from "./slug.js";
import { emptyDaily } from "./templates.js";
import { BrainError, type BrainLogInput } from "./types.js";

const GENERATED_START = "<!-- generated:start -->";
const GENERATED_END = "<!-- generated:end -->";

export function dailyHeader(title: string, day: string): string {
  return emptyDaily(title, assertDay(day), utcWeekday(day));
}

export function formatLogLine(entry: BrainLogInput): string {
  const body = sanitiseText(entry.body, BRAIN_LIMITS.maxAppendBytes, "log body").trim();
  if (!body) throw new BrainError("invalid_body", "A log entry needs a body.");
  const meta = entry.metadata && Object.keys(entry.metadata).length ? ` ${JSON.stringify(entry.metadata)}` : "";
  return `- **${entry.kind}** (${entry.source}): ${body}${meta}\n`;
}

async function readOrCreate(abs: string, header: string): Promise<string> {
  try {
    return await readFile(abs, "utf8");
  } catch {
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, header, "utf8");
    return header;
  }
}

export function assertAppendOnly(existing: string, next: string): void {
  if (!next.startsWith(existing)) {
    throw new BrainError("append_only", "Daily logs are append-only; rewriting existing bytes is not allowed.", 409);
  }
}

export async function appendDailyLog(
  workspaceRoot: string,
  entry: BrainLogInput,
  projectName?: string,
): Promise<{ path: string; bytes: string }> {
  const day = assertDay(entry.day);
  const line = formatLogLine(entry);
  const relative = entry.projectSlug ? projectDailyFile(entry.projectSlug, day) : journalFile(day);
  const abs = absInside(workspaceRoot, relative);
  const title = entry.projectSlug ? `Daily notes — ${projectName ?? entry.projectSlug}` : "Journal";
  const existing = await readOrCreate(abs, dailyHeader(title, day));
  const bytes = Buffer.byteLength(existing, "utf8") + Buffer.byteLength(line, "utf8");
  if (bytes > BRAIN_LIMITS.maxDailyFileBytes) {
    throw new BrainError("too_large", `Daily log would exceed ${BRAIN_LIMITS.maxDailyFileBytes} bytes.`, 413);
  }
  const next = existing.endsWith("\n") ? existing + line : `${existing}\n${line}`;
  assertAppendOnly(existing, next);
  await writeFile(abs, next, "utf8");
  return { path: relative, bytes: next };
}

export function formatFinanceRow(input: {
  day: string;
  direction: "in" | "out";
  amountMinor: number;
  currency: string;
  category: string;
  note: string;
}): string {
  const major = (input.amountMinor / 100).toFixed(2);
  const label = input.direction === "in" ? "In" : "Out";
  return `| ${input.day} | ${label} | ${input.currency} ${major} | ${input.category} | ${input.note.replace(/\|/g, "/")} |\n`;
}

export async function appendTableRow(workspaceRoot: string, relative: string, row: string): Promise<void> {
  const abs = absInside(workspaceRoot, relative);
  let existing = "";
  try {
    existing = await readFile(abs, "utf8");
  } catch {
    existing = "";
  }
  const next = (existing.endsWith("\n") || existing === "" ? existing : `${existing}\n`) + row;
  const bytes = Buffer.byteLength(next, "utf8");
  if (bytes > BRAIN_LIMITS.maxDocumentBytes) {
    throw new BrainError("too_large", `File would exceed ${BRAIN_LIMITS.maxDocumentBytes} bytes.`, 413);
  }
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, next, "utf8");
}

export async function rewriteRejected(workspaceRoot: string, relative: string, contents: string): Promise<never> {
  const abs = absInside(workspaceRoot, relative);
  let existing = "";
  try {
    existing = await readFile(abs, "utf8");
  } catch {
    existing = "";
  }
  assertAppendOnly(existing, contents);
  throw new BrainError("append_only", "Daily logs are append-only.", 409);
}

export { GENERATED_START, GENERATED_END };
