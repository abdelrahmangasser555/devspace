import {
  launcherAppName,
  SPLASH_COLOR_KEYS,
  SPLASH_COOKIE,
  SPLASH_TURBINE_SVG,
  splashDocument,
  splashStageText,
  splashTips,
  type LauncherAppId,
  type SplashPreferences,
  type SplashStage,
} from "@devspace/contracts";
import { runningInTauri } from "./runtime.js";

export const LAUNCH_TIMEOUT_MS = 45_000;

type Session = {
  appId: LauncherAppId;
  stage: SplashStage;
  popup: Window | null;
  origin: string | null;
  timeout: number;
  navTimer: number | null;
  doneTimer: number | null;
  tipTimer: number | null;
  dock: HTMLElement | null;
  unsubscribe: (() => void) | null;
  retry: () => void;
  onTimeout: () => void;
  failed: boolean;
  prefs: SplashPreferences;
  nativeQueue: Promise<unknown>;
};

const sessions = new Map<LauncherAppId, Session>();
let bound = false;

export function readSplashPreferences(): SplashPreferences {
  const root = document.documentElement;
  const colors: Record<string, string> = {};
  for (const key of SPLASH_COLOR_KEYS) {
    const value = root.style.getPropertyValue(key).trim();
    if (value) colors[key] = value;
  }
  const media = (q: string) => typeof window.matchMedia === "function" && window.matchMedia(q).matches;
  return {
    theme: root.getAttribute("data-theme") || "gaming",
    reducedMotion: root.getAttribute("data-reduced-motion") === "true" || media("(prefers-reduced-motion: reduce)"),
    highContrast:
      root.getAttribute("data-contrast") === "high" ||
      media("(prefers-contrast: more)") ||
      media("(forced-colors: active)"),
    largeText: root.getAttribute("data-text-scale") === "large",
    colors,
  };
}

const DOCK_CSS = [
  ".ds-dock-launch{position:absolute;left:0;top:0;width:100%;height:100%;border-radius:13px;z-index:3;display:grid;place-items:center;pointer-events:none;background:var(--ds-bg,#06070a);border:1px solid var(--ds-accent,#ff1e3c);color:var(--ds-text,#f2f4f8);opacity:1;transition:opacity 300ms ease;overflow:visible}",
  ".ds-dock-launch .ds-ls-turbine{position:relative;width:82%;height:82%;margin:0}.ds-dock-launch .ds-ls-layer{position:absolute;inset:0}.ds-dock-launch svg{display:block;width:100%;height:100%}",
  ".ds-dock-launch .ds-ls-rotor{animation:ds-dock-launch-spin 3.6s linear infinite}.ds-dock-launch .ds-ls-orbit{animation:ds-dock-launch-spin 8s linear infinite reverse}",
  ".ds-dock-launch .ds-ls-static{opacity:.45}.ds-dock-launch .ds-ls-hub{position:absolute;inset:32%;display:grid;place-items:center;border-radius:50%;background:var(--ds-bg,#06070a);border:1px solid var(--ds-line-strong);font:700 10px var(--ds-font-display,sans-serif);color:var(--ds-text)}",
  ".ds-dock-launch-label{position:absolute;bottom:calc(100% + 12px);left:50%;transform:translateX(-50%);white-space:nowrap;padding:6px 10px;border-radius:6px;background:var(--ds-bg,#06070a);border:1px solid var(--ds-line-strong,rgba(255,255,255,.18));color:var(--ds-text,#f2f4f8);font:500 11px var(--ds-font-mono,monospace);pointer-events:none}",
  ".ds-dock-launch[data-leaving=true]{opacity:0}",
  ".ds-dock-launch[data-stage=error] .ds-ls-layer{animation-play-state:paused}.ds-dock-launch[data-stage=error] .ds-ls-hub-mark{color:var(--ds-danger,#ff1e3c)}",
  ".ds-dock-slot:has(.ds-dock-launch) .ds-dock-tip{visibility:hidden}",
  ".ds-dock-slot:has(> .ds-dock-launch) .ds-dock-logo{opacity:0}",
  "[data-contrast=high] .ds-dock-launch,[data-contrast=high] .ds-dock-launch-label{border:2px solid var(--ds-text);color:var(--ds-text);background:var(--ds-bg)}",
  "[data-text-scale=large] .ds-dock-launch-label{font-size:14.5px}",
  "@media(forced-colors:active),(prefers-contrast:more){.ds-dock-launch,.ds-dock-launch-label{border-width:2px}}",
  "@keyframes ds-dock-launch-spin{to{transform:rotate(360deg)}}",
  "[data-reduced-motion=true] .ds-dock-launch *,[data-reduced-motion=true] .ds-dock-launch{animation:none!important;transition:none!important}",
  "@media(prefers-reduced-motion:reduce){.ds-dock-launch,.ds-dock-launch *{animation:none!important;transition:none!important}}",
].join("\n");

