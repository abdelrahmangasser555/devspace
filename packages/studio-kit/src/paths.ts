import { promises as fs } from "node:fs";
import path from "node:path";
import { StudioError } from "./errors.js";
import { CACHE_ROOT, HIDDEN_STUDIO_ROOT } from "./limits.js";
import { assertSlug } from "./slug.js";

const VIRTUAL_PREFIX = "/workspaces/";

export type StudioKind = "video" | "presentations" | "finance" | "documents" | "diagrams" | "data" | "images" | "audio";

export function virtualStudioPath(kind: StudioKind, slug: string, project?: string | null, rest = ""): string {
  assertSlug(slug);
  const base = project
    ? `${project}/studio/${kind}/${slug}`
    : `${HIDDEN_STUDIO_ROOT}/${kind}/${slug}`;
  const trimmed = rest.replace(/^\/+/, "");
  return trimmed ? `/workspaces/${base}/${trimmed}` : `/workspaces/${base}`;
}

export function virtualCachePath(rest = ""): string {
  const trimmed = rest.replace(/^\/+/, "");
  return trimmed ? `/workspaces/${CACHE_ROOT}/${trimmed}` : `/workspaces/${CACHE_ROOT}`;
}

/** Strip the `/workspaces/` prefix. Rejects host paths, NUL, and `..`. */
export function virtualToRelative(virtualPath: string): string {
  if (typeof virtualPath !== "string" || virtualPath.includes("\0")) {
    throw new StudioError("path_escape", "Path is not allowed.");
  }
  let raw = virtualPath.trim().replace(/\\/g, "/");
  if (/^[a-zA-Z]:/.test(raw) || raw.startsWith("//") || raw.startsWith("\\\\")) {
    throw new StudioError("path_escape", "Absolute host paths are not allowed.");
  }
  if (raw.startsWith(VIRTUAL_PREFIX)) raw = raw.slice(VIRTUAL_PREFIX.length);
  else if (raw.startsWith("/")) {
    throw new StudioError("path_escape", "Paths must be under /workspaces.");
  }
  const parts = raw.split("/").filter((part) => part && part !== ".");
  if (parts.some((part) => part === ".." || part.includes("\0"))) {
    throw new StudioError("path_escape", "Path escapes the workspace root.");
  }
  return parts.join("/");
}

export function isInside(root: string, target: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * Resolve a virtual `/workspaces/...` path inside the user's workspace root.
 * Rejects traversal, NUL, absolute host paths, devices, FIFOs, and symlink escapes.
 * Missing files are allowed (for creates); existing symlinks are followed only if the
 * real path stays inside the root.
 */
export async function resolveInside(root: string, virtualPath: string, options: { mustExist?: boolean } = {}): Promise<string> {
  const relative = virtualToRelative(virtualPath);
  const resolvedRoot = path.resolve(root);
  const target = path.resolve(resolvedRoot, ...relative.split("/").filter(Boolean));
  if (!isInside(resolvedRoot, target)) {
    throw new StudioError("path_escape", "Path escapes the workspace root.");
  }

  let current = resolvedRoot;
  const parts = path.relative(resolvedRoot, target).split(path.sep).filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    current = path.join(current, parts[i]);
    let stat;
    try {
      stat = await fs.lstat(current);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "ENOENT") {
        if (options.mustExist) throw new StudioError("not_found", "File not found.", 404);
        return target;
      }
      throw err;
    }
    if (stat.isSymbolicLink()) {
      let real: string;
      try {
        real = await fs.realpath(current);
      } catch {
        throw new StudioError("path_escape", "Symlink could not be resolved.");
      }
      if (!isInside(resolvedRoot, real)) {
        throw new StudioError("path_escape", "Symlink escapes the workspace root.");
      }
      current = real;
    } else if (stat.isFIFO() || stat.isSocket() || stat.isCharacterDevice() || stat.isBlockDevice()) {
      throw new StudioError("path_escape", "Special files are not allowed.");
    }
  }
  return current;
}

export async function assertNotSymlinkEscape(root: string, absPath: string): Promise<void> {
  if (!isInside(root, absPath)) {
    throw new StudioError("path_escape", "Path escapes the workspace root.");
  }
  let stat;
  try {
    stat = await fs.lstat(absPath);
  } catch {
    return;
  }
  if (stat.isSymbolicLink()) {
    const real = await fs.realpath(absPath);
    if (!isInside(root, real)) {
      throw new StudioError("path_escape", "Symlink escapes the workspace root.");
    }
  }
}

export async function writeAtomic(filePath: string, data: string | Buffer): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(filePath)}.${process.pid}.tmp`);
  await fs.writeFile(tmp, data);
  await fs.rename(tmp, filePath);
}

export function pageSize(limit?: number): number {
  const n = limit ?? 50;
  if (!Number.isFinite(n) || n < 1) return 50;
  return Math.min(Math.floor(n), 100);
}
