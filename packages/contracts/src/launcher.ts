/** Native G3 Code and Devsist launcher (phase 5). Dock/window UI uses these shapes. */

export const LAUNCHER_APP_IDS = ["g3-code", "openbot"] as const;
export type LauncherAppId = (typeof LAUNCHER_APP_IDS)[number];

export const LAUNCHER_STATES = [
  "stopped",
  "starting",
  "ready",
  "unhealthy",
  "stopping",
  "crashed",
] as const;
export type LauncherState = (typeof LAUNCHER_STATES)[number];
export type LauncherInstallMode = "binary" | "repo-built" | "repo-dev" | "fixture" | "missing";

export const LAUNCHER_OPEN_KINDS = ["folder", "file", "project", "chat"] as const;
export type LauncherOpenKind = (typeof LAUNCHER_OPEN_KINDS)[number];

export const LAUNCHER_ERROR_CODES = [
  "sign_in_required",
  "not_found",
  "rate_limited",
  "unready",
  "invalid_path",
  "handoff_expired",
  "handoff_consumed",
  "crashed",
  "not_installed",
] as const;
export type LauncherErrorCode = (typeof LAUNCHER_ERROR_CODES)[number];

export const LAUNCHER_LIMITS = {
  idleMs: 5 * 60 * 1000,
  // Cold starts may take longer than three seconds; the launch splash shows progress.
  readyMs: 15_000,
  backoffMs: 200,
  backoffCapMs: 5000,
  maxRestarts: 5,
  handoffTtlMs: 60_000,
  logLines: 200,
  stopWaitMs: 2000,
  startsPerMinute: 60,
  readsPerMinute: 600,
  globalInFlightStarts: 8,
  preferredPorts: { "g3-code": 3773, openbot: 3198 } as Record<LauncherAppId, number>,
} as const;

export type LauncherAppStatus = {
  id: LauncherAppId;
  name: string;
  state: LauncherState;
  sessionId: string | null;
  origin: string | null;
  embedUrl: string | null;
  port: number | null;
  pid: number | null;
  version: string | null;
  ready: boolean;
  lastError: string | null;
  restartCount: number;
  rssBytes: number | null;
  lastActivityAt: string | null;
  idleTimeoutMs: number;
  installed?: boolean;
  installMode?: LauncherInstallMode;
  resolvedPath?: string | null;
  installHint?: string | null;
  splashStage?: "starting" | "signing-in" | "loading" | "ready" | "error";
};

export type LauncherHandoff = {
  ticket: string;
  expiresAt: string;
  origin: string;
  embedUrl: string;
  frameAncestors: string[];
  header: { name: "Authorization"; value: string };
};

export type LauncherOpenPathRequest = {
  kind: "folder" | "file" | "project";
  path: string;
  chatId?: never;
};

export type LauncherOpenChatRequest = {
  kind: "chat";
  chatId: string;
  path?: never;
};

export type LauncherOpenRequest = LauncherOpenPathRequest | LauncherOpenChatRequest;

export type LauncherStartRequest = {
  open?: LauncherOpenRequest;
  retry?: boolean;
};

export type LauncherAppResponse = { app: LauncherAppStatus };
export type LauncherAppListResponse = { apps: LauncherAppStatus[] };
export type LauncherStartResponse = { app: LauncherAppStatus; handoff: LauncherHandoff };
export type LauncherHandoffResponse = { handoff: LauncherHandoff };
export type LauncherOpenResponse = { app: LauncherAppStatus; accepted: true };
export type LauncherHealthResponse = { ok: boolean; ready: boolean; origin: string | null };
export type LauncherLogsResponse = { lines: string[] };
export type LauncherMetricsResponse = { rssBytes: number | null; pid: number | null; idle: boolean };

export type LauncherHandoffConsumeRequest = { ticket?: string };

export type LauncherHandoffConsumeResponse = {
  userId: string;
  appId: LauncherAppId;
  sessionId: string;
  origin: string;
  env: Record<string, string>;
};

export function normalizeLauncherAppId(value: string): LauncherAppId | null {
  const raw = value.trim().toLowerCase();
  if (raw === "g3-code" || raw === "g3code" || raw === "t3code") return "g3-code";
  if (raw === "openbot" || raw === "devsist") return "openbot";
  return null;
}

export function launcherAppName(id: LauncherAppId): string {
  return id === "g3-code" ? "G3 Code" : "Devsist";
}
