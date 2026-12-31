import { cookieTransport, createLauncherClient } from "@devspace/api-client";
import type { ApiTransport } from "@devspace/api-client";
import {
  launcherAppName,
  type LauncherAppId,
  type LauncherAppStatus,
  type LauncherHandoff,
  type LauncherOpenRequest,
} from "@devspace/contracts";
import { runningInTauri } from "./runtime.js";
import { getApiBase, tauriTransport } from "./transport.js";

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
  windowOpen: boolean;
};

export type LauncherOpenIntent = {
  appId: LauncherAppId;
  open?: LauncherOpenRequest;
  viewLogs?: boolean;
  showCard?: boolean;
  retry?: boolean;
  restart?: boolean;
};

export type ExternalWindowResult = {
  opened: boolean;
  focused: boolean;
  created: boolean;
  mode: "browser_popup" | "webview_window" | "native_binary" | "card_fallback";
};

const OPEN_EVENT = "devspace:launcher-open";
const LISTENERS = new Set<() => void>();

const state: Record<LauncherAppId, LauncherEntry> = {
  "g3-code": { status: null, handoff: null, error: null, lastOpen: null, startedAtMs: null, windowOpen: false },
  openbot: { status: null, handoff: null, error: null, lastOpen: null, startedAtMs: null, windowOpen: false },
};

const subscriptions = new Map<LauncherAppId, () => void>();
const inFlightStarts = new Map<LauncherAppId, Promise<LauncherEntry>>();
const inFlightLaunches = new Map<LauncherAppId, Promise<ExternalWindowResult>>();
const externalWindows = new Map<LauncherAppId, Window | null>();
const keepAliveTimers = new Map<LauncherAppId, number>();

let snapshotCache: Record<LauncherAppId, LauncherEntry> = {
  "g3-code": state["g3-code"],
  openbot: state.openbot,
};
let visibilityBound = false;
let tauriEventsBound = false;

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

function nativePathKey(appId: LauncherAppId): string {
  return `devspace.launcher.nativePath.${appId}`;
}

export function getNativeAppPath(appId: LauncherAppId): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(nativePathKey(appId)) ?? "";
  } catch {
    return "";
  }
}

export function setNativeAppPath(appId: LauncherAppId, path: string): void {
  if (typeof window === "undefined") return;
  try {
    const clean = path.trim();
    if (clean) window.localStorage.setItem(nativePathKey(appId), clean);
    else window.localStorage.removeItem(nativePathKey(appId));
  } catch {
    // ignore storage quota errors
  }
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

/** Reject any URL carrying a secret/token/ticket in query or hash. */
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
      if (/isn't installed|not_installed/i.test(rawMsg)) code = "not_installed";
      else if (status === 401 || /sign.?in|unauthori/i.test(rawMsg)) code = "sign_in_required";
      else if (status === 429 || /rate limit/i.test(rawMsg)) code = "rate_limited";
      else if (/crash/i.test(rawMsg)) code = "crashed";
      else if (/unready|health|not ready/i.test(rawMsg)) code = "unready";
    }
    return { code, message: rawMsg };
  }
  return { code: null, message: err instanceof Error ? err.message : "Request failed." };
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

function stopKeepAlive(appId: LauncherAppId) {
  const id = keepAliveTimers.get(appId);
  if (id !== undefined && typeof window !== "undefined") {
    window.clearInterval(id);
    keepAliveTimers.delete(appId);
  }
}

function startWebKeepAlive(appId: LauncherAppId) {
  if (typeof window === "undefined") return;
  stopKeepAlive(appId);
  const timer = window.setInterval(() => {
    const win = externalWindows.get(appId);
    if (!win || win.closed) {
      externalWindows.delete(appId);
      if (state[appId].windowOpen) {
        state[appId] = { ...state[appId], windowOpen: false };
        emit();
      }
      stopKeepAlive(appId);
      return;
    }
    if (state[appId].status?.state !== "ready") {
      stopKeepAlive(appId);
      return;
    }
    void touchLauncherAppAction(appId);
  }, 60_000);
  keepAliveTimers.set(appId, timer);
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

async function ensureTauriWindowListeners(): Promise<void> {
  if (tauriEventsBound || !runningInTauri()) return;
  tauriEventsBound = true;
  try {
    const { listen } = await import("@tauri-apps/api/event");
    await listen<{ appId?: LauncherAppId }>("launcher-window-focused", (event) => {
      const appId = event.payload?.appId;
      if (appId === "g3-code" || appId === "openbot") {
        if (!state[appId].windowOpen) {
          state[appId] = { ...state[appId], windowOpen: true };
          emit();
        }
        void touchLauncherAppAction(appId);
      }
    });
    await listen<{ appId?: LauncherAppId }>("launcher-window-closed", (event) => {
      const appId = event.payload?.appId;
      if (appId === "g3-code" || appId === "openbot") {
        state[appId] = { ...state[appId], windowOpen: false };
        emit();
      }
    });
  } catch {
    tauriEventsBound = false;
  }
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
        error:
          app.state === "crashed"
            ? { code: "crashed", message: app.lastError ?? "The app stopped unexpectedly." }
            : app.state === "ready"
              ? null
              : prev.error,
        startedAtMs: app.state === "ready" ? (prev.startedAtMs ?? Date.now()) : app.state === "stopped" ? null : prev.startedAtMs,
      };
      emit();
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
  stopKeepAlive("g3-code");
  stopKeepAlive("openbot");
}

