import { cookieTransport, createLauncherClient } from "@devspace/api-client";
import type { ApiTransport } from "@devspace/api-client";
import type {
  LauncherAppId,
  LauncherAppStatus,
  LauncherHandoff,
  LauncherOpenRequest,
} from "@devspace/contracts";
import { runningInTauri } from "./runtime.js";
import { closeExternalAppWindow, focusExternalAppWindow, getApiBase, openExternalAppWindow, tauriTransport } from "./transport.js";

export type LauncherUiError = {
  code: string | null;
  message: string;
};

export type LauncherEntry = {
  status: LauncherAppStatus | null;
  handoff: LauncherHandoff | null;
  error: LauncherUiError | null;
  lastOpen: LauncherOpenRequest | null;
  startedAtMs: number | null;
};

export type LauncherOpenIntent = {
  appId: LauncherAppId;
  open?: LauncherOpenRequest;
  viewLogs?: boolean;
  retry?: boolean;
  restart?: boolean;
};

const OPEN_EVENT = "devspace:launcher-open";
const LISTENERS = new Set<() => void>();

const state: Record<LauncherAppId, LauncherEntry> = {
  "g3-code": { status: null, handoff: null, error: null, lastOpen: null, startedAtMs: null },
  openbot: { status: null, handoff: null, error: null, lastOpen: null, startedAtMs: null },
};

const subscriptions = new Map<LauncherAppId, () => void>();
const inFlightStarts = new Map<LauncherAppId, Promise<LauncherEntry>>();
let snapshotCache: Record<LauncherAppId, LauncherEntry> = {
  "g3-code": state["g3-code"],
  openbot: state.openbot,
};
let visibilityBound = false;

function emit() {
  snapshotCache = {
    "g3-code": { ...state["g3-code"] },
    openbot: { ...state.openbot },
  };
  for (const listener of LISTENERS) listener();
}

export function subscribeLauncherStore(listener: () => void): () => void {
  LISTENERS.add(listener);
  return () => {
    LISTENERS.delete(listener);
  };
}

export function getLauncherSnapshot(): Record<LauncherAppId, LauncherEntry> {
  return snapshotCache;
}

function webTransport(): ApiTransport {
  return {
    async request(path, init) {
      const base = await getApiBase();
      return cookieTransport(base).request(path, init);
    },
  };
}

let cachedClient: ReturnType<typeof createLauncherClient> | null = null;
export function launcherClient() {
  if (!cachedClient) {
    cachedClient = createLauncherClient(runningInTauri() ? tauriTransport() : webTransport());
  }
  return cachedClient;
}

/** Reject any embedUrl carrying a secret/token/ticket in query or hash. */
export function assertSafeEmbedUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    let unsafeParam = false;
    parsed.searchParams.forEach((_val, key) => {
      const lower = key.toLowerCase();
      if (lower.includes("token") || lower.includes("ticket") || lower.includes("secret") || lower.includes("auth")) {
        unsafeParam = true;
      }
    });
    if (unsafeParam) return null;
    if (/(?:token|ticket|dsh_|dsp_)/i.test(parsed.hash)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function parseLauncherError(err: unknown): LauncherUiError {
  if (err && typeof err === "object") {
    const rec = err as { status?: number; code?: string; message?: string; body?: { code?: string; error?: string } };
    const status = typeof rec.status === "number" ? rec.status : null;
    const rawMsg = rec.message ?? rec.body?.error ?? "Request failed.";
    let code = rec.code ?? rec.body?.code ?? null;
    if (!code) {
      if (status === 401 || /sign.?in|unauthori/i.test(rawMsg)) code = "sign_in_required";
      else if (status === 429 || /rate limit/i.test(rawMsg)) code = "rate_limited";
      else if (/crash/i.test(rawMsg)) code = "crashed";
      else if (/unready|health|not ready/i.test(rawMsg)) code = "unready";
    }
    return { code, message: rawMsg };
  }
  return { code: null, message: err instanceof Error ? err.message : "Request failed." };
}

async function syncNativeWindow(appId: LauncherAppId, origin: string | null | undefined): Promise<void> {
  if (!runningInTauri() || !origin) return;
  await openExternalAppWindow({
    label: appId,
    title: appId === "g3-code" ? "G3 Code" : "Devsist",
    url: origin,
  });
}

function shouldTrack(status: LauncherAppStatus | null): boolean {
  if (!status) return false;
  return status.state === "starting" || status.state === "stopping" || status.state === "unhealthy";
}

function stopSubscription(appId: LauncherAppId) {
  const unsub = subscriptions.get(appId);
  if (unsub) {
    subscriptions.delete(appId);
    unsub();
  }
}

function ensureVisibilityHandler() {
  if (visibilityBound || typeof document === "undefined") return;
  visibilityBound = true;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stopSubscription("g3-code");
      stopSubscription("openbot");
    } else {
      for (const id of ["g3-code", "openbot"] as const) {
        if (shouldTrack(state[id].status)) {
          startSubscription(id);
        }
      }
    }
  });
}