function ensureDockStyle(): void {
  if (document.getElementById("ds-dock-launch-style")) return;
  const style = document.createElement("style");
  style.id = "ds-dock-launch-style";
  style.textContent = DOCK_CSS;
  document.head.appendChild(style);
}

function dockSvg(appId: LauncherAppId): string {
  return SPLASH_TURBINE_SVG
    .replace(/ds-ls-blade/g, "ds-dock-launch-blade-" + appId)
    .replace("MARK", appId === "g3-code" ? "G3" : "DS");
}

function splashDoc(s: Session): Document | null {
  try {
    const win = s.popup;
    if (!win || win.closed) return null;
    const d = win.document;
    return d.documentElement.getAttribute("data-launch-app") === s.appId && d.querySelector(".ds-ls-screen") ? d : null;
  } catch {
    return null;
  }
}

function nativeUpdate(s: Session, action: "show" | "update" | "close", message?: string): void {
  if (!runningInTauri()) return;
  const input = {
    appId: s.appId,
    action,
    stage: s.stage,
    message: message ?? splashStageText(s.stage),
    preferences: s.prefs,
  };
  s.nativeQueue = s.nativeQueue
    .then(async () => {
      if (action !== "show" && sessions.get(s.appId) !== s && action !== "close") return;
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("launcher_splash_window", { input });
    })
    .catch(() => undefined);
}

function render(s: Session, message?: string): void {
  const text = message ?? splashStageText(s.stage);
  const d = splashDoc(s);
  if (d) {
    const root = d.documentElement;
    root.setAttribute("data-stage", s.stage);
    const status = d.querySelector(".ds-ls-status");
    if (status) {
      status.textContent = text;
      status.setAttribute("role", s.stage === "error" ? "alert" : "status");
    }
    const bar = d.querySelector("[role=progressbar]");
    const values: Record<SplashStage, number> = { starting: 20, "signing-in": 55, loading: 82, ready: 100, error: 20 };
    if (bar) bar.setAttribute("aria-valuenow", String(values[s.stage]));
    d.title = (s.stage === "error" ? "Could not open " : "Starting ") + launcherAppName(s.appId) + " - DevSpace";
  }
  if (s.dock) {
    s.dock.setAttribute("data-stage", s.stage);
    const label = s.dock.querySelector(".ds-dock-launch-label");
    if (label) {
      label.textContent =
        launcherAppName(s.appId) + " · " + (s.stage === "error" ? "Could not open. Retry in the app window" : text);
    }
  }
  nativeUpdate(s, "update", text);
}

function clearTimers(s: Session): void {
  window.clearTimeout(s.timeout);
  if (s.navTimer !== null) window.clearInterval(s.navTimer);
  if (s.tipTimer !== null) window.clearInterval(s.tipTimer);
  if (s.doneTimer !== null) window.clearTimeout(s.doneTimer);
  s.navTimer = null;
  s.tipTimer = null;
  s.doneTimer = null;
  s.unsubscribe?.();
  s.unsubscribe = null;
}

export function clearLaunchUi(appId: LauncherAppId, closeNative = true): void {
  const s = sessions.get(appId);
  if (!s) return;
  clearTimers(s);
  s.dock?.remove();
  s.dock = null;
  if (closeNative) nativeUpdate(s, "close");
  sessions.delete(appId);
}

export function launchTimedOut(appId: LauncherAppId): boolean {
  return sessions.get(appId)?.failed ?? false;
}

