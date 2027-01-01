import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  LAUNCHER_LIMITS,
  launcherAppName,
  type LauncherAppId,
  type LauncherInstallMode,
} from "@devspace/contracts";
import { env as apiEnv } from "../env.js";
import { layoutEnv } from "@devspace/workspace";
import { aiProxyUrl, brainDirVirtual, mcpGatewayUrl, skillsDirVirtual, workspaceRootFor } from "./paths.js";

const REPO_ROOT = path.resolve(fileURLToPath(new URL("../../../../", import.meta.url)));
export const FIXTURE_APP_PATH = fileURLToPath(new URL("./fixture-app.mjs", import.meta.url));

export type ResolvedLauncherApp = {
  installed: boolean;
  mode: LauncherInstallMode;
  command: string | null;
  args: string[];
  cwd: string | null;
  resolvedPath: string | null;
  hint: string | null;
};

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
  const raw = (process.env.LAUNCHER_EXECUTOR ?? "local").trim();
  if (raw === "k8s" || raw === "inline" || raw === "local") return raw;
  return "local";
}

export function launcherPublicOrigin(appId: LauncherAppId): string {
  const explicit =
    appId === "g3-code"
      ? process.env.LAUNCHER_PUBLIC_ORIGIN_G3?.trim()
      : process.env.LAUNCHER_PUBLIC_ORIGIN_OPENBOT?.trim();
  if (explicit) return explicit.replace(/\/$/, "");
  const vhost = process.env.LAUNCHER_APP_VHOST?.trim();
  if (vhost === "1" || vhost === "true") {
    const auth = (process.env.BETTER_AUTH_URL?.trim() || `http://127.0.0.1:${apiEnv.port}`).replace(/\/$/, "");
    let domain = process.env.DEVSPACE_DOMAIN?.trim() || "";
    let proto = "http";
    try {
      const parsed = new URL(auth);
      proto = parsed.protocol.replace(":", "") || "http";
      if (!domain) domain = parsed.hostname.replace(/^api\./, "");
    } catch {
      domain = domain || "devspace.lan";
    }
    const host = appId === "g3-code" ? `g3-code.${domain}` : `openbot.${domain}`;
    const port = process.env.LAUNCHER_PUBLIC_PORT?.trim();
    const portPart = port && port !== "80" && port !== "443" ? `:${port}` : "";
    return `${proto}://${host}${portPart}`;
  }
  const base = (process.env.BETTER_AUTH_URL?.trim() || `http://127.0.0.1:${apiEnv.port}`).replace(/\/$/, "");
  return `${base}/v1/launcher/apps/${appId}/proxy`;
}

export function launcherAppIdFromHost(hostHeader: string | string[] | undefined): LauncherAppId | null {
  const host = (Array.isArray(hostHeader) ? hostHeader[0] : hostHeader)?.split(":")[0]?.toLowerCase() ?? "";
  if (!host) return null;
  if (host === "g3-code" || host.startsWith("g3-code.") || host.startsWith("g3.")) return "g3-code";
  if (host === "openbot" || host.startsWith("openbot.") || host.startsWith("devsist.")) return "openbot";
  return null;
}

export function rewriteLauncherVhostUrl(hostHeader: string | string[] | undefined, url: string | undefined): string {
  const appId = launcherAppIdFromHost(hostHeader);
  const raw = url && url.length > 0 ? url : "/";
  if (!appId) return raw;
  if (raw.startsWith("/v1/launcher/apps/")) return raw;
  const prefix = `/v1/launcher/apps/${appId}/proxy`;
  return raw.startsWith("/") ? `${prefix}${raw}` : `${prefix}/${raw}`;
}

export function isFixtureEnabled(): boolean {
  const flag = process.env.DEVSPACE_LAUNCHER_FIXTURE?.trim();
  if (flag === "1" || flag === "true") return true;
  if (flag === "0" || flag === "false") return false;
  return process.env.NODE_ENV === "test";
}

export function frameAncestors(): string[] {
  const devboxPort = process.env.DEVBOX_PORT?.trim();
  const extra = [
    process.env.DEVBOX_ORIGIN,
    process.env.DEVSPACE_DEVBOX_ORIGIN,
    process.env.LAUNCHER_PUBLIC_ORIGIN_G3,
    process.env.LAUNCHER_PUBLIC_ORIGIN_OPENBOT,
    ...(devboxPort ? [`http://127.0.0.1:${devboxPort}`, `http://localhost:${devboxPort}`] : []),
  ].filter((v): v is string => Boolean(v && v.trim()));
  return [
    ...new Set([
      "http://127.0.0.1:1421",
      "http://localhost:1421",
      "http://127.0.0.1:1420",
      "http://localhost:1420",
      "http://127.0.0.1:1451",
      "http://localhost:1451",
      apiEnv.adminOrigin,
      apiEnv.developerOrigin,
      ...extra,
    ]),
  ];
}

export function binaryFor(appId: LauncherAppId): string | null {
  const envName = appId === "g3-code" ? "DEVSPACE_G3_CODE_BIN" : "DEVSPACE_DEVSIST_BIN";
  const value = process.env[envName]?.trim();
  return value || null;
}

