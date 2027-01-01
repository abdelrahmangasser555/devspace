import { randomBytes, timingSafeEqual } from "node:crypto";
import { resolveUserProviderEnv } from "../routes/user-subscriptions.js";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Pool } from "pg";
import { newId } from "@devspace/db";
import {
  LAUNCHER_APP_IDS,
  LAUNCHER_LIMITS,
  launcherAppName,
  type LauncherAppId,
  type LauncherAppStatus,
  type LauncherHandoff,
  type LauncherOpenRequest,
  type LauncherState,
  type SplashStage,
} from "@devspace/contracts";
import { utcDay } from "@devspace/brain-kit";
import { appendBrainLog } from "../brain/workspace.js";
import {
  backoffMs,
  resolveLauncherApp,
  executorMode,
  frameAncestors,
  idleTimeoutMs,
  maxRestarts,
  preferredPort,
  readyTimeoutMs,
  spawnEnv,
  versionFor,
  launcherPublicOrigin,
} from "./apps.js";
import { emitLauncherEvent } from "./events.js";
import { installLaunchSplash } from "./splash.js";
import { LauncherError } from "./error.js";
import { issueHandoff, mintHandoffTicket } from "./handoff.js";
import { allocatePort } from "./ports.js";
import { processAlive, rssBytesForPid } from "./ram.js";
import { redactLauncherSecrets } from "./redact.js";
import { insertAudit, insertHandoff, insertSession, latestLiveSession, writeSession } from "./store.js";
import { aiProxyUrl, workspaceRootFor } from "./paths.js";


export type LiveLaunch = {
  name: string;
  userId: string;
  appId: LauncherAppId | string;
  replicas: number;
  origin?: string | null;
  probeOrigin?: string | null;
  mcpOrigin?: string | null;
  g3McpToken?: string | null;
  ready?: boolean;
};

export type K8sApplicator = {
  apply(input: {
    userId: string;
    appId: LauncherAppId;
    ticket: string;
    userName: string;
    userEmail?: string | null;
    g3McpToken?: string | null;
    publicOrigin: string;
    providerEnv?: Record<string, string>;
  }): Promise<{ origin: string; probeOrigin?: string; mcpOrigin?: string | null; pid?: number | null }>;
  remove(input: { userId: string; appId: LauncherAppId; name?: string }): Promise<void>;
  listLive?(): Promise<LiveLaunch[]>;
};

function isLauncherAppId(value: string): value is LauncherAppId {
  return (LAUNCHER_APP_IDS as readonly string[]).includes(value);
}

type Runtime = {
  userId: string;
  userName: string;
  appId: LauncherAppId;
  sessionId: string;
  state: LauncherState;
  port: number | null;
  origin: string | null;
  probeOrigin: string | null;
  splashStage: SplashStage;
  mcpPort: number | null;
  mcpOrigin: string | null;
  mcpToken: string | null;
  pid: number | null;
  child: ChildProcess | null;
  tokenDir: string | null;
  restartCount: number;
  lastError: string | null;
  logs: string[];
  lastActivityAt: number;
  idleTimer: ReturnType<typeof setTimeout> | null;
  restartTimer: ReturnType<typeof setTimeout> | null;
  stopping: boolean;
  version: string;
  lastOpen: LauncherOpenRequest | null;
  idleMs: number;
};

const runtimes = new Map<string, Runtime>();
const userG3McpTokens = new Map<string, { token: string; userName: string }>();

function ensureUserG3McpToken(userId: string, userName: string): string {
  const existing = userG3McpTokens.get(userId);
  if (existing) {
    if (userName) existing.userName = userName;
    return existing.token;
  }
  const token = randomBytes(32).toString("base64url");
  userG3McpTokens.set(userId, { token, userName });
  return token;
}

export function resolveG3McpTargetByToken(
  candidate: string,
): { userId: string; userName: string; mcpOrigin: string | null; mcpToken: string } | null {
  if (!candidate) return null;
  const candidateBuf = Buffer.from(candidate);
  for (const [userId, entry] of userG3McpTokens.entries()) {
    const expectedBuf = Buffer.from(entry.token);
    if (candidateBuf.length === expectedBuf.length && timingSafeEqual(candidateBuf, expectedBuf)) {
      const g3Rt = runtimes.get(rk(userId, "g3-code"));
      const mcpOrigin =
        g3Rt && g3Rt.state === "ready"
          ? (g3Rt.mcpOrigin ?? (g3Rt.mcpPort ? `http://127.0.0.1:${g3Rt.mcpPort}` : null))
          : null;
      return { userId, userName: entry.userName, mcpOrigin, mcpToken: entry.token };
    }
  }
  return null;
}
const crashedAt = new Map<string, LauncherAppStatus>();
const startLocks = new Map<string, Promise<{ app: LauncherAppStatus; handoff: LauncherHandoff }>>();
let poolRef: Pool | null = null;
let k8sApplicator: K8sApplicator | null = null;

