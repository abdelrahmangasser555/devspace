import os from "node:os";
import path from "node:path";
import { WORKSPACE_LIMITS } from "./layout.js";

export class WorkspaceError extends Error {
  constructor(
    public code: "path_escape" | "invalid_user" | "not_found" | "quota",
    message: string,
    public status = 400,
  ) {
    super(message);
    this.name = "WorkspaceError";
  }
}

export function assertSafeUserId(userId: string): string {
  if (typeof userId !== "string" || !userId.trim()) {
    throw new WorkspaceError("invalid_user", "A user id is required.", 400);
  }
  if (userId.includes("\0") || userId.includes("/") || userId.includes("\\") || userId.includes("..")) {
    throw new WorkspaceError("invalid_user", "User id is not allowed.", 400);
  }
  if (userId.length > WORKSPACE_LIMITS.maxName) {
    throw new WorkspaceError("invalid_user", "User id is too long.", 400);
  }
  const safe = userId.replace(/[^a-zA-Z0-9_-]/g, "_");
  if (!safe || safe === "." || safe === "..") {
    throw new WorkspaceError("invalid_user", "User id is not allowed.", 400);
  }
  return safe;
}

export function workspaceBase(): string {
  return process.env.DEVSPACE_WORKSPACE_ROOT ?? path.join(os.tmpdir(), "devspace-workspaces");
}

/**
 * Host directory that is mounted at `/workspaces` inside a pod.
 * `$DEVSPACE_WORKSPACE_ROOT/<safeUserId>/workspaces`
 */
export function userWorkspaceRoot(userId: string): string {
  const safe = assertSafeUserId(userId);
  return path.join(workspaceBase(), safe, "workspaces");
}
