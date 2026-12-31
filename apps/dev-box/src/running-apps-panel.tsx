import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { DevsistLogo, G3CodeLogo, playHaptic } from "@devspace/ui";
import { LAUNCHER_APP_IDS, launcherAppName, type LauncherAppId, type LauncherMetricsResponse } from "@devspace/contracts";
import {
  getLauncherSnapshot,
  launcherClient,
  refreshLauncherList,
  requestOpenLauncherApp,
  restartLauncherAppAction,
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
  if (!running) return "Idle";
  const ref = startedAtMs ?? (lastActivityAt ? Date.parse(lastActivityAt) : NaN);
  if (!Number.isFinite(ref)) return "Active";
  const secs = Math.max(0, Math.floor((Date.now() - ref) / 1000));
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ${secs % 60}s`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

export function RunningAppsPanel(props: { compact?: boolean }) {
  const snapshot = useSyncExternalStore(subscribeLauncherStore, getLauncherSnapshot, getLauncherSnapshot);
  const [metrics, setMetrics] = useState<Partial<Record<LauncherAppId, LauncherMetricsResponse>>>({});
  const [logsFor, setLogsFor] = useState<LauncherAppId | null>(null);
  const [logLines, setLogLines] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const loadAll = useCallback(async () => {
    setRefreshing(true);
    try {
      await refreshLauncherList();
      const [m1, m2] = await Promise.allSettled([
        launcherClient().getLauncherMetrics("g3-code"),
        launcherClient().getLauncherMetrics("openbot"),
      ]);
      const next: Partial<Record<LauncherAppId, LauncherMetricsResponse>> = {};
      if (m1.status === "fulfilled") next["g3-code"] = m1.value;
      if (m2.status === "fulfilled") next.openbot = m2.value;
      setMetrics(next);
    } finally {
      setRefreshing(false);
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
    setLogLines(["Loading logs…"]);
    try {
      const res = await launcherClient().getLauncherLogs(appId, 60);
      setLogLines(res.lines.length ? res.lines : ["No log lines recorded yet."]);
    } catch {
      setLogLines(["Could not load logs."]);
    }
  }

  return (
    <div className="ds-ra" data-testid="running-apps-panel">
      <div className="ds-ra-head">
        <span className="ds-ra-sub">On-demand runtimes (0 B when stopped)</span>
        <button type="button" className="ds-ln-btn" onClick={() => void loadAll()} disabled={refreshing}>
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      <div className="ds-ra-list">
        {LAUNCHER_APP_IDS.map((id) => {
          const entry = snapshot[id];
          const app = entry.status;
          const state = app?.state ?? "stopped";
          const m = metrics[id];
          const rss = m?.rssBytes ?? app?.rssBytes ?? 0;
          const pid = m?.pid ?? app?.pid ?? null;
          const isRunning = state === "ready" || state === "starting" || state === "unhealthy";
          return (
            <div className="ds-ra-row" key={id} data-running-app={id}>
              <div className="ds-ra-row-top">
                <div className="ds-ra-id">
                  {id === "g3-code" ? <G3CodeLogo size={22} /> : <DevsistLogo size={22} />}
                  <span className="ds-ra-name">{launcherAppName(id)}</span>
                </div>
                <span className={`ds-ln-state is-${state}`}>
                  <span className="ds-ln-state-dot" aria-hidden="true" />
                  {state}
                </span>
              </div>
              <div className="ds-ra-metrics">
                <span>RAM: {formatBytes(rss)}</span>
                <span>Uptime: {formatUptime(entry.startedAtMs, app?.lastActivityAt ?? null, isRunning)}</span>
                {pid ? <span>PID: {pid}</span> : null}
                {app?.version ? <span>{/^\d/.test(app.version) ? `v${app.version}` : app.version}</span> : null}
              </div>
              <div className="ds-ra-actions">
                <button
                  type="button"
                  className="ds-ln-btn is-primary"
                  onClick={() => {
                    playHaptic("windowOpen");
                    requestOpenLauncherApp({ appId: id });
                  }}
                >
                  {isRunning ? "Focus" : "Open"}
                </button>
                <button
                  type="button"
                  className="ds-ln-btn"
                  disabled={!isRunning}
                  onClick={() => void restartLauncherAppAction(id).then(() => void loadAll())}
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
      {props.compact ? null : null}
    </div>
  );
}
