import path from "node:path";
import { userWorkspaceRoot } from "../skills/workspace.js";
import { LauncherError } from "./error.js";

const WORKSPACES = "/workspaces";

export function workspaceRootFor(userId: string): string {
  return userWorkspaceRoot(userId);
}

export function assertWorkspaceVirtualPath(userId: string, virtual: string): { virtual: string; absolute: string } {
  if (typeof virtual !== "string" || !virtual.startsWith(WORKSPACES)) {
    throw new LauncherError("invalid_path", "Path must be under /workspaces.", 400);
  }
  if (virtual.includes("\0") || virtual.includes("\\")) {
    throw new LauncherError("invalid_path", "Path is not allowed.", 400);
  }
  const rel = virtual.slice(WORKSPACES.length).replace(/^\/+/, "");
  const parts = rel.split("/").filter(Boolean);
  if (parts.some((part) => part === ".." || part === ".")) {
    throw new LauncherError("invalid_path", "Path must stay inside /workspaces.", 400);
  }
  const root = path.resolve(workspaceRootFor(userId));
  const absolute = path.resolve(root, ...parts);
  const prefix = root.endsWith(path.sep) ? root : root + path.sep;
  if (absolute !== root && !absolute.startsWith(prefix)) {
    throw new LauncherError("invalid_path", "Path must stay inside /workspaces.", 400);
  }
  const safeVirtual = parts.length ? `${WORKSPACES}/${parts.join("/")}` : WORKSPACES;
  return { virtual: safeVirtual, absolute };
}

export function skillsDirVirtual(): string {
  return "/workspaces/.devspace/skills";
}

export function brainDirVirtual(): string {
  return "/workspaces/.devspace/brain";
}

export function mcpGatewayUrl(): string {
  return process.env.DEVSPACE_MCP_GATEWAY_URL ?? "http://127.0.0.1:3200/mcp";
}

export function aiProxyUrl(): string {
  return process.env.DEVSPACE_AI_PROXY_URL ?? process.env.AI_PROXY_URL ?? "http://127.0.0.1:8080";
}