function startSubscription(appId: LauncherAppId) {
  ensureVisibilityHandler();
  if (typeof document !== "undefined" && document.hidden) return;
  if (subscriptions.has(appId)) return;
  const unsub = launcherClient().subscribeLauncherApp(appId, {
    onEvent(app) {
      const prev = state[appId];
      state[appId] = {
        ...prev,
        status: app,
        error: app.state === "crashed" ? { code: "crashed", message: app.lastError ?? "The app stopped unexpectedly." } : app.state === "ready" ? null : prev.error,
        startedAtMs: app.state === "ready" ? (prev.startedAtMs ?? Date.now()) : app.state === "stopped" ? null : prev.startedAtMs,
      };
      emit();
      if (app.state === "ready") void syncNativeWindow(appId, app.origin);
      if (app.state === "stopped" || app.state === "crashed") {
        if (runningInTauri()) void closeExternalAppWindow(appId);
      }
      if (app.state === "stopped" || app.state === "crashed" || app.state === "ready") {
        stopSubscription(appId);
      }
    },
  });
  subscriptions.set(appId, unsub);
}

export function stopAllLauncherSubscriptions() {
  stopSubscription("g3-code");
  stopSubscription("openbot");
}

export async function refreshLauncherList(): Promise<LauncherAppStatus[]> {
  try {
    const res = await launcherClient().listLauncherApps();
    for (const app of res.apps) {
      const prev = state[app.id];
      state[app.id] = {
        ...prev,
        status: app,
        error: app.state === "crashed" ? { code: "crashed", message: app.lastError ?? "The app stopped unexpectedly." } : prev.error,
        startedAtMs: app.state === "ready" ? (prev.startedAtMs ?? Date.now()) : app.state === "stopped" ? null : prev.startedAtMs,
      };
      if (shouldTrack(app)) startSubscription(app.id);
      else stopSubscription(app.id);
    }
    emit();
    return res.apps;
  } catch {
    return [];
  }
}

export async function refreshLauncherApp(appId: LauncherAppId): Promise<LauncherAppStatus | null> {
  try {
    const res = await launcherClient().getLauncherApp(appId);
    const prev = state[appId];
    state[appId] = {
      ...prev,
      status: res.app,
      error: res.app.state === "crashed" ? { code: "crashed", message: res.app.lastError ?? "The app stopped unexpectedly." } : res.app.state === "ready" ? null : prev.error,
    };
    if (shouldTrack(res.app)) startSubscription(appId);
    else stopSubscription(appId);
    emit();
    return res.app;
  } catch (err) {
    state[appId] = { ...state[appId], error: parseLauncherError(err) };
    emit();
    return null;
  }
}

