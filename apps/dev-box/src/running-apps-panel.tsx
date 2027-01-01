import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { DevsistLogo, G3CodeLogo, playHaptic } from "@devspace/ui";
import { LAUNCHER_APP_IDS, launcherAppName, type LauncherAppId, type LauncherMetricsResponse } from "@devspace/contracts";
import {
  getLauncherSnapshot,
  launcherClient,
  openExternalLauncherWindow,
  refreshLauncherList,
  requestOpenLauncherApp,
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

function formatUptime(startedAtMs: number | null, lastActivityAt: string | null, running: boolean): string {
  if (!running) return "—";
  const base = startedAtMs ?? (lastActivityAt ? Date.parse(lastActivityAt) : NaN);
  if (!Number.isFinite(base)) return "Active";
  const sec = Math.max(0, Math.floor((Date.now() - base) / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ${sec % 60}s`;
  return `${Math.floor(min / 60)}h ${min % 60}m`;
}

export function RunningAppsPanel(props: { compact?: boolean }) {
  const snapshot = useSyncExternalStore(subscribeLauncherStore, getLauncherSnapshot, getLauncherSnapshot);
  const [metrics, setMetrics] = useState<Partial<Record<LauncherAppId, LauncherMetricsResponse>>>({});
  const [logsFor, setLogsFor] = useState<LauncherAppId | null>(null);
  const [logLines, setLogLines] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setBusy(true);
    try {
      const apps = await refreshLauncherList();
      const runningIds = apps
        .filter((a) => a.state === "ready" || a.state === "starting" || a.state === "unhealthy")
        .map((a) => a.id);
      if (runningIds.length > 0) {
        const entries = await Promise.all(
          runningIds.map(async (id) => {
            try {
              return [id, await launcherClient().getLauncherMetrics(id)] as const;
            } catch {
              return [id, null] as const;
            }
          }),
        );
        const next: Partial<Record<LauncherAppId, LauncherMetricsResponse>> = {};
        for (const [id, m] of entries) {
          if (m) next[id] = m;
        }
        setMetrics(next);
      } else {
        setMetrics({});
      }
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function showLogs(appId: LauncherAppId) {
    if (logsFor === appId) {
      setLogsFor(null);
      return;
    }
    setLogsFor(appId);
    try {
      const res = await launcherClient().getLauncherLogs(appId, 80);
      setLogLines(res.lines.length ? res.lines : ["No log lines recorded yet."]);
    } catch {
      setLogLines(["Unable to load logs."]);
    }
  }

  return (
    <div className={`ds-ra ${props.compact ? "is-compact" : ""}`} data-testid="running-apps-panel">
      <div className="ds-ra-head">
        <div className="ds-ra-title">Running apps</div>
        <button type="button" className="ds-ln-btn" disabled={busy} onClick={() => void loadAll()}>
          {busy ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      <div className="ds-ra-list">
        {LAUNCHER_APP_IDS.map((id) => {
          const entry = snapshot[id];
          const app = entry.status;
          const installed = app?.installed !== false && entry.error?.code !== "not_installed";
          const state = app?.state ?? "stopped";
          const isRunning = state === "ready" || state === "starting" || state === "unhealthy";
          const metric = metrics[id];
          const rss = metric?.rssBytes ?? app?.rssBytes ?? null;
          const pid = metric?.pid ?? app?.pid ?? null;

          return (
            <div key={id} className="ds-ra-row" data-testid={`running-apps-row-${id}`}>
              <div className="ds-ra-row-top">
                <div className="ds-ra-app">
                  <span aria-hidden="true">
                    {id === "g3-code" ? <G3CodeLogo size={24} /> : <DevsistLogo size={24} />}
                  </span>
                  <strong>{launcherAppName(id)}</strong>
                </div>
                <span className={`ds-ln-state is-${!installed ? "crashed" : state}`}>
                  <span className="ds-ln-state-dot" aria-hidden="true" />
                  {!installed
                    ? "Not installed"
                    : state === "ready"
                      ? entry.windowOpen
                        ? "External window"
                        : "Running"
                      : state}
                </span>
              </div>
              <div className="ds-ra-metrics">
                <span>RAM: {formatBytes(rss)}</span>
                <span>Uptime: {formatUptime(entry.startedAtMs, app?.lastActivityAt ?? null, isRunning)}</span>
                {pid ? <span>PID: {pid}</span> : null}
                {app?.version ? <span>{/^\d/.test(app.version) ? `v${app.version}` : app.version}</span> : null}
              </div>
              <div className="ds-ra-actions">
                {!installed ? (
                  <button
                    type="button"
                    className="ds-ln-btn is-primary"
                    onClick={() => {
                      playHaptic("click");
                      requestOpenLauncherApp({ appId: id, showCard: true });
                    }}
                  >
                    Set path
                  </button>
                ) : (
                  <button
                    type="button"
                    className="ds-ln-btn is-primary"
                    onClick={() => {
                      playHaptic("windowOpen");
                      void openExternalLauncherWindow(id).then(() => void loadAll());
                    }}
                  >
                    {isRunning ? (entry.windowOpen ? "Focus" : "Open window") : "Open"}
                  </button>
                )}
                <button
                  type="button"
                  className="ds-ln-btn"
                  disabled={!installed || !isRunning}
                  onClick={() => void openExternalLauncherWindow(id, { restart: true }).then(() => void loadAll())}
                >
                  Restart
                </button>
                <button
                  type="button"
                  className="ds-ln-btn is-danger"
                  disabled={state === "stopped" || state === "stopping"}
                  onClick={() => void stopLauncherAppAction(id).then(() => void loadAll())}
                >
                  Stop
                </button>
                <button type="button" className="ds-ln-btn" onClick={() => void showLogs(id)}>
                  {logsFor === id ? "Hide logs" : "Logs"}
                </button>
              </div>
              {logsFor === id ? (
                <pre className="ds-ln-logs-pre" data-testid={`running-apps-logs-${id}`}>
                  {logLines.join("\n")}
                </pre>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
