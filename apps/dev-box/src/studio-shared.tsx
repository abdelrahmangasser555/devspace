import { useCallback, useEffect, useRef, useState } from "react";
import type { StudioJob, StudioJobListResponse, StudioJobResponse, StudioKind } from "@devspace/contracts";
import { getApiBase } from "./transport.js";

export type StudioApi = <T>(path: string, method?: string, body?: unknown) => Promise<T>;

export function useStudioApiBase(): string {
  const [base, setBase] = useState("http://127.0.0.1:3001");
  useEffect(() => {
    let alive = true;
    void getApiBase()
      .then((url) => {
        if (alive && url) setBase(url.replace(/\/$/, ""));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return base;
}

export function resolveStudioUrl(apiBase: string, relOrAbs: string): string {
  if (/^https?:\/\//i.test(relOrAbs)) return relOrAbs;
  return apiBase.replace(/\/$/, "") + (relOrAbs.startsWith("/") ? relOrAbs : "/" + relOrAbs);
}

export function newIdempotencyKey(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function isActiveJob(job: StudioJob): boolean {
  return job.state === "queued" || job.state === "running";
}

export function fmtMoney(minor: number, currency = "EGP"): string {
  const major = minor / 100;
  try {
    const formatted = new Intl.NumberFormat("en-GB", {
      minimumFractionDigits: Math.abs(major) >= 100 ? 0 : 2,
      maximumFractionDigits: Math.abs(major) >= 100 ? 0 : 2,
    }).format(major);
    return `${currency} ${formatted}`;
  } catch {
    return `${currency} ${major.toFixed(0)}`;
  }
}

export function fmtCompactMoney(minor: number, currency = "EGP"): string {
  const major = minor / 100;
  const abs = Math.abs(major);
  const sign = major < 0 ? "−" : "";
  if (abs >= 1_000_000) return `${sign}${currency} ${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}${currency} ${(abs / 1_000).toFixed(1)}k`;
  return `${sign}${currency} ${Math.round(abs)}`;
}

export function fmtDurationMs(ms: number): string {
  const totalSec = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = (totalSec % 60).toFixed(1).padStart(4, "0");
  return mins > 0 ? `${mins}:${secs}` : `${totalSec.toFixed(1)}s`;
}

export function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function fmtShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function extractErrorMessage(err: unknown, fallback = "Something went wrong."): string {
  if (err instanceof Error) return err.message || fallback;
  if (typeof err === "string" && err.trim()) return err;
  return fallback;
}

export function isUnsupportedConversionError(msg: string): boolean {
  return /unsupported_conversion|libreoffice|conversion.*unavailable|not available/i.test(msg);
}

export function isRevisionConflictError(msg: string): boolean {
  return /conflict|expectedRevision|revision/i.test(msg);
}

const BACKOFF_MS = [800, 1500, 2500, 4000] as const;

/**
 * Idle-safe job poller:
 * - Loads recent jobs once on mount (for the given studio kind).
 * - Polls ONLY when at least one job is queued or running.
 * - Uses exponential backoff (800ms -> 1500ms -> 2500ms -> 4000ms).
 * - Pauses completely while document.hidden is true; resumes on visibilitychange only if active jobs exist.
 * - Stops immediately once all jobs finish (0 requests while idle).
 */
export function useStudioJobsPoller(
  api: StudioApi,
  kind: StudioKind,
  onJobSucceeded?: (job: StudioJob) => void,
) {
  const [jobs, setJobs] = useState<StudioJob[]>([]);
  const [busyCancelId, setBusyCancelId] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const stepRef = useRef(0);
  const aliveRef = useRef(true);
  const seenSucceededRef = useRef<Set<string>>(new Set());
  const onSucceededRef = useRef(onJobSucceeded);
  onSucceededRef.current = onJobSucceeded;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const fetchJobs = useCallback(
    async (fromPoll = false) => {
      try {
        const res = await api<StudioJobListResponse>(`/v1/studio/jobs?kind=${encodeURIComponent(kind)}&limit=12`);
        if (!aliveRef.current) return;
        const list = res.jobs ?? [];
        setJobs(list);

        if (fromPoll) {
          for (const job of list) {
            if (job.state === "succeeded" && !seenSucceededRef.current.has(job.id)) {
              seenSucceededRef.current.add(job.id);
              onSucceededRef.current?.(job);
            }
          }
        } else {
          for (const job of list) {
            if (job.state === "succeeded") seenSucceededRef.current.add(job.id);
          }
        }

        const hasActive = list.some(isActiveJob);
        clearTimer();
        if (hasActive && (typeof document === "undefined" || !document.hidden)) {
          const delay = BACKOFF_MS[Math.min(stepRef.current, BACKOFF_MS.length - 1)]!;
          stepRef.current = Math.min(stepRef.current + 1, BACKOFF_MS.length - 1);
          timerRef.current = window.setTimeout(() => {
            void fetchJobs(true);
          }, delay);
        } else {
          stepRef.current = 0;
        }
      } catch {
        clearTimer();
      }
    },
    [api, kind, clearTimer],
  );

  useEffect(() => {
    aliveRef.current = true;
    void fetchJobs(false);
    return () => {
      aliveRef.current = false;
      clearTimer();
    };
  }, [fetchJobs, clearTimer]);

  // Pause polling when tab is hidden; resume only if an active job exists.
  const hasActive = jobs.some(isActiveJob);
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVis = () => {
      if (document.hidden) {
        clearTimer();
      } else if (hasActive) {
        stepRef.current = 0;
        void fetchJobs(true);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [hasActive, clearTimer, fetchJobs]);

  const trackJob = useCallback(
    (job: StudioJob) => {
      setJobs((prev) => [job, ...prev.filter((j) => j.id !== job.id)].slice(0, 12));
      if (isActiveJob(job)) {
        stepRef.current = 0;
        clearTimer();
        if (typeof document === "undefined" || !document.hidden) {
          timerRef.current = window.setTimeout(() => {
            void fetchJobs(true);
          }, BACKOFF_MS[0]);
        }
      } else if (job.state === "succeeded" && !seenSucceededRef.current.has(job.id)) {
        seenSucceededRef.current.add(job.id);
        onSucceededRef.current?.(job);
      }
    },
    [clearTimer, fetchJobs],
  );

  const cancelJob = useCallback(
    async (jobId: string) => {
      setBusyCancelId(jobId);
      try {
        const res = await api<StudioJobResponse>(`/v1/studio/jobs/${encodeURIComponent(jobId)}/cancel`, "POST", {});
        setJobs((prev) => prev.map((j) => (j.id === jobId ? res.job : j)));
      } finally {
        setBusyCancelId(null);
      }
    },
    [api],
  );

  return {
    jobs,
    activeCount: jobs.filter(isActiveJob).length,
    trackJob,
    cancelJob,
    busyCancelId,
    refreshJobs: () => {
      stepRef.current = 0;
      return fetchJobs(false);
    },
  };
}

export function StudioJobsTray(props: {
  jobs: StudioJob[];
  busyCancelId: string | null;
  onCancel: (jobId: string) => Promise<void>;
  onOpenOutput?: (outputPath: string, job: StudioJob) => void;
  /** Keep finished jobs collapsed to a single header row so the artefact stays above the dock. */
  compact?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  if (props.jobs.length === 0) return null;
  const active = props.jobs.filter(isActiveJob);
  const visibleJobs = expanded
    ? props.jobs.slice(0, 6)
    : active.length > 0
      ? active
      : props.compact
        ? []
        : props.jobs.slice(0, 1);

  return (
    <section className="ds-sp-jobs" aria-label="Render and export jobs" data-testid="studio-jobs-tray">
      <div className="ds-sp-jobs-head">
        <div className="ds-sp-jobs-title">
          <span className={"ds-sp-dot " + (active.length > 0 ? "is-running" : "is-idle")} aria-hidden="true" />
          <span>
            {active.length > 0
              ? `${active.length} active ${active.length === 1 ? "job" : "jobs"}`
              : `Recent jobs (${props.jobs.length})`}
          </span>
        </div>
        {props.jobs.length > 1 || (props.compact && props.jobs.length > 0 && active.length === 0) ? (
          <button
            type="button"
            className="ds-sp-btn is-ghost is-sm"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? "Hide history" : `Show all (${Math.min(props.jobs.length, 6)})`}
          </button>
        ) : null}
      </div>

      <ul className="ds-sp-jobs-list">
        {visibleJobs.map((job) => (
          <li key={job.id} className="ds-sp-job-row" data-job-state={job.state}>
            <div className="ds-sp-job-meta">
              <span className="ds-sp-job-kind">{job.kind.replace(/_/g, " ")}</span>
              <span className={"ds-sp-badge is-" + job.state}>{job.state}</span>
              <span className="ds-sp-mono">{job.progress}%</span>
              {job.outputPath ? (
                <span className="ds-sp-job-path" title={job.outputPath}>
                  {job.outputPath.split("/").slice(-2).join("/")}
                </span>
              ) : null}
              {job.error ? <span className="ds-sp-job-err">{job.error}</span> : null}
            </div>
            <div className="ds-sp-job-actions">
              {isActiveJob(job) ? (
                <button
                  type="button"
                  className="ds-sp-btn is-danger is-sm"
                  disabled={props.busyCancelId === job.id}
                  onClick={() => void props.onCancel(job.id)}
                >
                  {props.busyCancelId === job.id ? "Cancelling…" : "Cancel"}
                </button>
              ) : null}
              {job.state === "succeeded" && job.outputPath && props.onOpenOutput ? (
                <button
                  type="button"
                  className="ds-sp-btn is-sm"
                  onClick={() => props.onOpenOutput?.(job.outputPath!, job)}
                >
                  Open output
                </button>
              ) : null}
            </div>
            {isActiveJob(job) ? (
              <div className="ds-sp-progress" role="progressbar" aria-valuenow={job.progress} aria-valuemin={0} aria-valuemax={100} aria-label={`${job.kind} progress`}>
                <div className="ds-sp-progress-fill" style={{ width: `${Math.max(4, Math.min(100, job.progress))}%` }} />
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function isFeatureDisabledError(err: unknown): boolean {
  const msg = extractErrorMessage(err, "");
  return /unsupported_conversion|is disabled|disabled\.|not enabled|d2.*unavailable|whisper|rembg|tesseract|ocr/i.test(msg);
}

export function StudioDisabledNotice(props: {
  feature: string;
  flagHint: string;
  detail?: string | null;
  onDismiss?: () => void;
}) {
  return (
    <div className="ds-sp-disabled-banner" role="status" data-testid="studio-disabled-notice">
      <div className="ds-sp-disabled-copy">
        <span className="ds-sp-badge is-disabled">Disabled</span>
        <strong>{props.feature} is not enabled on this workspace.</strong>
        <span className="ds-sp-muted">
          {props.detail ? `${props.detail} ` : ""}
          Enable <code>{props.flagHint}</code> on the server to use this tool.
        </span>
      </div>
      {props.onDismiss ? (
        <button type="button" className="ds-sp-btn is-ghost is-sm" onClick={props.onDismiss}>
          Dismiss
        </button>
      ) : null}
    </div>
  );
}

type FsEntry = { name: string; path: string; kind: "file" | "folder" | "project"; size?: number };

export function StudioWorkspaceFilePicker(props: {
  api: StudioApi;
  value: string;
  onChange: (nextPath: string) => void;
  onOpen: (virtualPath: string) => void;
  extensions: string[];
  label: string;
  placeholder: string;
  inputId: string;
  buttonLabel?: string;
  busy?: boolean;
}) {
  const [browsing, setBrowsing] = useState(false);
  const [cwd, setCwd] = useState("/");
  const [entries, setEntries] = useState<FsEntry[]>([]);
  const [browseErr, setBrowseErr] = useState<string | null>(null);

  const loadDir = useCallback(
    async (dirPath: string) => {
      try {
        const res = await props.api<{ entries: FsEntry[] }>(
          `/v1/devbox/fs/list?path=${encodeURIComponent(dirPath)}`,
        );
        setEntries(res.entries ?? []);
        setCwd(dirPath);
        setBrowseErr(null);
      } catch (err) {
        setBrowseErr(extractErrorMessage(err, "Could not list workspace files."));
      }
    },
    [props.api],
  );

  const matchesExt = (name: string) => {
    const lower = name.toLowerCase();
    return props.extensions.some((ext) => lower.endsWith(ext.toLowerCase()));
  };

  const toVirtual = (p: string) => {
    const clean = p.trim().replace(/\\/g, "/");
    if (!clean) return "";
    if (clean.startsWith("/workspaces/")) return clean;
    return "/workspaces" + (clean.startsWith("/") ? clean : "/" + clean);
  };

  const parentDir = (p: string) => {
    const parts = p.split("/").filter(Boolean);
    parts.pop();
    return "/" + parts.join("/");
  };

  return (
    <div className="ds-sp-file-picker">
      <form
        className="ds-sp-inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          const v = toVirtual(props.value);
          if (v) props.onOpen(v);
        }}
      >
        <div className="ds-sp-field ds-sp-grow">
          <label htmlFor={props.inputId} className="ds-sp-label">
            {props.label}
          </label>
          <input
            id={props.inputId}
            type="text"
            className="ds-sp-input"
            value={props.value}
            onChange={(e) => props.onChange(e.target.value)}
            placeholder={props.placeholder}
          />
        </div>
        <div className="ds-sp-picker-btns">
          <button
            type="button"
            className="ds-sp-btn is-ghost"
            onClick={() => {
              const next = !browsing;
              setBrowsing(next);
              if (next) void loadDir(cwd);
            }}
          >
            {browsing ? "Close browser" : "Browse"}
          </button>
          <button type="submit" className="ds-sp-btn is-primary" disabled={props.busy || !props.value.trim()}>
            {props.buttonLabel ?? "Open"}
          </button>
        </div>
      </form>

      {browsing ? (
        <div className="ds-sp-browser" role="region" aria-label="Workspace file browser">
          <div className="ds-sp-browser-head">
            <span className="ds-sp-mono">/workspaces{cwd === "/" ? "" : cwd}</span>
            {cwd !== "/" ? (
              <button type="button" className="ds-sp-btn is-ghost is-sm" onClick={() => void loadDir(parentDir(cwd))}>
                Up
              </button>
            ) : null}
          </div>
          {browseErr ? <p className="ds-sp-err">{browseErr}</p> : null}
          <ul className="ds-sp-browser-list">
            {entries
              .filter((e) => e.kind !== "file" || matchesExt(e.name))
              .slice(0, 40)
              .map((entry) => (
                <li key={entry.path}>
                  <button
                    type="button"
                    className="ds-sp-browser-item"
                    onClick={() => {
                      if (entry.kind !== "file") {
                        void loadDir(entry.path);
                      } else {
                        const v = toVirtual(entry.path);
                        props.onChange(v);
                        props.onOpen(v);
                        setBrowsing(false);
                      }
                    }}
                  >
                    <span className="ds-sp-browser-kind">{entry.kind === "file" ? "FILE" : "DIR"}</span>
                    <span className="ds-sp-browser-name">{entry.name}</span>
                  </button>
                </li>
              ))}
            {entries.filter((e) => e.kind !== "file" || matchesExt(e.name)).length === 0 ? (
              <li className="ds-sp-muted">No matching files in this folder.</li>
            ) : null}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