function rk(userId: string, appId: LauncherAppId): string {
  return `${userId}:${appId}`;
}

/** G3 Code / Devsist consume the ticket during process start, which races k8s Ready. */
function k8sHandoffTtlMs(): number {
  const wait = Number(process.env.LAUNCHER_K8S_WAIT_MS ?? 90_000);
  const waitMs = Number.isFinite(wait) && wait > 0 ? wait : 90_000;
  return Math.max(LAUNCHER_LIMITS.handoffTtlMs, waitMs + 60_000);
}

export function setLauncherPool(pool: Pool | null): void {
  poolRef = pool;
}

export function setLauncherK8sApplicator(applicator: K8sApplicator | null): void {
  k8sApplicator = applicator;
}

/**
 * On API startup, adopt in-cluster launcher Deployments labelled with app + user,
 * resume idle tracking, and scale orphans (unlabelled, unknown user, leftover replicas) to 0.
 */
export async function reconcileLauncherFromCluster(): Promise<{ adopted: number; scaledDown: number }> {
  if (!k8sApplicator?.listLive) return { adopted: 0, scaledDown: 0 };
  let live: LiveLaunch[] = [];
  try {
    live = await k8sApplicator.listLive();
  } catch (err) {
    process.stderr.write(
      `[launcher] reconcile listLive failed: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    return { adopted: 0, scaledDown: 0 };
  }
  let adopted = 0;
  let scaledDown = 0;
  for (const item of live) {
    if (item.replicas <= 0) continue;
    const rawApp = String(item.appId);
    const appId: LauncherAppId | null = isLauncherAppId(rawApp) ? rawApp : null;
    const userId = item.userId?.trim() ?? "";
    const knownUser = await userExists(userId);
    if (!appId || !userId || !knownUser) {
      await k8sApplicator
        .remove({
          userId: userId || "orphan",
          appId: appId ?? "g3-code",
          name: item.name,
        })
        .catch(() => undefined);
      scaledDown += 1;
      continue;
    }
    const key = rk(userId, appId);
    if (runtimes.has(key)) continue;
    const remaining = await remainingIdleMs(userId, appId);
    if (remaining <= 0) {
      await k8sApplicator.remove({ userId, appId, name: item.name }).catch(() => undefined);
      if (poolRef) {
        const existing = await latestLiveSession(poolRef, userId, appId).catch(() => null);
        if (existing) {
          await writeSession(poolRef, existing.id, {
            state: "stopped",
            stoppedAt: new Date(),
          }).catch(() => undefined);
        }
      }
      scaledDown += 1;
      continue;
    }
    await adoptLiveLaunch(item, appId, remaining);
    adopted += 1;
  }
  return { adopted, scaledDown };
}

async function userExists(userId: string): Promise<boolean> {
  if (!userId) return false;
  if (!poolRef) return true;
  try {
    const found = await poolRef.query(`SELECT 1 FROM "user" WHERE id = $1`, [userId]);
    return Boolean(found.rowCount);
  } catch {
    return true;
  }
}

async function remainingIdleMs(userId: string, appId: LauncherAppId): Promise<number> {
  const idle = idleTimeoutMs();
  if (!poolRef) return idle;
  const existing = await latestLiveSession(poolRef, userId, appId).catch(() => null);
  if (!existing?.last_activity_at) return idle;
  const elapsed = Date.now() - new Date(existing.last_activity_at).getTime();
  return idle - elapsed;
}

async function adoptLiveLaunch(item: LiveLaunch, appId: LauncherAppId, remainingMs: number): Promise<void> {
  const userId = item.userId;
  const profile = await launcherUserProfile(userId);
  const userName = profile.name ?? userId;
  if (item.g3McpToken) {
    userG3McpTokens.set(userId, { token: item.g3McpToken, userName });
  } else {
    ensureUserG3McpToken(userId, userName);
  }
  const existing = poolRef ? await latestLiveSession(poolRef, userId, appId).catch(() => null) : null;
  const sessionId = existing?.id ?? newId("lns");
  const origin = item.origin || launcherPublicOrigin(appId);
  const rt: Runtime = {
    userId,
    userName,
    appId,
    sessionId,
    state: item.ready === false ? "starting" : "ready",
    port: preferredPort(appId),
    origin,
    probeOrigin: item.probeOrigin ?? origin,
    splashStage: item.ready === false ? "loading" : "ready",
    mcpPort: appId === "g3-code" ? 3103 : null,
    mcpOrigin: item.mcpOrigin ?? null,
    mcpToken: userG3McpTokens.get(userId)?.token ?? null,
    pid: null,
    child: null,
    tokenDir: null,
    restartCount: existing?.restart_count ?? 0,
    lastError: null,
    logs: ["reconciled from cluster"],
    lastActivityAt: existing?.last_activity_at ? new Date(existing.last_activity_at).getTime() : Date.now(),
    idleTimer: null,
    restartTimer: null,
    stopping: false,
    version: versionFor(appId),
    lastOpen: null,
    idleMs: idleTimeoutMs(),
  };
  try {
    const url = new URL(rt.probeOrigin ?? origin);
    if (url.port) rt.port = Number(url.port);
  } catch {
    // keep preferred port
  }
  runtimes.set(rk(userId, appId), rt);
  if (poolRef && !existing) {
    await insertSession(poolRef, {
      id: sessionId,
      userId,
      appId,
      state: rt.state,
      port: rt.port,
      origin: rt.origin,
      pid: null,
      executor: "k8s",
      version: rt.version,
    }).catch(() => undefined);
  }
  if (rt.state === "ready") {
    armIdle(rt, remainingMs);
  }
  publish(rt);
  await persist(rt, { touch: false });
}

export function launcherIdleSnapshot(): {
  running: number;
  pids: number[];
  timers: number;
  hasInterval: boolean;
  listeners?: number;
} {
  let timers = 0;
  const pids: number[] = [];
  for (const rt of runtimes.values()) {
    if (rt.idleTimer) timers += 1;
    if (rt.restartTimer) timers += 1;
    if (rt.pid) pids.push(rt.pid);
  }
  return { running: runtimes.size, pids, timers, hasInterval: false };
}

export function stopLauncherSupervisor(): void {
  for (const rt of [...runtimes.values()]) {
    rt.stopping = true;
    clearTimers(rt);
    killChild(rt);
  }
  runtimes.clear();
  userG3McpTokens.clear();
  crashedAt.clear();
  startLocks.clear();
  poolRef = null;
}

function clearTimers(rt: Runtime): void {
  if (rt.idleTimer) {
    clearTimeout(rt.idleTimer);
    rt.idleTimer = null;
  }
  if (rt.restartTimer) {
    clearTimeout(rt.restartTimer);
    rt.restartTimer = null;
  }
}

function pushLog(rt: Runtime, line: string): void {
  const redacted = redactLauncherSecrets(line.replace(/\n+$/, ""));
  if (!redacted) return;
  rt.logs.push(redacted);
  if (rt.logs.length > LAUNCHER_LIMITS.logLines) rt.logs.splice(0, rt.logs.length - LAUNCHER_LIMITS.logLines);
}

export function runtimeLogs(userId: string, appId: LauncherAppId, lines = 100): string[] {
  const rt = runtimes.get(rk(userId, appId));
  if (!rt) return [];
  return rt.logs.slice(-Math.min(LAUNCHER_LIMITS.logLines, Math.max(1, lines)));
}

function statusOf(rt: Runtime | undefined, appId: LauncherAppId): LauncherAppStatus {
  const idle = idleTimeoutMs();
  const resolved = executorMode() === "local" ? resolveLauncherApp(appId) : null;
  const installFields = resolved
    ? {
        installed: resolved.installed,
        installMode: resolved.mode,
        resolvedPath: resolved.resolvedPath,
        installHint: resolved.hint,
      }
    : { installed: true, installMode: "binary" as const, resolvedPath: null, installHint: null };
  if (!rt) {
    return {
      ...installFields,
      id: appId,
      name: launcherAppName(appId),
      state: "stopped",
      sessionId: null,
      origin: null,
      embedUrl: null,
      port: null,
      pid: null,
      version: versionFor(appId),
      ready: false,
      lastError: null,
      restartCount: 0,
      rssBytes: null,
      lastActivityAt: null,
      idleTimeoutMs: idle,
    };
  }
  return {
    id: rt.appId,
    name: launcherAppName(rt.appId),
    state: rt.state,
    sessionId: rt.sessionId,
    origin: rt.origin,
    embedUrl: rt.origin ? `${rt.origin}/` : null,
    port: rt.port,
    pid: rt.pid,
    version: rt.version,
    ready: rt.state === "ready",
    lastError: rt.lastError,
    restartCount: rt.restartCount,
    rssBytes: null,
    lastActivityAt: new Date(rt.lastActivityAt).toISOString(),
    idleTimeoutMs: rt.idleMs,
    splashStage: rt.splashStage,
    ...installFields,
  };
}

function setSplash(rt: Runtime, stage: SplashStage): void {
  if (rt.splashStage === stage) return;
  rt.splashStage = stage;
  publish(rt);
}

export function getLauncherRuntime(
  userId: string,
  appId: LauncherAppId,
): { origin: string | null; probeOrigin: string | null; state: LauncherState } | null {
  const rt = runtimes.get(rk(userId, appId));
  if (!rt) return null;
  return { origin: rt.origin, probeOrigin: rt.probeOrigin ?? rt.origin, state: rt.state };
}

function publish(rt: Runtime): LauncherAppStatus {
  const status = statusOf(rt, rt.appId);
  emitLauncherEvent(rt.userId, rt.appId, status);
  return status;
}

function armIdle(rt: Runtime, delayMs?: number): void {
  if (rt.idleTimer) clearTimeout(rt.idleTimer);
  const delay = delayMs ?? rt.idleMs;
  rt.idleTimer = setTimeout(() => {
    rt.idleTimer = null;
    void stopApp(rt.userId, rt.appId, { reason: "idle" }).catch(() => undefined);
  }, Math.max(1, delay));
}

export function touchRuntime(userId: string, appId: LauncherAppId): void {
  const rt = runtimes.get(rk(userId, appId));
  if (!rt || rt.state === "stopped" || rt.state === "stopping") return;
  rt.lastActivityAt = Date.now();
  armIdle(rt);
}

async function persist(rt: Runtime, extra: { readyAt?: Date; stoppedAt?: Date; rss?: number | null; touch?: boolean } = {}): Promise<void> {
  if (!poolRef) return;
  await writeSession(poolRef, rt.sessionId, {
    state: rt.state,
    port: rt.port,
    origin: rt.origin,
    pid: rt.pid,
    restartCount: rt.restartCount,
    lastError: rt.lastError,
    rssBytes: extra.rss ?? null,
    readyAt: extra.readyAt ?? null,
    stoppedAt: extra.stoppedAt ?? null,
    touch: extra.touch,
  });
}

async function brainEvent(rt: Runtime, phase: "start" | "stop"): Promise<void> {
  if (!poolRef) return;
  try {
    await appendBrainLog(poolRef, { id: rt.userId, name: rt.userName }, {
      day: utcDay(),
      kind: rt.appId === "g3-code" ? "g3_session" : "harness",
      source: "system",
      body: `${launcherAppName(rt.appId)} session ${phase}.`,
      metadata: { appId: rt.appId, sessionId: rt.sessionId, phase },
      idempotencyKey: `${rt.sessionId}:${phase}`,
    });
  } catch {
    // Volume or index may be unavailable; launcher still proceeds.
  }
}

function probeUrl(rt: Runtime): string | null {
  return rt.probeOrigin ?? rt.origin;
}

async function probeReady(rt: Runtime, timeoutMs: number): Promise<boolean> {
  const origin = probeUrl(rt);
  if (!origin) return false;
  setSplash(rt, "starting");
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if (rt.appId === "openbot") {
        const readiness = await fetch(`${origin}/devspace/readiness`, { signal: AbortSignal.timeout(400) });
        if (readiness.ok) {
          setSplash(rt, "ready");
          return true;
        }
        if (readiness.status === 401 || readiness.status === 403 || readiness.status === 503) {
          setSplash(rt, "signing-in");
        }
      } else {
        const response = await fetch(`${origin}/health`, { signal: AbortSignal.timeout(400) });
        if (response.status === 401 || response.status === 403) {
          setSplash(rt, "signing-in");
        } else if (response.ok) {
          setSplash(rt, "ready");
          return true;
        }
      }
    } catch {
      // not yet
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

async function launcherUserProfile(userId: string): Promise<{ name: string | null; email: string | null }> {
  if (!poolRef) return { name: null, email: null };
  try {
    const result = await poolRef.query<{ name: string | null; email: string | null }>(
      `SELECT name, email FROM "user" WHERE id = $1`,
      [userId],
    );
    return { name: result.rows[0]?.name ?? null, email: result.rows[0]?.email ?? null };
  } catch {
    return { name: null, email: null };
  }
}

async function ensureWorkspace(userId: string): Promise<string> {
  const root = workspaceRootFor(userId);
  await mkdir(path.join(root, ".devspace", "skills"), { recursive: true });
  await mkdir(path.join(root, ".devspace", "brain"), { recursive: true });
  return root;
}

async function writeTokenFile(ticket: string): Promise<{ dir: string; file: string }> {
  const created = await mkdtemp(path.join(os.tmpdir(), "devspace-handoff-"));
  const file = path.join(created, "token");
  await writeFile(file, ticket, { mode: 0o600 });
  return { dir: created, file };
}

/**
 * Signal the whole process group when the child was spawned detached (Unix), so
 * wrapper launchers such as `bun run` or `pnpm` do not leave the real app behind.
 */
function signalProcessTree(child: ChildProcess, signal: NodeJS.Signals): void {
  const pid = child.pid;
  if (process.platform !== "win32" && pid && pid > 0) {
    try {
      process.kill(-pid, signal);
      return;
    } catch {
      // group already gone or not a group leader; fall back to the direct child
    }
  }
  try {
    child.kill(signal);
  } catch {
    // ignore
  }
}

function killChild(rt: Runtime): void {
  if (rt.child && !rt.child.killed) {
    signalProcessTree(rt.child, "SIGTERM");
    const child = rt.child;
    setTimeout(() => {
      if (!child.killed) {
        signalProcessTree(child, "SIGKILL");
      }
    }, LAUNCHER_LIMITS.stopWaitMs).unref?.();
  }
  rt.child = null;
  rt.pid = null;
}

async function spawnLocal(rt: Runtime, ticket: string): Promise<void> {
  const resolved = resolveLauncherApp(rt.appId);
  if (!resolved.installed || !resolved.command) {
    throw new LauncherError("not_installed", `${launcherAppName(rt.appId)} isn't installed — set path`, 503);
  }
  const workspaceCwd = await ensureWorkspace(rt.userId);
  const cwd = resolved.cwd ?? workspaceCwd;
  const port = await allocatePort(preferredPort(rt.appId));
  const origin = `http://127.0.0.1:${port}`;
  const g3McpToken = ensureUserG3McpToken(rt.userId, rt.userName);
  const g3McpPort = rt.appId === "g3-code" ? await allocatePort(3103) : null;
  const token = await writeTokenFile(ticket);
  rt.tokenDir = token.dir;
  rt.port = port;
  rt.origin = origin;
  rt.mcpPort = g3McpPort;
  rt.mcpToken = g3McpToken;
  const command = resolved.command;
  let args = resolved.args;
  const profile = await launcherUserProfile(rt.userId);
  const providerEnv = poolRef ? await resolveUserProviderEnv(poolRef, rt.userId, aiProxyUrl(), ticket) : {};
  const env = spawnEnv({
    userId: rt.userId,
    appId: rt.appId,
    origin,
    port,
    tokenFile: token.file,
    token: ticket,
    userName: profile.name,
    userEmail: profile.email,
    g3McpPort,
    g3McpToken,
    providerEnv,
  });
  try {
    args = await installLaunchSplash({ appId: rt.appId, command, args, env, dir: token.dir });
  } catch (err) {
    pushLog(rt, "launch splash unavailable: " + (err instanceof Error ? err.message : String(err)));
  }
  const child = spawn(command, args, {
    cwd,
    env,
    detached: process.platform !== "win32",
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  rt.child = child;
  rt.pid = child.pid ?? null;
  child.stdout?.on("data", (buf: Buffer) => pushLog(rt, buf.toString("utf8")));
  child.stderr?.on("data", (buf: Buffer) => pushLog(rt, buf.toString("utf8")));
  child.on("exit", (code, signal) => {
    pushLog(rt, `exit code=${code ?? "null"} signal=${signal ?? "null"}`);
    if (rt.stopping) return;
    void onUnexpectedExit(rt);
  });
}

async function spawnK8s(rt: Runtime, ticket: string): Promise<void> {
  if (!k8sApplicator) {
    throw new LauncherError("unready", "Kubernetes applicator is not configured.", 503);
  }
  setSplash(rt, "starting");
  const profile = await launcherUserProfile(rt.userId);
  const g3McpToken = ensureUserG3McpToken(rt.userId, rt.userName);
  rt.mcpToken = g3McpToken;
  const publicOrigin = launcherPublicOrigin(rt.appId);
  const providerEnv = poolRef ? await resolveUserProviderEnv(poolRef, rt.userId, aiProxyUrl(), ticket) : {};
  const applied = await k8sApplicator.apply({
    userId: rt.userId,
    appId: rt.appId,
    ticket,
    userName: profile.name ?? rt.userName,
    userEmail: profile.email,
    g3McpToken,
    publicOrigin,
    providerEnv,
  });
  rt.origin = applied.origin;
  rt.probeOrigin = applied.probeOrigin ?? applied.origin;
  rt.mcpOrigin = applied.mcpOrigin ?? null;
  rt.mcpPort = rt.appId === "g3-code" ? 3103 : null;
  rt.pid = applied.pid ?? null;
  try {
    const url = new URL(rt.probeOrigin ?? applied.origin);
    rt.port = url.port ? Number(url.port) : preferredPort(rt.appId);
  } catch {
    rt.port = preferredPort(rt.appId);
  }
}

async function onUnexpectedExit(rt: Runtime): Promise<void> {
  if (rt.stopping || !runtimes.has(rk(rt.userId, rt.appId))) return;
  rt.child = null;
  rt.pid = null;
  rt.state = "unhealthy";
  rt.lastError = "process exited";
  publish(rt);
  await persist(rt);
  if (rt.restartCount >= maxRestarts()) {
    rt.state = "crashed";
    publish(rt);
    await persist(rt);
    await cleanupRuntime(rt, { crashed: true });
    return;
  }
  const delay = Math.min(LAUNCHER_LIMITS.backoffCapMs, backoffMs() * 2 ** rt.restartCount);
  rt.restartCount += 1;
  pushLog(rt, `restart scheduled in ${delay}ms attempt=${rt.restartCount}`);
  rt.restartTimer = setTimeout(() => {
    rt.restartTimer = null;
    void restartRuntime(rt);
  }, delay);
}

async function restartRuntime(rt: Runtime): Promise<void> {
  if (rt.stopping) return;
  const minted = mintHandoffTicket();
  try {
    rt.state = "starting";
    publish(rt);
    if (executorMode() === "inline") {
      rt.origin = `http://127.0.0.1:${preferredPort(rt.appId)}`;
      rt.port = preferredPort(rt.appId);
      rt.state = "ready";
      publish(rt);
      await persist(rt, { readyAt: new Date(), touch: true });
      return;
    }
    if (executorMode() === "k8s") {
      if (poolRef) {
        await insertHandoff(poolRef, {
          sessionId: rt.sessionId,
          userId: rt.userId,
          appId: rt.appId,
          tokenHash: minted.hash,
          origin: launcherPublicOrigin(rt.appId),
          expiresAt: new Date(Date.now() + k8sHandoffTtlMs()),
        });
      }
      await spawnK8s(rt, minted.ticket);
    } else {
      await spawnLocal(rt, minted.ticket);
    }
    const ok = await probeReady(rt, readyTimeoutMs());
    if (!ok) throw new LauncherError("unready", "App did not become ready.", 503);
    rt.state = "ready";
    rt.lastError = null;
    armIdle(rt);
    publish(rt);
    await persist(rt, { readyAt: new Date(), rss: await rssBytesForPid(rt.pid), touch: true });
  } catch (err) {
    rt.lastError = err instanceof Error ? err.message : "restart failed";
    await onUnexpectedExit(rt);
  }
}

async function cleanupRuntime(rt: Runtime, opts: { crashed?: boolean } = {}): Promise<void> {
  clearTimers(rt);
  rt.stopping = true;
  if (executorMode() === "k8s" && k8sApplicator) {
    await k8sApplicator.remove({ userId: rt.userId, appId: rt.appId }).catch(() => undefined);
  }
  killChild(rt);
  if (rt.tokenDir) {
    await rm(rt.tokenDir, { recursive: true, force: true }).catch(() => undefined);
    rt.tokenDir = null;
  }
  const still = processAlive(rt.pid);
  if (still) {
    try {
      process.kill(rt.pid!, "SIGKILL");
    } catch {
      // ignore
    }
  }
  rt.pid = null;
  rt.child = null;
  if (!opts.crashed) rt.state = "stopped";
  rt.origin = opts.crashed ? rt.origin : null;
  publish(rt);
  await persist(rt, { stoppedAt: new Date() });
  await brainEvent(rt, "stop");
  if (poolRef) {
    await insertAudit(poolRef, {
      actorUserId: rt.userId,
      userId: rt.userId,
      appId: rt.appId,
      action: opts.crashed ? "crashed" : "stop",
      detail: { sessionId: rt.sessionId },
    });
  }
  const key = rk(rt.userId, rt.appId);
  if (opts.crashed) crashedAt.set(key, statusOf(rt, rt.appId));
  else crashedAt.delete(key);
  runtimes.delete(key);
}

async function startLocked(
  userId: string,
  userName: string,
  appId: LauncherAppId,
  opts: { open?: LauncherOpenRequest; retry?: boolean },
): Promise<{ app: LauncherAppStatus; handoff: LauncherHandoff }> {
  const existing = runtimes.get(rk(userId, appId));
  if (!existing && crashedAt.has(rk(userId, appId)) && !opts.retry) {
    throw new LauncherError("crashed", "App crashed. Retry to start again.", 409);
  }
  if (existing && (existing.state === "ready" || existing.state === "starting" || existing.state === "unhealthy")) {
    if (existing.state === "ready") {
      touchRuntime(userId, appId);
      if (opts.open) await forwardOpen(existing, opts.open);
      if (!poolRef) throw new LauncherError("unready", "Launcher database is not ready.", 503);
      const handoff = await issueHandoff(poolRef, {
        sessionId: existing.sessionId,
        userId,
        appId,
        origin: existing.origin ?? `http://127.0.0.1:${existing.port ?? preferredPort(appId)}`,
      });
      const rss = await rssBytesForPid(existing.pid);
      await persist(existing, { rss, touch: true });
      return { app: { ...statusOf(existing, appId), rssBytes: rss }, handoff };
    }
  }
  if (existing?.state === "crashed" && !opts.retry) {
    throw new LauncherError("crashed", "App crashed. Retry to start again.", 409);
  }
  if (existing) {
    await cleanupRuntime(existing);
  }

  if (executorMode() === "local") {
    const resolved = resolveLauncherApp(appId);
    if (!resolved.installed) {
      throw new LauncherError("not_installed", `${launcherAppName(appId)} isn't installed — set path`, 503);
    }
  }
  if (!poolRef) throw new LauncherError("unready", "Launcher database is not ready.", 503);
  const sessionId = newId("lns");
  const rt: Runtime = {
    userId,
    userName,
    appId,
    sessionId,
    state: "starting",
    port: null,
    origin: null,
    probeOrigin: null,
    splashStage: "starting",
    mcpPort: null,
    mcpOrigin: null,
    mcpToken: null,
    pid: null,
    child: null,
    tokenDir: null,
    restartCount: 0,
    lastError: null,
    logs: [],
    lastActivityAt: Date.now(),
    idleTimer: null,
    restartTimer: null,
    stopping: false,
    version: versionFor(appId),
    lastOpen: opts.open ?? null,
    idleMs: idleTimeoutMs(),
  };
  crashedAt.delete(rk(userId, appId));
  runtimes.set(rk(userId, appId), rt);
  await insertSession(poolRef, {
    id: sessionId,
    userId,
    appId,
    state: "starting",
    port: null,
    origin: null,
    pid: null,
    executor: executorMode(),
    version: rt.version,
  });
  publish(rt);

  const minted = mintHandoffTicket();
  const k8s = executorMode() === "k8s";
  const expiresAt = new Date(Date.now() + (k8s ? k8sHandoffTtlMs() : LAUNCHER_LIMITS.handoffTtlMs));
  try {
    if (executorMode() === "inline") {
      rt.port = preferredPort(appId);
      rt.origin = `http://127.0.0.1:${rt.port}`;
      rt.probeOrigin = rt.origin;
      rt.splashStage = "ready";
    } else if (k8s) {
      // Real G3 Code / Devsist consume the ticket during process start. Insert
      // before apply() so waitUntilReady is not racing an unknown token.
      const origin = launcherPublicOrigin(appId);
      rt.origin = origin;
      await insertHandoff(poolRef, {
        sessionId,
        userId,
        appId,
        tokenHash: minted.hash,
        origin,
        expiresAt,
      });
      await spawnK8s(rt, minted.ticket);
    } else {
      await spawnLocal(rt, minted.ticket);
      rt.probeOrigin = rt.origin;
    }
    const origin = rt.origin ?? `http://127.0.0.1:${preferredPort(appId)}`;
    if (!k8s) {
      await insertHandoff(poolRef, {
        sessionId,
        userId,
        appId,
        tokenHash: minted.hash,
        origin,
        expiresAt,
      });
    }
    const handoff: LauncherHandoff = {
      ticket: minted.ticket,
      expiresAt: expiresAt.toISOString(),
      origin,
      embedUrl: `${origin}/`,
      frameAncestors: frameAncestors(),
      header: { name: "Authorization", value: `Bearer ${minted.ticket}` },
    };
    const ready = executorMode() === "inline" ? true : await probeReady(rt, readyTimeoutMs());
    if (!ready) throw new LauncherError("unready", "App did not become ready in time.", 503);
    rt.state = "ready";
    rt.splashStage = "ready";
    rt.lastError = null;
    armIdle(rt);
    if (opts.open) await forwardOpen(rt, opts.open);
    const rss = await rssBytesForPid(rt.pid);
    await persist(rt, { readyAt: new Date(), rss, touch: true });
    await insertAudit(poolRef, {
      actorUserId: userId,
      userId,
      appId,
      action: "start",
      detail: { sessionId, origin: rt.origin },
    });
    await brainEvent(rt, "start");
    const app = { ...publish(rt), rssBytes: rss };
    return { app, handoff };
  } catch (err) {
    rt.lastError = err instanceof Error ? err.message : "start failed";
    rt.state = "crashed";
    rt.splashStage = "error";
    publish(rt);
    await persist(rt, { stoppedAt: new Date() });
    await cleanupRuntime(rt, { crashed: true });
    if (err instanceof LauncherError) throw err;
    throw new LauncherError("unready", rt.lastError, 503);
  }
}

async function forwardOpen(rt: Runtime, open: LauncherOpenRequest): Promise<void> {
  rt.lastOpen = open;
  const origin = probeUrl(rt);
  if (!origin || rt.state !== "ready") return;
  try {
    await fetch(`${origin}/open`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(open),
      signal: AbortSignal.timeout(1000),
    });
  } catch {
    pushLog(rt, "open forward failed");
  }
}

export async function startApp(
  userId: string,
  userName: string,
  appId: LauncherAppId,
  opts: { open?: LauncherOpenRequest; retry?: boolean } = {},
): Promise<{ app: LauncherAppStatus; handoff: LauncherHandoff }> {
  const key = rk(userId, appId);
  const pending = startLocks.get(key);
  if (pending) return pending;
  const work = startLocked(userId, userName, appId, opts).finally(() => {
    startLocks.delete(key);
  });
  startLocks.set(key, work);
  return work;
}

export async function stopApp(userId: string, appId: LauncherAppId, _opts: { reason?: string } = {}): Promise<LauncherAppStatus> {
  const rt = runtimes.get(rk(userId, appId));
  if (!rt) {
    crashedAt.delete(rk(userId, appId));
    return statusOf(undefined, appId);
  }
  rt.stopping = true;
  rt.state = "stopping";
  publish(rt);
  await cleanupRuntime(rt);
  return statusOf(runtimes.get(rk(userId, appId)), appId);
}

export async function statusApp(userId: string, appId: LauncherAppId): Promise<LauncherAppStatus> {
  const rt = runtimes.get(rk(userId, appId));
  if (!rt) {
    return crashedAt.get(rk(userId, appId)) ?? statusOf(undefined, appId);
  }
  const status = statusOf(rt, appId);
  if (rt.pid) status.rssBytes = await rssBytesForPid(rt.pid);
  return status;
}

export async function listApps(userId: string): Promise<LauncherAppStatus[]> {
  return Promise.all(LAUNCHER_APP_IDS.map((id) => statusApp(userId, id)));
}

export async function openApp(userId: string, appId: LauncherAppId, open: LauncherOpenRequest): Promise<LauncherAppStatus> {
  const rt = runtimes.get(rk(userId, appId));
  if (!rt || rt.state !== "ready") {
    throw new LauncherError("unready", "App is not running.", 503);
  }
  touchRuntime(userId, appId);
  await forwardOpen(rt, open);
  return statusOf(rt, appId);
}

export async function metricsApp(userId: string, appId: LauncherAppId): Promise<{
  rssBytes: number | null;
  pid: number | null;
  idle: boolean;
}> {
  const rt = runtimes.get(rk(userId, appId));
  if (!rt) return { rssBytes: null, pid: null, idle: true };
  return { rssBytes: await rssBytesForPid(rt.pid), pid: rt.pid, idle: false };
}

export function lastOpenFor(userId: string, appId: LauncherAppId): LauncherOpenRequest | null {
  return runtimes.get(rk(userId, appId))?.lastOpen ?? null;
}

export { statusOf };
