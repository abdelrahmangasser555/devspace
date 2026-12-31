import { promises as fs } from "node:fs";
import path from "node:path";
import { WorkspaceError } from "./host.js";
import { virtualToRelative } from "./virtual.js";

export function isInside(root: string, target: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

export async function resolveInside(
  root: string,
  virtual: string,
  options: { mustExist?: boolean } = {},
): Promise<string> {
  const relative = virtualToRelative(virtual);
  const resolvedRoot = path.resolve(root);
  const target = path.resolve(resolvedRoot, ...relative.split("/").filter(Boolean));
  if (!isInside(resolvedRoot, target)) {
    throw new WorkspaceError("path_escape", "Path escapes the workspace root.");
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
        if (options.mustExist) throw new WorkspaceError("not_found", "File not found.", 404);
        return target;
      }
      throw err;
    }
    if (stat.isSymbolicLink()) {
      let real: string;
      try {
        real = await fs.realpath(current);
      } catch {
        throw new WorkspaceError("path_escape", "Symlink could not be resolved.");
      }
      if (!isInside(resolvedRoot, real)) {
        throw new WorkspaceError("path_escape", "Symlink escapes the workspace root.");
      }
      current = real;
    } else if (stat.isFIFO() || stat.isSocket() || stat.isCharacterDevice() || stat.isBlockDevice()) {
      throw new WorkspaceError("path_escape", "Special files are not allowed.");
    }
  }
  return current;
}
