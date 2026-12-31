import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { DevsistLogo, G3CodeLogo, playHaptic } from "@devspace/ui";
import { launcherAppName, type LauncherAppId } from "@devspace/contracts";
import {
  assertSafeEmbedUrl,
  getLauncherSnapshot,
  launcherClient,
  refreshLauncherApp,
  restartLauncherAppAction,
  startLauncherAppAction,
  stopLauncherAppAction,
  subscribeLauncherStore,
  touchLauncherAppAction,
} from "./launcher-bridge.js";
import "./launcher-app.css";

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function stateLabel(state: string): string {
  if (state === "ready") return "Running";
  if (state === "starting") return "Starting…";
  if (state === "stopping") return "Stopping…";
  if (state === "unhealthy") return "Unhealthy";
  if (state === "crashed") return "Crashed";
  return "Stopped";
}

export function LauncherAppWindow(props: {
  appId: LauncherAppId;
  initialShowLogs?: boolean;
  onClose: () => void;
}) {
  const { appId, onClose } = props;
  const snapshot = useSyncExternalStore(subscribeLauncherStore, getLauncherSnapshot, getLauncherSnapshot);
  const entry = snapshot[appId];
  const status = entry.status;
  const state = status?.state ?? "stopped";
  const name = launcherAppName(appId);

  const [logsOpen, setLogsOpen] = useState(Boolean(props.initialShowLogs));
  const [logs, setLogs] = useState<string[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [splashStep, setSplashStep] = useState(1);
  const [busyAction, setBusyAction] = useState<"restart" | "stop" | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const startedOnceRef = useRef(false);

  // Sync logs drawer if caller toggled it from context menu
  useEffect(() => {
    if (props.initialShowLogs) setLogsOpen(true);
  }, [props.initialShowLogs]);

  // Auto-start when opened if stopped (single-instance deduplicated in launcher-bridge)
  useEffect(() => {
    if (startedOnceRef.current) return;
    startedOnceRef.current = true;
    if (!status || status.state === "stopped") {
      void startLauncherAppAction(appId);
    } else if (status.state === "ready" && !entry.handoff) {
      // Already running from an earlier session: fetch a fresh short-lived handoff
      void startLauncherAppAction(appId);
    }
  }, [appId, status, entry.handoff]);

  // Progress steps animation while starting
  useEffect(() => {
    if (state !== "starting") {
      setSplashStep(1);
      return;
    }
    setSplashStep(1);
    const t1 = window.setTimeout(() => setSplashStep(2), 350);
    const t2 = window.setTimeout(() => setSplashStep(3), 900);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [state]);

  // Keep-alive touch while window is focused & visible (paused when hidden or unmounted)
  useEffect(() => {
    if (state !== "ready") return;
    const interval = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void touchLauncherAppAction(appId);
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [appId, state]);

  const loadLogs = useCallback(async () => {
    setLogsLoading(true);
    try {
      const res = await launcherClient().getLauncherLogs(appId, 120);
      setLogs(res.lines);
    } catch {
      setLogs(["Unable to load logs right now."]);
    } finally {
      setLogsLoading(false);
    }
  }, [appId]);

  useEffect(() => {
    if (logsOpen) void loadLogs();
  }, [logsOpen, loadLogs]);

  const safeEmbedUrl = state === "ready" ? assertSafeEmbedUrl(entry.handoff?.embedUrl ?? status?.embedUrl) : null;
  const openBadge =
    entry.lastOpen?.kind === "chat"
      ? `Chat: ${entry.lastOpen.chatId}`
      : entry.lastOpen?.path
        ? entry.lastOpen.path
        : null;

  const errorCode = entry.error?.code ?? (state === "crashed" ? "crashed" : state === "unhealthy" ? "unready" : null);

  async function handleRestart() {
    setBusyAction("restart");
    playHaptic("click");
    try {
      await restartLauncherAppAction(appId);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleStop() {
    setBusyAction("stop");
    playHaptic("toggleOff");
    try {
      await stopLauncherAppAction(appId);
    } finally {
      setBusyAction(null);
    }
  }

  const logo = appId === "g3-code" ? <G3CodeLogo size={38} /> : <DevsistLogo size={38} />;

  return (
    <div className="ds-ln" data-launcher-window={appId} data-launcher-state={state}>
      <div className="ds-ln-chrome">
        <div className="ds-ln-chrome-left">
          <span className={`ds-ln-state is-${state}`} data-testid="launcher-state-pill">
            <span className="ds-ln-state-dot" aria-hidden="true" />
            {stateLabel(state)}
          </span>
          {status?.version ? <span className="ds-ln-meta-pill">{/^\d/.test(status.version) ? `v${status.version}` : status.version}</span> : null}
          {status?.port ? <span className="ds-ln-meta-pill">:{status.port}</span> : null}
          {status?.rssBytes ? <span className="ds-ln-meta-pill">{formatBytes(status.rssBytes)}</span> : null}
          {openBadge ? (
            <span className="ds-ln-meta-pill" data-testid="launcher-open-target" title={openBadge}>
              {openBadge}
            </span>
          ) : null}
        </div>
        <div className="ds-ln-chrome-right">
          <button
            type="button"
            className={`ds-ln-btn ${logsOpen ? "is-active" : ""}`}
            onClick={() => setLogsOpen((v) => !v)}
            aria-expanded={logsOpen}
          >
            {logsOpen ? "Hide logs" : "Logs"}
          </button>
          <button
            type="button"
            className="ds-ln-btn"
            disabled={busyAction !== null || state === "starting" || state === "stopping"}
            onClick={() => void handleRestart()}
          >
            {busyAction === "restart" ? "Restarting…" : "Restart"}
          </button>
          <button
            type="button"
            className="ds-ln-btn is-danger"
            disabled={busyAction !== null || state === "stopped" || state === "stopping"}
            onClick={() => void handleStop()}
          >
            {busyAction === "stop" ? "Stopping…" : "Stop"}
          </button>
          <button
            type="button"
            className="ds-ln-btn"
            title="Minimise window (keeps app running in background)"
            onClick={() => {
              playHaptic("windowClose");
              onClose();
            }}
          >
            Minimise
          </button>
        </div>
      </div>

      <div className="ds-ln-workspace">
        {state === "ready" && safeEmbedUrl ? (
          <iframe
            ref={iframeRef}
            className="ds-ln-iframe"
            src={safeEmbedUrl}
            title={`${name} workspace`}
            data-testid="launcher-embed-iframe"
            sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-downloads allow-modals"
            onLoad={() => {
              // Pass short-lived handoff header strictly to the verified app origin (never in URL)
              const handoff = entry.handoff;
              if (handoff && iframeRef.current?.contentWindow) {
                try {
                  iframeRef.current.contentWindow.postMessage(
                    { type: "devspace:handoff", header: handoff.header, expiresAt: handoff.expiresAt },
                    handoff.origin,
                  );
                } catch {
                  // Cross-origin or fixture ignore
                }
              }
            }}
          />
        ) : state === "starting" || state === "stopping" ? (
          <div className="ds-ln-splash" role="status" aria-live="polite" data-testid="launcher-splash">
            <div className="ds-ln-splash-logo">{logo}</div>
            <h2 className="ds-ln-splash-title">
              {state === "stopping" ? `Stopping ${name}…` : `Starting ${name}…`}
            </h2>
            <p className="ds-ln-splash-sub">
              {state === "stopping"
                ? "Shutting down your private instance cleanly so it uses no memory while idle."
                : `Preparing your private ${name} runtime and verifying health before opening the window.`}
            </p>
            <div className="ds-ln-progress" aria-hidden="true">
              <div
                className="ds-ln-progress-bar"
                style={{ width: state === "stopping" ? "75%" : splashStep === 1 ? "32%" : splashStep === 2 ? "68%" : "90%" }}
              />
            </div>
            {state === "starting" ? (
              <ul className="ds-ln-steps">
                <li className={`ds-ln-step ${splashStep >= 1 ? "is-done" : ""}`}>
                  <span className="ds-ln-step-dot" aria-hidden="true" />
                  Allocating per-user workspace &amp; skills
                </li>
                <li className={`ds-ln-step ${splashStep >= 2 ? "is-done" : "is-current"}`}>
                  <span className="ds-ln-step-dot" aria-hidden="true" />
                  Launching {name} service
                </li>
                <li className={`ds-ln-step ${splashStep >= 3 ? "is-current" : ""}`}>
                  <span className="ds-ln-step-dot" aria-hidden="true" />
                  Waiting for readiness probe
                </li>
              </ul>
            ) : null}
            {state === "starting" ? (
              <div className="ds-ln-card-actions">
                <button type="button" className="ds-ln-btn" onClick={() => void handleStop()}>
                  Cancel
                </button>
              </div>
            ) : null}
          </div>
        ) : errorCode === "crashed" || state === "crashed" ? (
          <div className="ds-ln-card" role="alert" data-testid="launcher-error-crashed">
            <div className="ds-ln-splash-logo">{logo}</div>
            <h2 className="ds-ln-splash-title">{name} stopped unexpectedly</h2>
            <p className="ds-ln-splash-sub">
              The background process exited{status?.restartCount ? ` after ${status.restartCount} restart attempts` : ""}.
              Your files in <code>/workspaces</code> are safe.
            </p>
            {status?.lastError || entry.error?.message ? (
              <div className="ds-ln-error-detail">{status?.lastError ?? entry.error?.message}</div>
            ) : null}
            <div className="ds-ln-card-actions">
              <button
                type="button"
                className="ds-ln-btn is-primary"
                onClick={() => void startLauncherAppAction(appId, { retry: true })}
              >
                Retry
              </button>
              <button type="button" className="ds-ln-btn" onClick={() => setLogsOpen(true)}>
                View logs
              </button>
            </div>
          </div>
        ) : errorCode === "sign_in_required" ? (
          <div className="ds-ln-card" role="alert" data-testid="launcher-error-signin">
            <div className="ds-ln-splash-logo">{logo}</div>
            <h2 className="ds-ln-splash-title">Sign-in required</h2>
            <p className="ds-ln-splash-sub">
              Your DevSpace session expired or needs refreshing before {name} can issue a handoff ticket.
            </p>
            <div className="ds-ln-card-actions">
              <button type="button" className="ds-ln-btn is-primary" onClick={() => void startLauncherAppAction(appId, { retry: true })}>
                Try again
              </button>
            </div>
          </div>
        ) : errorCode === "rate_limited" ? (
          <div className="ds-ln-card" role="alert" data-testid="launcher-error-ratelimit">
            <div className="ds-ln-splash-logo">{logo}</div>
            <h2 className="ds-ln-splash-title">Too many launch requests</h2>
            <p className="ds-ln-splash-sub">
              Please wait a few seconds before launching {name} again.
            </p>
            <div className="ds-ln-card-actions">
              <button type="button" className="ds-ln-btn is-primary" onClick={() => void startLauncherAppAction(appId)}>
                Try again
              </button>
            </div>
          </div>
        ) : errorCode === "unready" || state === "unhealthy" ? (
          <div className="ds-ln-card" role="alert" data-testid="launcher-error-unready">
            <div className="ds-ln-splash-logo">{logo}</div>
            <h2 className="ds-ln-splash-title">{name} is not ready yet</h2>
            <p className="ds-ln-splash-sub">
              The health probe has not responded yet. You can check again or restart the instance.
            </p>
            <div className="ds-ln-card-actions">
              <button type="button" className="ds-ln-btn is-primary" onClick={() => void refreshLauncherApp(appId)}>
                Check status
              </button>
              <button type="button" className="ds-ln-btn" onClick={() => void handleRestart()}>
                Restart
              </button>
              <button type="button" className="ds-ln-btn" onClick={() => setLogsOpen(true)}>
                View logs
              </button>
            </div>
          </div>
        ) : (
          <div className="ds-ln-card" data-testid="launcher-stopped-card">
            <div className="ds-ln-splash-logo">{logo}</div>
            <h2 className="ds-ln-splash-title">{name} is stopped</h2>
            <p className="ds-ln-splash-sub">
              No background process is running, so it uses 0 B of memory. Start it whenever you are ready.
            </p>
            <div className="ds-ln-card-actions">
              <button
                type="button"
                className="ds-ln-btn is-primary"
                onClick={() => void startLauncherAppAction(appId)}
              >
                Start {name}
              </button>
            </div>
          </div>
        )}

        {logsOpen ? (
          <section className="ds-ln-logs" aria-label={`${name} logs`} data-testid="launcher-logs-drawer">
            <div className="ds-ln-logs-head">
              <span className="ds-ln-logs-title">{name} logs (redacted tail)</span>
              <div className="ds-ln-chrome-right">
                <button type="button" className="ds-ln-btn" onClick={() => void loadLogs()} disabled={logsLoading}>
                  {logsLoading ? "Refreshing…" : "Refresh"}
                </button>
                <button type="button" className="ds-ln-btn" onClick={() => setLogsOpen(false)}>
                  Close logs
                </button>
              </div>
            </div>
            <pre className="ds-ln-logs-pre">
              {logs.length ? logs.join("\n") : logsLoading ? "Loading logs…" : "No log lines recorded yet."}
            </pre>
          </section>
        ) : null}
      </div>
    </div>
  );
}
