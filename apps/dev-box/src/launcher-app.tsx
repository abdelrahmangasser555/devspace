import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { DevsistLogo, G3CodeLogo, playHaptic } from "@devspace/ui";
import { launcherAppName, type LauncherAppId } from "@devspace/contracts";
import {
  getLauncherSnapshot,
  getNativeAppPath,
  launcherClient,
  openExternalLauncherWindow,
  refreshLauncherApp,
  setNativeAppPath,
  stopLauncherAppAction,
  subscribeLauncherStore,
} from "./launcher-bridge.js";
import "./launcher-app.css";

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function stateLabel(state: string, installed: boolean): string {
  if (!installed) return "Not installed";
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
  const installed = status?.installed !== false && entry.error?.code !== "not_installed";
  const name = launcherAppName(appId);

  const [logsOpen, setLogsOpen] = useState(Boolean(props.initialShowLogs));
  const [logs, setLogs] = useState<string[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<"open" | "restart" | "stop" | "check" | null>(null);
  const [nativePath, setNativePath] = useState(() => getNativeAppPath(appId));
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (props.initialShowLogs) setLogsOpen(true);
  }, [props.initialShowLogs]);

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

  const openBadge =
    entry.lastOpen?.kind === "chat"
      ? `Chat: ${entry.lastOpen.chatId}`
      : entry.lastOpen?.path
        ? entry.lastOpen.path
        : null;

  const errorCode = !installed
    ? "not_installed"
    : (entry.error?.code ?? (state === "crashed" ? "crashed" : state === "unhealthy" ? "unready" : null));

  const envDirVar = appId === "g3-code" ? "DEVSPACE_G3_CODE_DIR" : "DEVSPACE_DEVSIST_DIR";
  const envBinVar = appId === "g3-code" ? "DEVSPACE_G3_CODE_BIN" : "DEVSPACE_DEVSIST_BIN";
  const defaultSibling = appId === "g3-code" ? "../t3code" : "../openbot";

  async function handleOpenExternal(retry = false) {
    setBusyAction("open");
    playHaptic("windowOpen");
    try {
      const result = await openExternalLauncherWindow(appId, { retry });
      if (result.opened) onClose();
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRestart() {
    setBusyAction("restart");
    playHaptic("click");
    try {
      const result = await openExternalLauncherWindow(appId, { restart: true });
      if (result.opened) onClose();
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

  async function handleCheckAgain() {
    setBusyAction("check");
    playHaptic("click");
    try {
      await refreshLauncherApp(appId);
    } finally {
      setBusyAction(null);
    }
  }

  function handleSaveNativePath(event: React.FormEvent) {
    event.preventDefault();
    setNativeAppPath(appId, nativePath);
    setSavedNotice(nativePath.trim() ? "Saved local native app path." : "Cleared local native app path.");
    playHaptic("click");
    window.setTimeout(() => setSavedNotice(null), 3000);
  }

  return (
    <div
      className="ds-ln ds-ln-compact"
      data-launcher-window={appId}
      data-launcher-state={!installed ? "not_installed" : state}
    >
      <div className="ds-ln-chrome">
        <div className="ds-ln-chrome-left">
          <span className="ds-ln-brand-icon" aria-hidden="true">
            {appId === "g3-code" ? <G3CodeLogo size={24} /> : <DevsistLogo size={24} />}
          </span>
          <span className={`ds-ln-state is-${!installed ? "crashed" : state}`} data-testid="launcher-state-pill">
            <span className="ds-ln-state-dot" aria-hidden="true" />
            {stateLabel(state, installed)}
          </span>
          {status?.version ? (
            <span className="ds-ln-meta-pill">{/^\d/.test(status.version) ? `v${status.version}` : status.version}</span>
          ) : null}
          {status?.pid ? <span className="ds-ln-meta-pill">PID {status.pid}</span> : null}
          {status?.rssBytes ? <span className="ds-ln-meta-pill">{formatBytes(status.rssBytes)}</span> : null}
          {openBadge ? (
            <span className="ds-ln-meta-pill" title={openBadge} data-testid="launcher-open-target">
              {openBadge}
            </span>
          ) : null}
        </div>
        <div className="ds-ln-chrome-right">
          {installed ? (
            <button
              type="button"
              className="ds-ln-btn is-primary"
              disabled={busyAction !== null}
              onClick={() => void handleOpenExternal(state === "crashed")}
            >
              {entry.windowOpen && state === "ready" ? "Focus external window" : `Open ${name} window`}
            </button>
          ) : null}
          <button
            type="button"
            className="ds-ln-btn"
            disabled={!installed || busyAction !== null || state === "stopped" || state === "stopping"}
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
            aria-expanded={logsOpen}
            onClick={() => {
              playHaptic("click");
              setLogsOpen((v) => !v);
            }}
          >
            {logsOpen ? "Hide logs" : "Logs"}
          </button>
          <button type="button" className="ds-ln-btn" onClick={onClose}>
            Close card
          </button>
        </div>
      </div>

      <div className="ds-ln-body">
        {!installed || errorCode === "not_installed" ? (
          <div className="ds-ln-card ds-ln-setup" role="alert" data-testid="launcher-not-installed">
            <div className="ds-ln-card-icon" aria-hidden="true">
              {appId === "g3-code" ? <G3CodeLogo size={46} /> : <DevsistLogo size={46} />}
            </div>
            <h2 className="ds-ln-card-title">{name} isn&apos;t installed — set path</h2>
            <p className="ds-ln-card-copy">
              {status?.installHint ??
                `DevSpace looks for ${name} at ${defaultSibling} next to the DevSpace repo. Clone it there, or set ${envDirVar} / ${envBinVar} in your environment.`}
            </p>
            <form className="ds-ln-path-form" onSubmit={handleSaveNativePath}>
              <label className="ds-ln-path-label" htmlFor={`native-path-${appId}`}>
                Optional local native desktop binary (used by Dev Box desktop):
              </label>
              <div className="ds-ln-path-row">
                <input
                  id={`native-path-${appId}`}
                  type="text"
                  className="ds-ln-path-input"
                  value={nativePath}
                  onChange={(e) => setNativePath(e.target.value)}
                  placeholder={appId === "g3-code" ? "/Applications/G3 Code.app/Contents/MacOS/G3 Code" : "/Applications/Devsist.app/Contents/MacOS/Devsist"}
                />
                <button type="submit" className="ds-ln-btn is-primary">
                  Save path
                </button>
                <button
                  type="button"
                  className="ds-ln-btn"
                  disabled={busyAction !== null}
                  onClick={() => void handleCheckAgain()}
                >
                  {busyAction === "check" ? "Checking…" : "Check again"}
                </button>
              </div>
              {savedNotice ? <p className="ds-ln-saved-note">{savedNotice}</p> : null}
            </form>
          </div>
        ) : errorCode ? (
          <div className="ds-ln-card ds-ln-error" role="alert" data-testid="launcher-error-card">
            <div className="ds-ln-card-icon" aria-hidden="true">
              {appId === "g3-code" ? <G3CodeLogo size={44} /> : <DevsistLogo size={44} />}
            </div>
            <h2 className="ds-ln-card-title">
              {errorCode === "crashed"
                ? `${name} stopped unexpectedly`
                : errorCode === "rate_limited"
                  ? "Too many start requests"
                  : errorCode === "sign_in_required"
                    ? "Sign in required"
                    : `${name} is not ready`}
            </h2>
            <p className="ds-ln-card-copy">
              {entry.error?.message ?? status?.lastError ?? `${name} could not be reached. Retry to launch a fresh external window.`}
            </p>
            <div className="ds-ln-card-actions">
              <button
                type="button"
                className="ds-ln-btn is-primary"
                disabled={busyAction !== null}
                onClick={() => void handleOpenExternal(true)}
              >
                Retry
              </button>
              <button
                type="button"
                className="ds-ln-btn"
                onClick={() => setLogsOpen(true)}
              >
                View logs
              </button>
            </div>
          </div>
        ) : (
          <div className="ds-ln-card ds-ln-external-summary" data-testid="launcher-external-card">
            <div className="ds-ln-card-icon" aria-hidden="true">
              {appId === "g3-code" ? <G3CodeLogo size={44} /> : <DevsistLogo size={44} />}
            </div>
            <h2 className="ds-ln-card-title">
              {state === "ready"
                ? `${name} runs in its own window`
                : `${name} is ${stateLabel(state, installed).toLowerCase()}`}
            </h2>
            <p className="ds-ln-card-copy">
              {state === "ready"
                ? entry.windowOpen
                  ? `${name} is open outside Dev Box. Closing its window keeps the process warm; use Stop to shut it down.`
                  : `The ${name} process is warm in the background. Open its external window to pick up right where you left off.`
                : `Click Open ${name} window to start the runtime and launch it outside Dev Box.`}
            </p>
            <div className="ds-ln-card-actions">
              <button
                type="button"
                className="ds-ln-btn is-primary"
                disabled={busyAction !== null}
                onClick={() => void handleOpenExternal(false)}
              >
                {entry.windowOpen && state === "ready" ? "Focus external window" : `Open ${name} window`}
              </button>
            </div>
          </div>
        )}

        {logsOpen ? (
          <section className="ds-ln-logs" aria-label={`${name} logs`}>
            <div className="ds-ln-logs-head">
              <span>{name} logs (redacted)</span>
              <button type="button" className="ds-ln-btn" onClick={() => void loadLogs()}>
                {logsLoading ? "Refreshing…" : "Refresh"}
              </button>
            </div>
            <pre className="ds-ln-logs-pre" data-testid="launcher-logs-output">
              {logs.length ? logs.join("\n") : "No log lines yet."}
            </pre>
          </section>
        ) : null}
      </div>
    </div>
  );
}
