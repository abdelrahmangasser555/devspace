import { useState } from "react";
import type { WorkspaceDoctorResponse } from "@devspace/contracts";

type Api = <T>(path: string, method?: string, body?: unknown) => Promise<T>;

type Run = { repair: boolean; result: WorkspaceDoctorResponse; at: Date; ms: number };

/** Per-user workspace doctor: POST /v1/admin/users/:id/workspace/doctor with a results panel. */
export function WorkspaceDoctorPanel({ userId, userName, api }: { userId: string; userName: string; api: Api }) {
  const [repair, setRepair] = useState(true);
  const [busy, setBusy] = useState(false);
  const [runs, setRuns] = useState<Run[]>([]);
  const [error, setError] = useState<string | null>(null);
  const latest = runs[0] ?? null;

  async function run() {
    setBusy(true);
    setError(null);
    const started = performance.now();
    try {
      const result = await api<WorkspaceDoctorResponse>(
        "/v1/admin/users/" + encodeURIComponent(userId) + "/workspace/doctor",
        "POST",
        { repair },
      );
      setRuns((current) => [{ repair, result, at: new Date(), ms: Math.round(performance.now() - started) }, ...current].slice(0, 5));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Workspace doctor failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ds-doctor" data-testid="workspace-doctor">
      <p className="ds-muted" style={{ marginTop: 0 }}>
        Checks {userName}&apos;s workspace layout: missing <code>.devspace</code> folders, unexpected entries, and projects. Repair recreates missing folders and never deletes project files.
      </p>
      <div className="ds-doctor-actions">
        <label className="ds-doctor-repair">
          <input type="checkbox" checked={repair} onChange={(e) => setRepair(e.target.checked)} data-testid="doctor-repair" />
          Repair missing folders
        </label>
        <button type="button" className="ds-btn" disabled={busy} onClick={() => void run()} data-testid="doctor-run">
          {busy ? "Running workspace doctor…" : "Run workspace doctor"}
        </button>
      </div>
      {error ? <p className="ds-doctor-error" role="alert">{error}</p> : null}
      {latest ? (
        <section
          className={"ds-doctor-result " + (latest.result.ok ? "is-ok" : "is-issues")}
          aria-live="polite"
          data-testid="doctor-result"
          data-doctor-ok={latest.result.ok ? "true" : "false"}
        >
          <div className="ds-doctor-head">
            <strong>{latest.result.ok ? "Workspace healthy" : "Workspace needs attention"}</strong>
            <span className="ds-hud-meta">
              {latest.repair ? "repair" : "check only"} · {latest.ms} ms · {latest.at.toLocaleTimeString("en-GB")}
            </span>
          </div>
          <div className="ds-doctor-cols">
            <div>
              <h5>Issues ({latest.result.issues.length})</h5>
              {latest.result.issues.length ? (
                <ul>{latest.result.issues.map((issue, i) => <li key={i}>{issue}</li>)}</ul>
              ) : (
                <p className="ds-muted">No issues found.</p>
              )}
            </div>
            <div>
              <h5>Repaired ({latest.result.repaired.length})</h5>
              {latest.result.repaired.length ? (
                <ul>{latest.result.repaired.map((item, i) => <li key={i}>{item}</li>)}</ul>
              ) : (
                <p className="ds-muted">{latest.repair ? "Nothing needed repair." : "Repair was off."}</p>
              )}
            </div>
            <div>
              <h5>Projects ({latest.result.projects?.length ?? 0})</h5>
              {latest.result.projects?.length ? (
                <ul>{latest.result.projects.map((item, i) => <li key={i}>{item}</li>)}</ul>
              ) : (
                <p className="ds-muted">No projects yet.</p>
              )}
            </div>
          </div>
        </section>
      ) : (
        <p className="ds-muted" data-testid="doctor-empty">No doctor run yet for this user.</p>
      )}
      {runs.length > 1 ? (
        <div className="ds-doctor-history">
          <h5>Earlier runs</h5>
          {runs.slice(1).map((item, i) => (
            <div className="ds-kv" key={i}>
              <span>{item.at.toLocaleTimeString("en-GB")} · {item.repair ? "repair" : "check only"}</span>
              <strong>{item.result.ok ? "healthy" : item.result.issues.length + " issues"} · {item.result.repaired.length} repaired</strong>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
