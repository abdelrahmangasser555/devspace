import { VIRTUAL_ROOT } from "./layout.js";
import { WorkspaceError } from "./host.js";

const VIRTUAL_PREFIX = `${VIRTUAL_ROOT}/`;

export function virtualPath(...parts: string[]): string {
  const cleaned = parts
    .flatMap((part) => part.split("/"))
    .map((part) => part.trim())
    .filter((part) => part && part !== ".");
  if (cleaned.some((part) => part === ".." || part.includes("\0"))) {
    throw new WorkspaceError("path_escape", "Path escapes the workspace root.");
  }
  return cleaned.length ? `${VIRTUAL_ROOT}/${cleaned.join("/")}` : VIRTUAL_ROOT;
}

export function virtualToRelative(input: string): string {
  if (typeof input !== "string" || input.includes("\0")) {
    throw new WorkspaceError("path_escape", "Path is not allowed.");
  }
  let raw = input.trim().replace(/\\/g, "/");
  if (/^[a-zA-Z]:/.test(raw) || raw.startsWith("//")) {
    throw new WorkspaceError("path_escape", "Absolute host paths are not allowed.");
  }
  if (raw === VIRTUAL_ROOT || raw === `${VIRTUAL_ROOT}/`) return "";
  if (raw.startsWith(VIRTUAL_PREFIX)) raw = raw.slice(VIRTUAL_PREFIX.length);
  else if (raw.startsWith("/")) {
    throw new WorkspaceError("path_escape", "Paths must be under /workspaces.");
  }
  const parts = raw.split("/").filter((part) => part && part !== ".");
  if (parts.some((part) => part === ".." || part.includes("\0"))) {
    throw new WorkspaceError("path_escape", "Path escapes the workspace root.");
  }
  return parts.join("/");
}

export function isProjectRelative(relative: string): boolean {
  const first = relative.split("/").filter(Boolean)[0];
  return Boolean(first) && first !== ".devspace";
}