export function startLauncherAppAction(
  appId: LauncherAppId,
  opts?: { open?: LauncherOpenRequest; retry?: boolean },
): Promise<LauncherEntry> {
  const existing = inFlightStarts.get(appId);
  if (existing && !opts?.retry) {
    // Deduplicate rapid clicks; if a new deep-link open came in, deliver it after start resolves.
    if (opts?.open) {
      return existing.then(async (entry) => {
        if (entry.status?.state === "ready") {
          await openInLauncherApp(appId, opts.open!);
        }
        return state[appId];
      });
    }
    return existing;
  }

  const run = (async () => {
    const prev = state[appId];
    state[appId] = {
      ...prev,
      error: null,
      lastOpen: opts?.open ?? prev.lastOpen,
      status: prev.status
        ? { ...prev.status, state: prev.status.state === "ready" && !opts?.retry ? "ready" : "starting" }
        : {
            id: appId,
            name: appId === "g3-code" ? "G3 Code" : "Devsist",
            state: "starting",
            sessionId: null,
            origin: null,
            embedUrl: null,
            port: null,
            pid: null,
            version: null,
            ready: false,
            lastError: null,
            restartCount: 0,
            rssBytes: null,
            lastActivityAt: null,
            idleTimeoutMs: 300_000,
          },
    };
    emit();

    try {
      const res = await launcherClient().startLauncherApp(appId, {
        ...(opts?.open ? { open: opts.open } : {}),
        ...(opts?.retry ? { retry: true } : {}),
      });
      state[appId] = {
        ...state[appId],
        status: res.app,
        handoff: res.handoff,
        error: res.app.state === "crashed" ? { code: "crashed", message: res.app.lastError ?? "The app stopped unexpectedly." } : null,
        lastOpen: opts?.open ?? state[appId].lastOpen,
        startedAtMs: res.app.state === "ready" ? (state[appId].startedAtMs ?? Date.now()) : state[appId].startedAtMs,
      };
      emit();
      if (res.app.state === "ready") {
        await syncNativeWindow(appId, res.app.origin);
        if (runningInTauri()) await focusExternalAppWindow(appId);
      }
      if (res.app.state !== "ready" && res.app.state !== "stopped" && res.app.state !== "crashed") {
        startSubscription(appId);
      } else {
        stopSubscription(appId);
      }
      return state[appId];
    } catch (err) {
      const parsed = parseLauncherError(err);
      state[appId] = {
        ...state[appId],
        error: parsed,
        status: state[appId].status
          ? {
              ...state[appId].status!,
              state: parsed.code === "crashed" ? "crashed" : state[appId].status!.state === "starting" ? "stopped" : state[appId].status!.state,
            }
          : null,
      };
      stopSubscription(appId);
      emit();
      return state[appId];
    } finally {
      inFlightStarts.delete(appId);
    }
  })();

  inFlightStarts.set(appId, run);
  return run;
}

export async function stopLauncherAppAction(appId: LauncherAppId): Promise<LauncherEntry> {
  stopSubscription(appId);
  if (runningInTauri()) void closeExternalAppWindow(appId);
  const prev = state[appId];
  if (prev.status) {
    state[appId] = { ...prev, status: { ...prev.status, state: "stopping" } };
    emit();
  }
  try {
    const res = await launcherClient().stopLauncherApp(appId);
    state[appId] = {
      status: res.app,
      handoff: null,
      error: null,
      lastOpen: null,
      startedAtMs: null,
    };
    emit();
    return state[appId];
  } catch (err) {
    state[appId] = { ...state[appId], error: parseLauncherError(err) };
    emit();
    return state[appId];
  }
}

export async function restartLauncherAppAction(appId: LauncherAppId): Promise<LauncherEntry> {
  const savedOpen = state[appId].lastOpen;
  await stopLauncherAppAction(appId);
  return startLauncherAppAction(appId, { ...(savedOpen ? { open: savedOpen } : {}), retry: true });
}

export async function openInLauncherApp(appId: LauncherAppId, open: LauncherOpenRequest): Promise<void> {
  state[appId] = { ...state[appId], lastOpen: open };
  emit();
  if (state[appId].status?.state === "ready") {
    try {
      const res = await launcherClient().openLauncherApp(appId, open);
      state[appId] = { ...state[appId], status: res.app, error: null };
      emit();
      return;
    } catch {
      // Fall through to start with open payload
    }
  }
  await startLauncherAppAction(appId, { open });
}

export async function touchLauncherAppAction(appId: LauncherAppId): Promise<void> {
  if (state[appId].status?.state !== "ready") return;
  try {
    const res = await launcherClient().touchLauncherApp(appId);
    state[appId] = { ...state[appId], status: res.app };
    emit();
  } catch {
    // Non-fatal keep-alive failure; next check will surface state
  }
}

/**
 * Convert an Explorer path (e.g. "/demo/app.ts" or "/") into a virtual workspace path
 * accepted by the launcher API ("/workspaces/demo/app.ts" or "/workspaces").
 */
export function toLauncherWorkspacePath(rawPath: string): string {
  const clean = rawPath.trim().replace(/\\/g, "/");
  if (!clean || clean === "/") return "/workspaces";
  if (clean === "/workspaces" || clean.startsWith("/workspaces/")) return clean;
  return "/workspaces" + (clean.startsWith("/") ? clean : "/" + clean);
}

/** Request the desktop shell to open/focus a launcher app, optionally with a deep link or logs view. */
export function requestOpenLauncherApp(intent: LauncherOpenIntent): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<LauncherOpenIntent>(OPEN_EVENT, { detail: intent }));
  }
}

export function subscribeLauncherOpenIntent(onIntent: (intent: LauncherOpenIntent) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<LauncherOpenIntent>).detail;
    if (detail) onIntent(detail);
  };
  window.addEventListener(OPEN_EVENT, handler);
  return () => window.removeEventListener(OPEN_EVENT, handler);
}
