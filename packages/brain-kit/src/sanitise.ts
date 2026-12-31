import path from "node:path";
import { BrainError } from "./types.js";
import { BRAIN_LIMITS } from "./limits.js";

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

export function sanitiseText(value: string, maxBytes: number, label: string): string {
  const cleaned = value.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(CONTROL, "");
  const bytes = Buffer.byteLength(cleaned, "utf8");
  if (bytes > maxBytes) {
    throw new BrainError("too_large", `${label} is larger than ${maxBytes} bytes.`, 413);
  }
  return cleaned;
}

export function sanitiseName(value: string): string {
  const cleaned = sanitiseText(value, BRAIN_LIMITS.maxNameLength * 4, "name").trim();
  if (!cleaned) throw new BrainError("invalid_name", "A name is required.");
  if (cleaned.length > BRAIN_LIMITS.maxNameLength) {
    throw new BrainError("invalid_name", `Names must be at most ${BRAIN_LIMITS.maxNameLength} characters.`);
  }
  return cleaned;
}

export function sanitiseStatus(value: string): string {
  const cleaned = sanitiseText(value, BRAIN_LIMITS.maxStatusLength * 4, "status").trim();
  if (!cleaned) return "active";
  if (cleaned.length > BRAIN_LIMITS.maxStatusLength) {
    throw new BrainError("invalid_status", `Status must be at most ${BRAIN_LIMITS.maxStatusLength} characters.`);
  }
  return cleaned;
}

export function isSafeRelativePath(input: string): boolean {
  if (!input || input.includes("\0")) return false;
  const normalised = input.replace(/\\/g, "/");
  if (path.posix.isAbsolute(normalised) || normalised.startsWith("/") || /^[a-zA-Z]:/.test(normalised)) return false;
  const parts = normalised.split("/");
  if (parts.some((part) => part === ".." || part === "" || part === ".")) return false;
  return true;
}

export function assertBrainRelativePath(input: string): string {
  const normalised = input.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!isSafeRelativePath(normalised)) {
    throw new BrainError("path_escape", "That path is not allowed inside the brain.", 400);
  }
  if (!normalised.endsWith(".md") && !normalised.includes(".")) {
    // directories used for listing are allowed without an extension
    return normalised;
  }
  if (normalised.includes(".") && !normalised.toLowerCase().endsWith(".md")) {
    throw new BrainError("disallowed_file", "The brain only stores markdown files.", 400);
  }
  return normalised;
}

export function posixJoin(...parts: string[]): string {
  return path.posix.join(...parts);
}
