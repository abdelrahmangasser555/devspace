import { useCallback, useEffect, useRef, useState } from "react";
import type { WorkspaceStatusResponse } from "@devspace/contracts";

type Api = <T>(path: string, method?: string, body?: unknown) => Promise<T>;

export type WorkspacePhase = "unknown" | "sleeping" | "waking" | "awake";

/** Real Kata wakes take about 3–15 s; progress is scaled against the last measured wake or 15 s. */
const DEFAULT_WAKE_ESTIMATE_MS = 9_000;
const POLL_MS = 10_000;
const WAKE_POLL_MS = 1_000;

export function useWorkspaceStatus(api: Api, enabled: boolean) {
  const [status, setStatus] = useState<WorkspaceStatusResponse | null>(null);
  const [wakingSince, setWakingSince] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const previous = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await api<WorkspaceStatusResponse>("/v1/workspace");
      setStatus(next);
      setError(null);
      // A sleeping → awake change that we did not start still ends any wake progress.
      if (next.sleepState === "awake") setWakingSince(null);
      previous.current = next.sleepState;
      return next;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read workspace state.");
      return null;
    }
  }, [api]);

  useEffect(() => {
    if (!enabled) return;
    void load();
    const timer = window.setInterval(() => void load(), wakingSince ? WAKE_POLL_MS : POLL_MS);
    return () => window.clearInterval(timer);
  }, [enabled, load, wakingSince]);

  useEffect(() => {
    if (!wakingSince) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [wakingSince]);

  const wake = useCallback(async () => {
    setWakingSince(Date.now());
    setNow(Date.now());
    try {
      await api("/v1/workspace/wake", "POST", {});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not wake the workspace.");
    }
    await load();
    setWakingSince(null);
  }, [api, load]);

  const phase: WorkspacePhase = wakingSince ? "waking" : status ? status.sleepState : "unknown";
  const estimateMs = status?.lastWakeMs && status.lastWakeMs >= 3_000 ? Math.min(15_000, status.lastWakeMs) : DEFAULT_WAKE_ESTIMATE_MS;
  const elapsedMs = wakingSince ? Math.max(0, now - wakingSince) : 0;
  const progress = wakingSince ? Math.min(95, Math.round((elapsedMs / estimateMs) * 100)) : phase === "awake" ? 100 : 0;

  return { status, phase, error, wake, reload: load, progress, elapsedMs };
}

const LABELS: Record<WorkspacePhase, string> = {
  unknown: "Workspace",
  sleeping: "Sleeping",
  waking: "Waking",
  awake: "Awake",
};

export function workspaceLabel(phase: WorkspacePhase) {
  return LABELS[phase];
}

export function WorkspaceIndicatorPanel(props: { state: ReturnType<typeof useWorkspaceStatus> }) {
  const { state } = props;
  const { status, phase } = state;
  return (
    <div className="ds-workspace-panel" data-testid="workspace-panel" data-workspace-phase={phase}>
      <div className={"ds-workspace-state is-" + phase}>
        <span className="ds-workspace-orb" aria-hidden="true" />
        <strong>{LABELS[phase]}</strong>
      </div>
      {phase === "waking" ? (
        <div className="ds-workspace-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={state.progress} aria-label="Workspace wake progress">
          <span style={{ width: state.progress + "%" }} />
        </div>
      ) : null}
      {phase === "waking" ? (
        <p className="ds-muted ds-workspace-note">Waking your workspace… {(state.elapsedMs / 1000).toFixed(1)} s. This usually takes 3–15 s.</p>
      ) : null}
      {phase === "sleeping" ? (
        <p className="ds-muted ds-workspace-note">Your workspace is asleep to save cluster memory. Wake it to open G3 Code or Devsist quickly.</p>
      ) : null}
      <div className="ds-kv"><span>Last wake</span><strong>{status?.lastWakeMs != null ? (status.lastWakeMs < 100 ? status.lastWakeMs + " ms" : (status.lastWakeMs / 1000).toFixed(1) + " s") : "—"}</strong></div>
      <div className="ds-kv"><span>Storage quota</span><strong>{status?.quotaBytes ? (status.quotaBytes / 1024 ** 3).toFixed(0) + " GB" : "—"}</strong></div>
      <div className="ds-kv"><span>Layout</span><strong>{status ? (status.layout.ok ? "Healthy" : "Needs repair") : "—"}</strong></div>
      <div className="ds-kv"><span>Projects</span><strong>{status?.layout.projects.length ?? "—"}</strong></div>
      {state.error ? <p className="ds-chart-empty" role="alert">{state.error}</p> : null}
      <div className="ds-workspace-actions">
        {phase === "sleeping" ? (
          <button type="button" className="ds-btn" data-testid="workspace-wake" onClick={() => void state.wake()}>
            Wake workspace
          </button>
        ) : null}
        <button type="button" className="ds-btn ds-btn-ghost" onClick={() => void state.reload()}>
          Refresh
        </button>
      </div>
    </div>
  );
}
