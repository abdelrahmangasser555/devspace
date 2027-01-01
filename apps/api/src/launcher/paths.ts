import path from "node:path";
import {
  LAYOUT,
  VIRTUAL_ROOT,
  layoutEnv,
  userWorkspaceRoot,
  virtualPath,
  virtualToRelative,
  WorkspaceError,
} from "@devspace/workspace";
import { LauncherError } from "./error.js";

export function workspaceRootFor(userId: string): string {
  try {
    return userWorkspaceRoot(userId);
  } catch (err) {
    if (err instanceof WorkspaceError) throw new LauncherError("invalid_path", err.message, err.status);
    throw err;
  }
}

export function assertWorkspaceVirtualPath(userId: string, virtual: string): { virtual: string; absolute: string } {
  try {
    const relative = virtualToRelative(virtual);
    const root = path.resolve(workspaceRootFor(userId));
    const absolute = path.resolve(root, ...relative.split("/").filter(Boolean));
    return { virtual: relative ? virtualPath(...relative.split("/")) : VIRTUAL_ROOT, absolute };
  } catch (err) {
    if (err instanceof WorkspaceError) throw new LauncherError("invalid_path", err.message, 400);
    throw err;
  }
}

export function skillsDirVirtual(): string {
  return virtualPath(LAYOUT.skills);
}

export function brainDirVirtual(): string {
  return virtualPath(LAYOUT.brain);
}

export function studioDirVirtual(): string {
  return virtualPath(LAYOUT.studio);
}

export function launcherDirVirtual(): string {
  return virtualPath(LAYOUT.launcher);
}

export function mcpGatewayUrl(): string {
  return layoutEnv().DEVSPACE_MCP_GATEWAY_URL;
}

export function aiProxyUrl(): string {
  return layoutEnv().DEVSPACE_AI_PROXY_URL;
}