export function repoDirFor(appId: LauncherAppId): string {
  const envName = appId === "g3-code" ? "DEVSPACE_G3_CODE_DIR" : "DEVSPACE_DEVSIST_DIR";
  const explicit = process.env[envName]?.trim();
  if (explicit) return path.resolve(explicit);
  const sibling = appId === "g3-code" ? "t3code" : "openbot";
  return path.resolve(REPO_ROOT, "..", sibling);
}

function commandOnPath(name: string): boolean {
  const dirs = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    if (existsSync(path.join(dir, name))) return true;
    if (process.platform === "win32" && existsSync(path.join(dir, `${name}.exe`))) return true;
  }
  return false;
}

export function resolveLauncherApp(appId: LauncherAppId): ResolvedLauncherApp {
  const name = launcherAppName(appId);
  const binEnv = appId === "g3-code" ? "DEVSPACE_G3_CODE_BIN" : "DEVSPACE_DEVSIST_BIN";
  const dirEnv = appId === "g3-code" ? "DEVSPACE_G3_CODE_DIR" : "DEVSPACE_DEVSIST_DIR";
  const sibling = appId === "g3-code" ? "../t3code" : "../openbot";

  // 1. Explicit binary override
  const bin = binaryFor(appId);
  if (bin) {
    if (existsSync(bin)) {
      return { installed: true, mode: "binary", command: bin, args: [], cwd: null, resolvedPath: bin, hint: null };
    }
    return {
      installed: false,
      mode: "missing",
      command: null,
      args: [],
      cwd: null,
      resolvedPath: null,
      hint: `${name} isn't installed — ${binEnv} points to a missing file (${bin})`,
    };
  }

  // 2. Fixture mode (only when DEVSPACE_LAUNCHER_FIXTURE=1 or NODE_ENV=test without explicit =0)
  if (isFixtureEnabled()) {
    return {
      installed: true,
      mode: "fixture",
      command: process.execPath,
      args: [FIXTURE_APP_PATH],
      cwd: null,
      resolvedPath: FIXTURE_APP_PATH,
      hint: null,
    };
  }

  // 3. Real sibling/configured repository directory
  const dir = repoDirFor(appId);
  if (existsSync(dir)) {
    if (appId === "g3-code") {
      const cliEntry = path.join(dir, "apps/server/dist/bin.mjs");
      if (existsSync(cliEntry)) {
        return {
          installed: true,
          mode: "repo-built",
          command: process.execPath,
          args: ["--max-old-space-size=384", "--max-semi-space-size=8", cliEntry, "devspace", "start"],
          cwd: dir,
          resolvedPath: cliEntry,
          hint: null,
        };
      }
      for (const rel of ["apps/server/dist/index.mjs", "apps/server/dist/index.js", "dist/index.mjs", "dist/index.js"]) {
        const entry = path.join(dir, rel);
        if (existsSync(entry)) {
          return {
            installed: true,
            mode: "repo-built",
            command: process.execPath,
            args: ["--max-old-space-size=384", "--max-semi-space-size=8", entry],
            cwd: dir,
            resolvedPath: entry,
            hint: null,
          };
        }
      }
      const pkgPath = path.join(dir, "package.json");
      if (existsSync(pkgPath)) {
        try {
          const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { scripts?: Record<string, string> };
          const script = pkg.scripts?.["dev:server"] ? "dev:server" : pkg.scripts?.dev ? "dev" : null;
          if (script) {
            return {
              installed: true,
              mode: "repo-dev",
              command: "pnpm",
              args: ["--dir", dir, script],
              cwd: dir,
              resolvedPath: dir,
              hint: null,
            };
          }
        } catch {
          // fall through to missing
        }
      }
    } else {
      for (const rel of ["dist/devspace/serve.js", "out/main/devspace-serve.js"]) {
        const entry = path.join(dir, rel);
        if (existsSync(entry)) {
          return {
            installed: true,
            mode: "repo-built",
            command: process.execPath,
            args: [entry],
            cwd: dir,
            resolvedPath: entry,
            hint: null,
          };
        }
      }
      const devEntry = path.join(dir, "scripts/devspace/serve.ts");
      if (existsSync(devEntry)) {
        if (commandOnPath("bun")) {
          return {
            installed: true,
            mode: "repo-dev",
            command: "bun",
            args: ["run", devEntry],
            cwd: dir,
            resolvedPath: devEntry,
            hint: null,
          };
        }
        return {
          installed: true,
          mode: "repo-dev",
          command: "pnpm",
          args: ["--dir", dir, "exec", "tsx", "scripts/devspace/serve.ts"],
          cwd: dir,
          resolvedPath: devEntry,
          hint: null,
        };
      }
    }
  }

  return {
    installed: false,
    mode: "missing",
    command: null,
    args: [],
    cwd: null,
    resolvedPath: null,
    hint: `${name} isn't installed — set ${dirEnv} (default ${sibling}) or ${binEnv}`,
  };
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
  userName?: string | null;
  userEmail?: string | null;
  g3McpPort?: number | null;
  g3McpToken?: string | null;
  bindHost?: string;
  providerEnv?: Record<string, string>;
}): NodeJS.ProcessEnv {
  const workspace = workspaceRootFor(input.userId);
  const apiUrl = process.env.DEVSPACE_API_URL?.trim() || (isFixtureEnabled() ? "" : `http://127.0.0.1:${apiEnv.port}`);
  const layout = layoutEnv({ mcpGatewayUrl: mcpGatewayUrl(), aiProxyUrl: aiProxyUrl() });
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PORT: String(input.port),
    HOST: input.bindHost?.trim() || "127.0.0.1",
    DEVSPACE_APP_ID: input.appId,
    DEVSPACE_APP_NAME: launcherAppName(input.appId),
    DEVSPACE_USER_ID: input.userId,
    // Display name for the launched app's sidebar; fall back to email, never show the raw id when we know better.
    ...(input.userName?.trim() || input.userEmail?.trim()
      ? { DEVSPACE_USER_NAME: input.userName?.trim() || input.userEmail!.trim() }
      : {}),
    ...(input.userEmail?.trim() ? { DEVSPACE_USER_EMAIL: input.userEmail.trim() } : {}),
    ...layout,
    DEVSPACE_WORKSPACES_DIR: workspace,
    DEVSPACE_SKILLS_DIR: skillsDirVirtual(),
    DEVSPACE_BRAIN_DIR: brainDirVirtual(),
    DEVSPACE_MCP_GATEWAY_URL: mcpGatewayUrl(),
    DEVSPACE_AI_PROXY_URL: aiProxyUrl(),
    DEVSPACE_API_URL: apiUrl,
    DEVSPACE_LAUNCHER_ORIGIN: input.origin,
    DEVSPACE_FRAME_ANCESTORS: frameAncestors().join(" "),
    DEVSPACE_TOKEN_FILE: input.tokenFile,
    DEVSPACE_CODE_APP_NAME: "G3 Code",
    T3CODE_DEVSPACE: input.appId === "g3-code" ? "1" : (process.env.T3CODE_DEVSPACE ?? ""),
    OPENBOT_DEVSPACE: input.appId === "openbot" ? "1" : (process.env.OPENBOT_DEVSPACE ?? ""),
    DEVSPACE_LAUNCHER: "1",
    ...(input.appId === "g3-code" && input.g3McpPort ? { DEVSPACE_MCP_PORT: String(input.g3McpPort) } : {}),
    ...(input.appId === "g3-code" && input.g3McpToken ? { DEVSPACE_MCP_TOKEN: input.g3McpToken } : {}),
    ...(input.appId === "openbot" && input.g3McpToken && apiUrl
      ? {
          DEVSPACE_G3CODE_MCP_URL: `${apiUrl}/v1/devbox/apps/g3-code/mcp`,
          DEVSPACE_G3CODE_WAKE_URL: `${apiUrl}/v1/devbox/apps/g3-code/wake`,
          DEVSPACE_G3CODE_MCP_TOKEN: input.g3McpToken,
        }
      : {}),
    ...(input.providerEnv ?? {}),
  };
  if (input.appId === "g3-code") {
    // Only the G3 Code server runs here; its web client runs on the user's device.
    env.DEVSPACE_LAUNCH_WINDOW = "none";
    env.T3CODE_NO_BROWSER = "1";
    // G3 Code later writes its MCP token into DEVSPACE_TOKEN. If DEVSPACE_TOKEN_FILE
    // is still set, the next config read fails with "Set only one of DEVSPACE_TOKEN
    // and DEVSPACE_TOKEN_FILE", and POST /open returns 500. Hand G3 Code the ticket
    // in the environment and do not leave the file variable set.
    if (input.token?.trim()) {
      env.DEVSPACE_TOKEN = input.token.trim();
      delete env.DEVSPACE_TOKEN_FILE;
    }
  } else {
    delete env.DEVSPACE_TOKEN;
  }
  // The sandbox/CI may disable Node's module compile cache; launched apps start faster with it on.
  delete env.NODE_DISABLE_COMPILE_CACHE;
  return env;
}

const POD_ENV_PREFIXES = ["DEVSPACE_", "T3CODE_", "OPENBOT_"];
const POD_ENV_KEYS = new Set(["PORT", "HOST", "NODE_ENV"]);

/** Isolated env for a user pod. Never copies API secrets such as DATABASE_URL. */
export function launcherPodEnv(input: Parameters<typeof spawnEnv>[0]): Record<string, string> {
  const full = spawnEnv(input);
  const providerKeys = new Set(Object.keys(input.providerEnv ?? {}));
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(full)) {
    if (value == null || value === "") continue;
    const allow =
      POD_ENV_KEYS.has(key) ||
      POD_ENV_PREFIXES.some((prefix) => key.startsWith(prefix)) ||
      providerKeys.has(key);
    if (!allow) continue;
    out[key] = String(value);
  }
  return out;
}