export async function refreshLauncherList(): Promise<LauncherAppStatus[]> {
  try {
    const res = await launcherClient().listLauncherApps();
    for (const app of res.apps) {
      const prev = state[app.id];
      state[app.id] = {
        ...prev,
        status: app,
        error:
          app.state === "crashed"
            ? { code: "crashed", message: app.lastError ?? "The app stopped unexpectedly." }
            : app.installed === false
              ? { code: "not_installed", message: `${launcherAppName(app.id)} isn't installed — set path` }
              : prev.error,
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
      error:
        res.app.state === "crashed"
          ? { code: "crashed", message: res.app.lastError ?? "The app stopped unexpectedly." }
          : res.app.installed === false
            ? { code: "not_installed", message: `${launcherAppName(appId)} isn't installed — set path` }
            : res.app.state === "ready"
              ? null
              : prev.error,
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
            name: launcherAppName(appId),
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
              installed: parsed.code === "not_installed" ? false : state[appId].status!.installed,
              state:
                parsed.code === "crashed"
                  ? "crashed"
                  : state[appId].status!.state === "starting"
                    ? "stopped"
                    : state[appId].status!.state,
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
  stopKeepAlive(appId);
  const prev = state[appId];
  if (prev.status) {
    state[appId] = { ...prev, status: { ...prev.status, state: "stopping" } };
    emit();
  }
  try {
    const res = await launcherClient().stopLauncherApp(appId);
    const win = externalWindows.get(appId);
    if (win && !win.closed) {
      try {
        win.close();
      } catch {
        // ignore cross-origin close restrictions
      }
    }
    externalWindows.delete(appId);
    if (runningInTauri()) {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke("close_launcher_external_window", { appId });
      } catch {
        // ignore if already closed
      }
    }
    state[appId] = {
      status: res.app,
      handoff: null,
      error: null,
      lastOpen: null,
      startedAtMs: null,
      windowOpen: false,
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

function externalWindowName(appId: LauncherAppId): string {
  return `devspace-launcher-${appId}`;
}

function writeSplashDocument(win: Window, appId: LauncherAppId): void {
  const name = launcherAppName(appId);
  try {
    win.document.open();
    win.document.write(`<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<title>Starting ${name} — DevSpace</title>
<style>
  body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0f1219; color: #eef2ff; display: grid; place-items: center; min-height: 100vh; }
  .box { text-align: center; padding: 28px 36px; border-radius: 14px; background: #171c28; border: 1px solid rgba(255,255,255,0.1); }
  h1 { margin: 0 0 8px; font-size: 18px; }
  p { margin: 0; color: #a8b3cf; font-size: 13px; }
</style>
</head>
<body><div class="box"><h1>Starting ${name}…</h1><p>Preparing your workspace and secure DevSpace hand-off.</p></div></body>
</html>`);
    win.document.close();
  } catch {
    // Window may already be navigated to a cross-origin URL
  }
}

function submitBootstrapForm(origin: string, targetName: string, ticket: string, open?: LauncherOpenRequest | null): void {
  if (typeof document === "undefined") return;
  const safeOrigin = assertSafeEmbedUrl(origin);
  if (!safeOrigin) throw new Error("Unsafe launcher origin.");
  const action = new URL("/devspace/bootstrap", safeOrigin).toString();
  const form = document.createElement("form");
  form.method = "POST";
  form.action = action;
  form.target = targetName;
  form.style.display = "none";

  const ticketInput = document.createElement("input");
  ticketInput.type = "hidden";
  ticketInput.name = "code";
  ticketInput.value = ticket;
  form.appendChild(ticketInput);

  if (open) {
    const openInput = document.createElement("input");
    openInput.type = "hidden";
    openInput.name = "open";
    openInput.value = JSON.stringify(open);
    form.appendChild(openInput);
  }

  document.body.appendChild(form);
  form.submit();
  form.remove();
}

/**
 * Launch or focus G3 Code / Devsist OUTSIDE the Dev Box:
 * - Tauri: dedicated native WebviewWindow (or configured native desktop binary) with zero-URL-token bootstrap.
 * - Web: named external browser window + transient POST /devspace/bootstrap form (303 -> /), zero tokens in URL/history.
 * Falls back to the compact in-Dev Box status/recovery card when the app is not installed or crashed.
 */
export function openExternalLauncherWindow(
  appId: LauncherAppId,
  opts?: { open?: LauncherOpenRequest; retry?: boolean; restart?: boolean },
): Promise<ExternalWindowResult> {
  const existingLaunch = inFlightLaunches.get(appId);
  if (existingLaunch && !opts?.retry && !opts?.restart) {
    if (opts?.open) {
      return existingLaunch.then(async (res) => {
        if (state[appId].status?.state === "ready") {
          await openInLauncherApp(appId, opts.open!);
        }
        return res;
      });
    }
    return existingLaunch;
  }

  const run = (async (): Promise<ExternalWindowResult> => {
    const current = state[appId];
    const name = launcherAppName(appId);

    // If we already know the app is missing and user is not retrying, open the set-path card directly
    if (current.status?.installed === false && !opts?.retry && !opts?.restart) {
      state[appId] = {
        ...current,
        error: { code: "not_installed", message: `${name} isn't installed — set path` },
      };
      emit();
      requestOpenLauncherApp({ appId, showCard: true });
      return { opened: false, focused: false, created: false, mode: "card_fallback" };
    }

    // 1. Tauri native desktop path
    if (runningInTauri()) {
      await ensureTauriWindowListeners();
      const { invoke } = await import("@tauri-apps/api/core");
      if (!opts?.restart && !opts?.retry && current.status?.state === "ready") {
        if (opts?.open) await openInLauncherApp(appId, opts.open);
        const focused = await invoke<boolean>("focus_launcher_external_window", { appId }).catch(() => false);
        if (focused) {
          state[appId] = { ...state[appId], windowOpen: true };
          emit();
          return { opened: true, focused: true, created: false, mode: "webview_window" };
        }
      }
      const entry = opts?.restart
        ? await restartLauncherAppAction(appId)
        : await startLauncherAppAction(appId, { open: opts?.open, retry: opts?.retry });
      if (entry.error || entry.status?.state !== "ready" || !entry.handoff) {
        requestOpenLauncherApp({ appId, showCard: true });
        return { opened: false, focused: false, created: false, mode: "card_fallback" };
      }
      const safeUrl = assertSafeEmbedUrl(entry.handoff.embedUrl ?? entry.handoff.origin);
      if (!safeUrl) {
        requestOpenLauncherApp({ appId, showCard: true });
        return { opened: false, focused: false, created: false, mode: "card_fallback" };
      }
      const result = await invoke<{ mode: string; focused: boolean; created: boolean }>(
        "open_launcher_external_window",
        {
          input: {
            appId,
            title: `${name} — DevSpace`,
            url: safeUrl,
            ticket: entry.handoff.ticket,
            nativeAppPath: getNativeAppPath(appId) || null,
          },
        },
      );
      state[appId] = { ...state[appId], windowOpen: true };
      emit();
      return {
        opened: true,
        focused: result.focused,
        created: result.created,
        mode: result.mode === "native_binary" ? "native_binary" : "webview_window",
      };
    }

    // 2. Web browser preview path
    if (typeof window === "undefined") {
      return { opened: false, focused: false, created: false, mode: "card_fallback" };
    }

    const winName = externalWindowName(appId);
    const existingWin = externalWindows.get(appId);

    // Single-instance focus: if already running and popup is still open, focus it without reopening
    if (!opts?.restart && !opts?.retry && current.status?.state === "ready" && existingWin && !existingWin.closed) {
      if (opts?.open) {
        await openInLauncherApp(appId, opts.open);
      }
      existingWin.focus();
      state[appId] = { ...state[appId], windowOpen: true };
      emit();
      startWebKeepAlive(appId);
      return { opened: true, focused: true, created: false, mode: "browser_popup" };
    }

    // Open named popup synchronously inside the click gesture so popup blockers allow it
    let popup = existingWin && !existingWin.closed ? existingWin : null;
    let created = false;
    if (!popup) {
      popup = window.open("", winName, "popup=yes,width=1280,height=840");
      created = Boolean(popup);
      if (popup) {
        externalWindows.set(appId, popup);
        writeSplashDocument(popup, appId);
      }
    }

    const entry = opts?.restart
      ? await restartLauncherAppAction(appId)
      : await startLauncherAppAction(appId, { open: opts?.open, retry: opts?.retry });

    if (entry.error || entry.status?.state !== "ready" || !entry.handoff) {
      if (created && popup && !popup.closed) {
        try {
          popup.close();
        } catch {
          // ignore
        }
        externalWindows.delete(appId);
      }
      state[appId] = { ...state[appId], windowOpen: false };
      emit();
      requestOpenLauncherApp({ appId, showCard: true });
      return { opened: false, focused: false, created: false, mode: "card_fallback" };
    }

    if (!popup || popup.closed) {
      // Popup was blocked; fall back to compact card with explicit "Open external window" button
      requestOpenLauncherApp({ appId, showCard: true });
      return { opened: false, focused: false, created: false, mode: "card_fallback" };
    }

    // Submit single-use ticket via POST /devspace/bootstrap -> 303 / (zero tokens in URL or history)
    submitBootstrapForm(entry.handoff.origin, winName, entry.handoff.ticket, opts?.open ?? entry.lastOpen);
    popup.focus();
    state[appId] = { ...state[appId], windowOpen: true };
    emit();
    startWebKeepAlive(appId);
    return { opened: true, focused: true, created, mode: "browser_popup" };
  })();

  inFlightLaunches.set(appId, run);
  return run.finally(() => {
    inFlightLaunches.delete(appId);
  });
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

/** Request the desktop shell to open/focus a launcher app, optionally with a deep link or logs/status card. */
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
