import path from "node:path";
import { ALLOWED_HELPER_EXTENSIONS, BLOCKED_EXTENSIONS, BLOCKED_FILENAMES, SKILL_LIMITS } from "./limits.js";
import { SkillError } from "./types.js";

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

export function sanitiseText(value: string, maxBytes: number, label: string): string {
  const cleaned = value.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(CONTROL, "");
  const bytes = Buffer.byteLength(cleaned, "utf8");
  if (bytes > maxBytes) {
    throw new SkillError("too_large", `${label} is larger than ${maxBytes} bytes.`);
  }
  return cleaned;
}

export function sanitiseName(value: string): string {
  const cleaned = sanitiseText(value, SKILL_LIMITS.maxNameLength * 4, "name").trim();
  if (!cleaned) throw new SkillError("invalid_name", "A skill needs a name.");
  if (cleaned.length > SKILL_LIMITS.maxNameLength) {
    throw new SkillError("invalid_name", `Skill names must be at most ${SKILL_LIMITS.maxNameLength} characters.`);
  }
  return cleaned;
}

export function sanitiseDescription(value: string): string {
  const cleaned = sanitiseText(value, SKILL_LIMITS.maxDescriptionLength * 4, "description").trim();
  if (!cleaned) throw new SkillError("invalid_description", "A skill needs a description.");
  if (cleaned.length > SKILL_LIMITS.maxDescriptionLength) {
    throw new SkillError(
      "invalid_description",
      `Skill descriptions must be at most ${SKILL_LIMITS.maxDescriptionLength} characters.`,
    );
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

export function assertHelperPath(relativePath: string): string {
  const normalised = relativePath.replace(/\\/g, "/");
  if (!isSafeRelativePath(normalised)) {
    throw new SkillError("path_escape", "A helper file path is not allowed.");
  }
  const base = path.posix.basename(normalised).toLowerCase();
  if (BLOCKED_FILENAMES.has(base) || base.startsWith(".env")) {
    throw new SkillError("disallowed_file", `File ${normalised} is not allowed.`);
  }
  if (base === "skill.md") {
    throw new SkillError("disallowed_file", "Helper files must not be named SKILL.md.");
  }
  const ext = base.includes(".") ? base.slice(base.lastIndexOf(".") + 1) : "";
  if (BLOCKED_EXTENSIONS.has(ext) || (ext && !ALLOWED_HELPER_EXTENSIONS.has(ext))) {
    throw new SkillError("disallowed_file", `File type .${ext || "unknown"} is not allowed.`);
  }
  return normalised;
}

export function quoteYaml(value: string): string {
  if (value === "") return '""';
  if (/^[a-zA-Z0-9_./+-]+$/.test(value) && !["true", "false", "null", "yes", "no"].includes(value.toLowerCase())) {
    return value;
  }
  return JSON.stringify(value);
}