export function failLaunchUi(appId: LauncherAppId, kind: string | null, detail?: string | null): boolean {
  const s = sessions.get(appId);
  if (!s) return false;
  clearTimers(s);
  s.failed = true;
  s.stage = "error";
  const name = launcherAppName(appId);
  let text = name + " could not be opened. Please try again.";
  if (kind === "timeout" || kind === "unready") text = name + " is taking longer than expected to open. Please try again.";
  else if (kind === "crashed") text = name + " stopped unexpectedly. Retry to start it again.";
  else if (kind === "sign_in_required") text = "Your session has ended. Sign in to Dev Box, then try again.";
  else if (kind === "rate_limited") text = "Too many launch attempts. Wait a moment, then try again.";
  else if (kind === "not_installed") text = detail || name + " is not installed.";
  else if (kind === "handoff_expired") text = "The sign-in request expired. Retry to sign in again.";
  render(s, text);
  // Keep the error visible with a retry action; no background polling remains.
  if (s.dock) {
    const mark = s.dock.querySelector(".ds-ls-hub-mark");
    if (mark) mark.textContent = "!";
  }
  return splashDoc(s) !== null || (runningInTauri() && !s.popup);
}

export function setLaunchStage(appId: LauncherAppId, stage: SplashStage): void {
  const s = sessions.get(appId);
  if (!s || s.failed) return;
  if (s.stage === stage) return;
  const order: SplashStage[] = ["starting", "signing-in", "loading", "ready"];
  if (stage !== "error" && order.indexOf(stage) < order.indexOf(s.stage)) return;
  if (stage !== "error" && s.stage === "error") return;
  s.stage = stage;
  render(s);
}

function finish(appId: LauncherAppId): void {
  const s = sessions.get(appId);
  if (!s || s.failed) return;
  if (s.stage === "ready") return;
  setLaunchStage(appId, "ready");
  clearTimers(s);
  s.dock?.setAttribute("data-leaving", "true");
  const reduced = s.prefs.reducedMotion;
  s.doneTimer = window.setTimeout(() => {
    if (sessions.get(appId) === s) clearLaunchUi(appId, false);
  }, reduced ? 0 : 340);
}

function bindMessages(): void {
  if (bound) return;
  bound = true;
  window.addEventListener("message", (event: MessageEvent) => {
    const data = event.data as { type?: unknown; appId?: unknown } | null;
    if (!data || typeof data !== "object") return;
    if (data.appId !== "g3-code" && data.appId !== "openbot") return;
    const s = sessions.get(data.appId);
    if (!s || !s.popup || event.source !== s.popup || event.origin !== s.origin) return;
    if (data.type === "devspace:launch-ready") finish(s.appId);
    else if (data.type === "devspace:launch-error") {
      failLaunchUi(s.appId, "timeout");
    }
  });
  document.addEventListener("visibilitychange", () => {
    for (const s of sessions.values()) {
      const d = splashDoc(s);
      if (d) d.documentElement.setAttribute("data-paused", String(d.hidden));
    }
  });
}

