import path from "node:path";
import { CANONICAL_BRAIN_DIR } from "./limits.js";
import { assertSlug, assertDay } from "./slug.js";
import { BrainError } from "./types.js";

export { CANONICAL_BRAIN_DIR };

export function brainDir(): string {
  return CANONICAL_BRAIN_DIR;
}

export function projectDir(slug: string): string {
  return path.posix.join(CANONICAL_BRAIN_DIR, assertSlug(slug));
}

export function projectFile(slug: string, file: string): string {
  return path.posix.join(projectDir(slug), file);
}

export function projectDailyFile(slug: string, day: string): string {
  return path.posix.join(projectDir(slug), "daily", `${assertDay(day)}.md`);
}

export function journalFile(day: string): string {
  return path.posix.join(CANONICAL_BRAIN_DIR, "journal", `${assertDay(day)}.md`);
}

export function digestFile(day: string): string {
  return path.posix.join(CANONICAL_BRAIN_DIR, "digests", `${assertDay(day)}.md`);
}

export function virtualBrainPath(relative = ""): string {
  const trimmed = relative.replace(/^\/+/, "");
  return trimmed ? `/workspaces/${CANONICAL_BRAIN_DIR}/${trimmed}` : `/workspaces/${CANONICAL_BRAIN_DIR}`;
}

export function absInside(root: string, relative: string): string {
  const target = path.resolve(root, ...relative.split("/"));
  const rel = path.relative(root, target);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new BrainError("path_escape", "Path escapes the workspace root.");
  }
  return target;
}
