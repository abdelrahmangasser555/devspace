import {
  LAUNCHER_LIMITS,
  launcherAppName,
  type LauncherAppId,
} from "@devspace/contracts";
import { env as apiEnv } from "../env.js";
import { layoutEnv } from "@devspace/workspace";
import { aiProxyUrl, brainDirVirtual, mcpGatewayUrl, skillsDirVirtual, workspaceRootFor } from "./paths.js";

export function preferredPort(appId: LauncherAppId): number {
  return LAUNCHER_LIMITS.preferredPorts[appId];
}

let testIdleMs: number | null = null;

export function setLauncherTestIdleMs(ms: number | null): void {
  testIdleMs = ms;
}

export function idleTimeoutMs(): number {
  if (testIdleMs != null && testIdleMs > 0) return testIdleMs;
  const raw = Number(process.env.LAUNCHER_IDLE_MS ?? LAUNCHER_LIMITS.idleMs);
  return Number.isFinite(raw) && raw > 0 ? raw : LAUNCHER_LIMITS.idleMs;
}

export function readyTimeoutMs(): number {
  const raw = Number(process.env.LAUNCHER_READY_MS ?? LAUNCHER_LIMITS.readyMs);
  return Number.isFinite(raw) && raw > 0 ? raw : LAUNCHER_LIMITS.readyMs;
}

export function backoffMs(): number {
  const raw = Number(process.env.LAUNCHER_BACKOFF_MS ?? LAUNCHER_LIMITS.backoffMs);
  return Number.isFinite(raw) && raw > 0 ? raw : LAUNCHER_LIMITS.backoffMs;
}

export function maxRestarts(): number {
  const raw = Number(process.env.LAUNCHER_MAX_RESTARTS ?? LAUNCHER_LIMITS.maxRestarts);
  return Number.isFinite(raw) && raw >= 0 ? raw : LAUNCHER_LIMITS.maxRestarts;
}

export function executorMode(): "local" | "k8s" | "inline" {
  const raw = (process.env.LAUNCHER_EXECUTOR ?? (process.env.NODE_ENV === "test" ? "local" : "local")).trim();
  if (raw === "k8s" || raw === "inline" || raw === "local") return raw;
  return "local";
}

export function frameAncestors(): string[] {
  return [
    ...new Set([
      "http://127.0.0.1:1421",
      "http://localhost:1421",
      "http://127.0.0.1:1420",
      "http://localhost:1420",
      apiEnv.adminOrigin,
      apiEnv.developerOrigin,
    ]),
  ];
}

export function binaryFor(appId: LauncherAppId): string | null {
  const envName = appId === "g3-code" ? "DEVSPACE_G3_CODE_BIN" : "DEVSPACE_DEVSIST_BIN";
  const value = process.env[envName]?.trim();
  return value || null;
}

export function versionFor(appId: LauncherAppId): string {
  const envName = appId === "g3-code" ? "DEVSPACE_G3_CODE_VERSION" : "DEVSPACE_DEVSIST_VERSION";
  return process.env[envName]?.trim() || "dev";
}

export function spawnEnv(input: {
  userId: string;
  appId: LauncherAppId;
  origin: string;
  port: number;
  tokenFile: string;
  token?: string;
}): NodeJS.ProcessEnv {
  const workspace = workspaceRootFor(input.userId);
  const layout = layoutEnv({ mcpGatewayUrl: mcpGatewayUrl(), aiProxyUrl: aiProxyUrl() });
  return {
    ...process.env,
    PORT: String(input.port),
    HOST: "127.0.0.1",
    DEVSPACE_APP_ID: input.appId,
    DEVSPACE_APP_NAME: launcherAppName(input.appId),
    DEVSPACE_USER_ID: input.userId,
    ...layout,
    DEVSPACE_WORKSPACES_DIR: workspace,
    DEVSPACE_SKILLS_DIR: skillsDirVirtual(),
    DEVSPACE_BRAIN_DIR: brainDirVirtual(),
    DEVSPACE_LAUNCHER_ORIGIN: input.origin,
    DEVSPACE_TOKEN_FILE: input.tokenFile,
    ...(input.token ? { DEVSPACE_TOKEN: input.token } : {}),
    DEVSPACE_CODE_APP_NAME: "G3 Code",
    T3CODE_DEVSPACE: input.appId === "g3-code" ? "1" : (process.env.T3CODE_DEVSPACE ?? ""),
    OPENBOT_DEVSPACE: input.appId === "openbot" ? "1" : (process.env.OPENBOT_DEVSPACE ?? ""),
  };
}