export function beginLaunchUi(
  appId: LauncherAppId,
  popup: Window | null,
  handlers: { retry: () => void; onTimeout: () => void },
): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  bindMessages();
  const previous = sessions.get(appId);
  if (previous) clearLaunchUi(appId, false);
  const prefs = readSplashPreferences();
  const s: Session = {
    appId,
    stage: "starting",
    popup,
    origin: null,
    timeout: 0,
    navTimer: null,
    doneTimer: null,
    tipTimer: null,
    dock: null,
    unsubscribe: null,
    retry: handlers.retry,
    onTimeout: handlers.onTimeout,
    failed: false,
    prefs,
    nativeQueue: previous?.nativeQueue ?? Promise.resolve(),
  };
  sessions.set(appId, s);

  if (popup) {
    try {
      popup.document.open();
      popup.document.write(splashDocument(appId, prefs));
      popup.document.close();
      const d = popup.document;
      d.querySelector(".ds-ls-retry")?.addEventListener("click", () => {
        if (sessions.get(appId) === s && s.failed) s.retry();
      });
      d.querySelector(".ds-ls-close")?.addEventListener("click", () => {
        clearLaunchUi(appId);
        try { popup.close(); } catch { /* already closed */ }
      });
      d.addEventListener("visibilitychange", () => {
        d.documentElement.setAttribute("data-paused", String(d.hidden));
      });
    } catch {
      // The existing window may already be on another origin.
    }
  } else {
    nativeUpdate(s, "show");
  }

  ensureDockStyle();
  const button = document.querySelector<HTMLElement>('button[data-dock-app="' + appId + '"]');
  if (button) {
    const dock = document.createElement("span");
    dock.className = "ds-dock-launch";
    dock.setAttribute("data-stage", "starting");
    dock.innerHTML = dockSvg(appId);
    const label = document.createElement("span");
    label.className = "ds-dock-launch-label";
    label.setAttribute("role", "status");
    label.setAttribute("aria-live", "polite");
    dock.appendChild(label);
    dock.querySelector(".ds-ls-turbine")?.setAttribute("aria-hidden", "true");
    button.appendChild(dock);
    s.dock = dock;
  }
  render(s);

  try {
    if (!runningInTauri()) {
      document.cookie =
        SPLASH_COOKIE + "=" + encodeURIComponent(JSON.stringify(prefs)) +
        "; Path=/; SameSite=Lax" + (location.protocol === "https:" ? "; Secure" : "");
    }
  } catch {
    // Appearance preferences are optional.
  }

  s.timeout = window.setTimeout(() => {
    if (sessions.get(appId) !== s) return;
    s.failed = true;
    failLaunchUi(appId, "timeout");
    s.onTimeout();
  }, LAUNCH_TIMEOUT_MS);

  const tips = splashTips(appId);
  let tip = 0;
  s.tipTimer = window.setInterval(() => {
    const d = splashDoc(s);
    if (!d) return;
    tip = (tip + 1) % tips.length;
    const el = d.querySelector<HTMLElement>(".ds-ls-tip span");
    if (!el) return;
    if (prefs.reducedMotion || typeof el.animate !== "function") {
      el.textContent = tips[tip]!;
      return;
    }
    el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150 }).onfinish = () => {
      if (sessions.get(appId) !== s) return;
      el.textContent = tips[tip]!;
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180 });
    };
  }, 6000);
}

export function watchLaunchNavigation(
  appId: LauncherAppId,
  origin: string,
  subscribe: (onState: (state: string, error: string | null) => void) => () => void,
): void {
  const s = sessions.get(appId);
  if (!s || s.failed) return;
  try {
    s.origin = new URL(origin).origin;
  } catch {
    return;
  }
  setLaunchStage(appId, "signing-in");
  s.unsubscribe = subscribe((state, error) => {
    if (sessions.get(appId) !== s) return;
    if (state === "crashed" || state === "unhealthy") {
      failLaunchUi(appId, "crashed", error);
    } else if (state === "stopped") {
      clearLaunchUi(appId);
    }
  });
  if (!s.popup) return;
  s.navTimer = window.setInterval(() => {
    const win = s.popup;
    if (!win || win.closed) {
      clearLaunchUi(appId);
      return;
    }
    let navigated = false;
    try {
      void win.location.href;
    } catch {
      navigated = true;
    }
    if (navigated) {
      setLaunchStage(appId, "loading");
      if (s.navTimer !== null) window.clearInterval(s.navTimer);
      // The destination readiness message or the launch timeout finishes the session.
    }
  }, 80);
}

export function nativeLaunchQueue(appId: LauncherAppId): Promise<unknown> {
  return sessions.get(appId)?.nativeQueue ?? Promise.resolve();
}

export function finishNativeLaunch(appId: LauncherAppId): void {
  const s = sessions.get(appId);
  if (!s) return;
  setLaunchStage(appId, "loading");
  // The native app window creates its own overlay and fades into the workspace.
  if (s.doneTimer !== null) window.clearTimeout(s.doneTimer);
  s.doneTimer = window.setTimeout(() => finish(appId), 1200);
}

let nextSessionId = 1;
const sessionIds = new WeakMap<Session, number>();

/** Identifies the active attempt. A stopped, replaced, or failed attempt cannot hand off. */
export function launchSessionId(appId: LauncherAppId): number | null {
  const s = sessions.get(appId);
  if (!s || s.failed) return null;
  let id = sessionIds.get(s);
  if (id === undefined) {
    id = nextSessionId++;
    sessionIds.set(s, id);
  }
  return id;
}

export function retryLaunchFromSplash(appId: LauncherAppId): void {
  const s = sessions.get(appId);
  if (s?.failed) s.retry();
}
