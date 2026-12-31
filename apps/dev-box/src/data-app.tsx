import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { StudioJob, StudioJobResponse, StudioVegaLiteSpec } from "@devspace/contracts";
import type { DevBoxData } from "./desktop-apps.js";
import { subscribeStudioOpenIntent } from "./studio-bridge.js";
import {
  StudioJobsTray,
  StudioWorkspaceFilePicker,
  extractErrorMessage,
  newIdempotencyKey,
  resolveStudioUrl,
  useStudioApiBase,
  useStudioJobsPoller,
} from "./studio-shared.js";
import "./studio-apps.css";

type DataTab = "table" | "chart" | "schema";
type ColumnDef = string | { name: string; type?: string };
type QueryResultPayload = {
  columns?: ColumnDef[];
  rows?: unknown[][];
  rowCount?: number;
  truncated?: boolean;
};
function colName(c: ColumnDef): string {
  return typeof c === "string" ? c : c.name;
}
function colType(c: ColumnDef): string {
  return typeof c === "string" ? "" : (c.type ?? "");
}
type SchemaPayload = {
  columns?: Array<{ name: string; type: string; nullable?: boolean }>;
  rowCount?: number;
};
type SummaryPayload = {
  columns?: Array<{ name: string; type?: string; min?: unknown; max?: unknown; nulls?: number; distinct?: number; mean?: number }>;
};

/**
 * Lightweight, accessible SVG renderer for Vega-Lite v5 specs (bar, line, area, point).
 * Zero external runtime overhead, instant render, high-contrast & keyboard-focusable data points.
 */
function VegaLiteChart({ spec }: { spec: StudioVegaLiteSpec }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const parsed = useMemo(() => {
    const raw = spec as unknown as {
      title?: string | { text?: string };
      mark?: string | { type?: string };
      data?: { values?: Array<Record<string, unknown>> };
      encoding?: {
        x?: { field?: string; title?: string };
        y?: { field?: string; title?: string };
      };
    };
    const mark = typeof raw.mark === "string" ? raw.mark : (raw.mark?.type ?? "bar");
    const values = Array.isArray(raw.data?.values) ? raw.data.values : [];
    const xField = raw.encoding?.x?.field ?? (values[0] ? Object.keys(values[0])[0] : "x");
    const yField = raw.encoding?.y?.field ?? (values[0] ? Object.keys(values[0])[1] ?? xField : "y");
    const xLabel = raw.encoding?.x?.title ?? xField;
    const yLabel = raw.encoding?.y?.title ?? yField;
    const title = typeof raw.title === "string" ? raw.title : raw.title?.text;
    const rows = values.slice(0, 60).map((row) => {
      const yRaw = row[yField];
      const yNum = typeof yRaw === "number" ? yRaw : Number(yRaw);
      return {
        x: row[xField] == null ? "" : String(row[xField]),
        y: Number.isFinite(yNum) ? yNum : 0,
      };
    });
    const maxY = Math.max(1, ...rows.map((r) => r.y));
    const minY = Math.min(0, ...rows.map((r) => r.y));
    return { mark, rows, xField, yField, xLabel, yLabel, title, maxY, minY };
  }, [spec]);

  if (!parsed.rows.length) {
    return (
      <div className="ds-sp-vega-wrap" data-testid="data-vega-chart">
        <p className="ds-sp-muted">No rows in Vega-Lite spec.</p>
      </div>
    );
  }

  const W = 680;
  const H = 300;
  const padL = 56;
  const padR = 20;
  const padT = 20;
  const padB = 52;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const rangeY = Math.max(1e-6, parsed.maxY - parsed.minY);
  const yToPx = (v: number) => padT + plotH - ((v - parsed.minY) / rangeY) * plotH;
  const baselineY = yToPx(0);
  const stepX = plotW / Math.max(1, parsed.rows.length);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => parsed.minY + rangeY * t);
  const points = parsed.rows.map((r, i) => ({
    ...r,
    cx: padL + stepX * i + stepX / 2,
    cy: yToPx(r.y),
  }));
  const linePath = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.cx.toFixed(1)},${p.cy.toFixed(1)}`).join(" ");
  const areaPath =
    points.length > 0
      ? `${linePath} L${points[points.length - 1].cx.toFixed(1)},${baselineY.toFixed(1)} L${points[0].cx.toFixed(1)},${baselineY.toFixed(1)} Z`
      : "";
  const active = hoverIdx != null ? points[hoverIdx] : null;

  return (
    <div className="ds-sp-vega-wrap" data-testid="data-vega-chart">
      <div className="ds-sp-row" style={{ justifyContent: "space-between", marginBottom: 6 }}>
        <span className="ds-sp-muted" style={{ fontWeight: 600 }}>
          {parsed.title ?? `${parsed.yLabel} by ${parsed.xLabel} (${parsed.mark})`}
        </span>
        <span className="ds-sp-muted" aria-live="polite">
          {active ? `${active.x}: ${active.y.toLocaleString()}` : `${parsed.rows.length} points`}
        </span>
      </div>
      <div className="ds-sp-vega-canvas">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`Vega-Lite ${parsed.mark} chart of ${parsed.yLabel} by ${parsed.xLabel}`}
          style={{ width: "100%", height: "auto", maxHeight: 320, display: "block" }}
        >
          {ticks.map((val, idx) => {
            const y = yToPx(val);
            return (
              <g key={idx}>
                <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="var(--ds-border)" strokeDasharray="3 3" />
                <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="12" fill="var(--ds-ink-muted)">
                  {Math.abs(val) >= 1000 ? `${(val / 1000).toFixed(1)}k` : Math.round(val * 100) / 100}
                </text>
              </g>
            );
          })}
          <line x1={padL} y1={padT + plotH} x2={W - padR} y2={padT + plotH} stroke="var(--ds-ink-muted)" />
          <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="var(--ds-ink-muted)" />

          {parsed.mark === "area" ? (
            <path d={areaPath} fill="var(--ds-accent)" fillOpacity="0.22" />
          ) : null}

          {parsed.mark === "line" || parsed.mark === "area" ? (
            <path d={linePath} fill="none" stroke="var(--ds-accent)" strokeWidth="2.5" />
          ) : null}

          {parsed.mark === "bar"
            ? points.map((p, i) => {
                const bw = Math.max(8, Math.min(48, stepX * 0.65));
                const top = Math.min(p.cy, baselineY);
                const h = Math.max(2, Math.abs(baselineY - p.cy));
                return (
                  <rect
                    key={i}
                    x={p.cx - bw / 2}
                    y={top}
                    width={bw}
                    height={h}
                    rx={4}
                    fill="var(--ds-accent)"
                    fillOpacity={hoverIdx === i ? 1 : 0.85}
                    role="img"
                    tabIndex={0}
                    aria-label={`${p.x}: ${p.y}`}
                    onMouseEnter={() => setHoverIdx(i)}
                    onMouseLeave={() => setHoverIdx(null)}
                    onFocus={() => setHoverIdx(i)}
                    onBlur={() => setHoverIdx(null)}
                  />
                );
              })
            : points.map((p, i) => (
                <circle
                  key={i}
                  cx={p.cx}
                  cy={p.cy}
                  r={hoverIdx === i ? 6 : 4.5}
                  fill="var(--ds-accent)"
                  stroke="var(--ds-surface)"
                  strokeWidth="1.5"
                  role="img"
                  tabIndex={0}
                  aria-label={`${p.x}: ${p.y}`}
                  onMouseEnter={() => setHoverIdx(i)}
                  onMouseLeave={() => setHoverIdx(null)}
                  onFocus={() => setHoverIdx(i)}
                  onBlur={() => setHoverIdx(null)}
                />
              ))}

          {points.map((p, i) => {
            const stride = Math.max(1, Math.ceil(points.length / 8));
            if (i % stride !== 0 && i !== points.length - 1) return null;
            const label = p.x.length > 12 ? p.x.slice(0, 11) + "…" : p.x;
            return (
              <text key={i} x={p.cx} y={padT + plotH + 18} textAnchor="middle" fontSize="12" fill="var(--ds-ink-muted)">
                {label}
              </text>
            );
          })}
          <text x={padL + plotW / 2} y={H - 8} textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--ds-ink)">
            {parsed.xLabel}
          </text>
        </svg>
      </div>
    </div>
  );
}

export function DataApp({ data }: { data: DevBoxData }) {
  const api = data.api;
  const apiBase = useStudioApiBase();

  const [tab, setTab] = useState<DataTab>("table");
  const [filePath, setFilePath] = useState("");
  const [sql, setSql] = useState("SELECT * FROM input LIMIT 100");
  const [limit, setLimit] = useState(100);
  const [chartX, setChartX] = useState("");
  const [chartY, setChartY] = useState("");
  const [chartMark, setChartMark] = useState<"bar" | "line" | "point" | "area">("bar");

  const [result, setResult] = useState<QueryResultPayload | null>(null);
  const [schema, setSchema] = useState<SchemaPayload | null>(null);
  const [summary, setSummary] = useState<SummaryPayload | null>(null);
  const [chartSpec, setChartSpec] = useState<StudioVegaLiteSpec | null>(null);
  const [exportUrl, setExportUrl] = useState<string | null>(null);
  const [sortCol, setSortCol] = useState<number | null>(null);
  const [sortAsc, setSortAsc] = useState(true);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const readJsonInOutput = useCallback(
    async <T,>(outputDir: string, filename: string): Promise<T | null> => {
      try {
        const rel = `${outputDir}/${filename}`.replace(/^\/workspaces/, "");
        const f = await api<{ content: string }>(`/v1/devbox/fs/file?path=${encodeURIComponent(rel)}`);
        return JSON.parse(f.content) as T;
      } catch {
        return null;
      }
    },
    [api],
  );

  const onJobSucceeded = useCallback(
    (job: StudioJob) => {
      if (!job.outputPath) return;
      const dir = job.outputPath;
      if (job.kind === "data_export") {
        void (async () => {
          for (const ext of ["csv", "xlsx"]) {
            try {
              const ticket = await api<{ url: string }>("/v1/studio/stream-ticket", "POST", {
                path: `${dir}/result.${ext}`,
              });
              setExportUrl(resolveStudioUrl(apiBase, ticket.url));
              setNotice(`Exported result.${ext}`);
              return;
            } catch {
              // try next
            }
          }
        })();
        return;
      }
      void (async () => {
        const [chart, res, sch, sum] = await Promise.all([
          readJsonInOutput<StudioVegaLiteSpec>(dir, "chart.json"),
          readJsonInOutput<QueryResultPayload>(dir, "query-result.json"),
          readJsonInOutput<SchemaPayload>(dir, "schema.json"),
          readJsonInOutput<SummaryPayload>(dir, "summary.json"),
        ]);
        if (res) {
          setResult(res);
          const cols = (res.columns ?? []).map(colName);
          if (!chartX && cols[0]) setChartX(cols[0]);
          if (!chartY && cols[1]) setChartY(cols[1]);
        }
        if (chart) {
          setChartSpec(chart);
          setTab("chart");
          setNotice("Vega-Lite chart generated.");
        } else if (sch) {
          setSchema(sch);
          setTab("schema");
          setNotice(`Inspected ${sch.columns?.length ?? 0} columns.`);
        } else if (sum) {
          setSummary(sum);
          setTab("schema");
          setNotice("Summary statistics ready.");
        } else if (res) {
          setTab("table");
          setNotice(`Query returned ${res.rowCount ?? res.rows?.length ?? 0} rows.`);
        }
      })();
    },
    [api, apiBase, readJsonInOutput, chartX, chartY],
  );

  const { jobs, trackJob, cancelJob, busyCancelId } = useStudioJobsPoller(api, "data", onJobSucceeded);

  const enqueueOp = useCallback(
    async (op: "inspect" | "query" | "summarise" | "chart-spec" | "export", extra: Record<string, unknown> = {}) => {
      const target = (typeof extra.path === "string" ? extra.path : filePath).trim();
      if (!target) {
        setError("Enter or browse a workspace CSV, XLSX, or Parquet file first.");
        return;
      }
      setBusy(true);
      setError(null);
      try {
        const res = await api<StudioJobResponse>(`/v1/studio/data/${op}`, "POST", {
          path: target,
          sql,
          limit,
          ...extra,
          idempotencyKey: newIdempotencyKey(`data-${op}`),
        });
        trackJob(res.job);
      } catch (err) {
        setError(extractErrorMessage(err, `Data ${op} failed.`));
      } finally {
        setBusy(false);
      }
    },
    [api, filePath, sql, limit, trackJob],
  );

  useEffect(() => {
    return subscribeStudioOpenIntent("data", (incomingPath) => {
      setFilePath(incomingPath);
      void enqueueOp("query", { path: incomingPath });
    });
  }, [enqueueOp]);

  const sortedRows = useMemo(() => {
    const rows = result?.rows ?? [];
    if (sortCol === null) return rows;
    return [...rows].sort((a, b) => {
      const va = a[sortCol];
      const vb = b[sortCol];
      const na = Number(va);
      const nb = Number(vb);
      if (!Number.isNaN(na) && !Number.isNaN(nb)) {
        return sortAsc ? na - nb : nb - na;
      }
      return sortAsc ? String(va ?? "").localeCompare(String(vb ?? "")) : String(vb ?? "").localeCompare(String(va ?? ""));
    });
  }, [result, sortCol, sortAsc]);

  const columns = (result?.columns ?? []).map((c) => ({ name: colName(c), type: colType(c) }));

  return (
    <div className="ds-sp" data-testid="data-app">
      <header className="ds-sp-topbar">
        <div className="ds-sp-identity">
          <h1 className="ds-sp-title">Data &amp; SQL</h1>
          <span className="ds-sp-pill">DuckDB · Vega-Lite</span>
        </div>
        <div className="ds-sp-tabs" role="tablist" aria-label="Data view">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "table"}
            className={"ds-sp-tab" + (tab === "table" ? " is-active" : "")}
            onClick={() => setTab("table")}
          >
            Table {result ? `(${result.rowCount ?? result.rows?.length ?? 0})` : ""}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "chart"}
            className={"ds-sp-tab" + (tab === "chart" ? " is-active" : "")}
            onClick={() => setTab("chart")}
          >
            Chart
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "schema"}
            className={"ds-sp-tab" + (tab === "schema" ? " is-active" : "")}
            onClick={() => setTab("schema")}
          >
            Schema &amp; Stats
          </button>
        </div>
      </header>

      {error ? (
        <div className="ds-sp-alert is-error" role="alert">
          <span>{error}</span>
          <button type="button" className="ds-sp-btn is-ghost is-sm" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      ) : null}
      {notice ? (
        <div className="ds-sp-alert is-info" role="status">
          <span>{notice}</span>
          {exportUrl ? (
            <a className="ds-sp-btn is-sm" href={exportUrl} target="_blank" rel="noreferrer">
              Download export
            </a>
          ) : null}
          <button type="button" className="ds-sp-btn is-ghost is-sm" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      ) : null}

      <StudioJobsTray jobs={jobs} busyCancelId={busyCancelId} onCancel={cancelJob} />

      <section className="ds-sp-card">
        <StudioWorkspaceFilePicker
          api={api}
          value={filePath}
          onChange={setFilePath}
          onOpen={(p) => void enqueueOp("query", { path: p })}
          extensions={[".csv", ".tsv", ".xlsx", ".parquet", ".ndjson", ".jsonl"]}
          label="Workspace dataset (CSV, XLSX, Parquet)"
          placeholder="/workspaces/data/sales.csv"
          inputId="data-file-path"
          buttonLabel="Run Query"
          busy={busy}
        />

        <div className="ds-sp-form-row ds-sp-mt">
          <div className="ds-sp-field ds-sp-grow">
            <label htmlFor="data-sql-input" className="ds-sp-label">
              SQL Query (table name: <code>input</code>, Ctrl+Enter to run)
            </label>
            <textarea
              id="data-sql-input"
              className="ds-sp-textarea ds-sp-mono"
              rows={2}
              value={sql}
              onChange={(e) => setSql(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                  e.preventDefault();
                  void enqueueOp("query");
                }
              }}
            />
          </div>
          <div className="ds-sp-field">
            <label htmlFor="data-limit" className="ds-sp-label">
              Row limit
            </label>
            <input
              id="data-limit"
              type="number"
              min={1}
              max={10000}
              className="ds-sp-input"
              value={limit}
              onChange={(e) => setLimit(Math.max(1, Number(e.target.value) || 100))}
            />
          </div>
        </div>

        <div className="ds-sp-actions ds-sp-mt">
          <button
            type="button"
            className="ds-sp-btn is-primary"
            disabled={busy || !filePath.trim()}
            onClick={() => void enqueueOp("query")}
            data-testid="data-run-sql-btn"
          >
            Run SQL
          </button>
          <button
            type="button"
            className="ds-sp-btn"
            disabled={busy || !filePath.trim()}
            onClick={() => void enqueueOp("inspect")}
          >
            Inspect schema
          </button>
          <button
            type="button"
            className="ds-sp-btn"
            disabled={busy || !filePath.trim()}
            onClick={() => void enqueueOp("summarise")}
          >
            Summarise
          </button>
          <button
            type="button"
            className="ds-sp-btn"
            disabled={busy || !filePath.trim()}
            onClick={() =>
              void enqueueOp("chart-spec", {
                x: chartX || undefined,
                y: chartY || undefined,
                mark: chartMark,
              })
            }
            data-testid="data-build-chart-btn"
          >
            Build Vega-Lite Chart
          </button>
          <button
            type="button"
            className="ds-sp-btn is-ghost"
            disabled={busy || !filePath.trim()}
            onClick={() => void enqueueOp("export", { format: "csv" })}
          >
            Export CSV
          </button>
          <button
            type="button"
            className="ds-sp-btn is-ghost"
            disabled={busy || !filePath.trim()}
            onClick={() => void enqueueOp("export", { format: "xlsx" })}
          >
            Export XLSX
          </button>
        </div>
      </section>

      {tab === "table" ? (
        result && columns.length > 0 ? (
          <section className="ds-sp-card" data-testid="data-table-panel">
            <div className="ds-sp-table-scroll">
              <table className="ds-sp-table">
                <thead>
                  <tr>
                    {columns.map((col, idx) => (
                      <th key={col.name}>
                        <button
                          type="button"
                          className="ds-sp-sort-btn"
                          onClick={() => {
                            if (sortCol === idx) setSortAsc((v) => !v);
                            else {
                              setSortCol(idx);
                              setSortAsc(true);
                            }
                          }}
                        >
                          <span>{col.name}</span>
                          {col.type ? <span className="ds-sp-col-type"> {col.type}</span> : null}
                          {sortCol === idx ? (sortAsc ? " ▲" : " ▼") : ""}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sortedRows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      {columns.map((col, cIdx) => (
                        <td key={col.name}>{row[cIdx] === null || row[cIdx] === undefined ? "—" : String(row[cIdx])}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : (
          <div className="ds-sp-empty" data-testid="data-empty">
            <p>Choose any CSV, XLSX, or Parquet file from your workspace and click <strong>Run SQL</strong> to inspect rows.</p>
          </div>
        )
      ) : null}

      {tab === "chart" ? (
        <section className="ds-sp-card" data-testid="data-chart-panel">
          <div className="ds-sp-form-row">
            <div className="ds-sp-field">
              <label htmlFor="data-chart-x" className="ds-sp-label">
                X axis column
              </label>
              <input
                id="data-chart-x"
                type="text"
                className="ds-sp-input"
                value={chartX}
                onChange={(e) => setChartX(e.target.value)}
                placeholder={columns[0]?.name ?? "Month"}
              />
            </div>
            <div className="ds-sp-field">
              <label htmlFor="data-chart-y" className="ds-sp-label">
                Y axis column
              </label>
              <input
                id="data-chart-y"
                type="text"
                className="ds-sp-input"
                value={chartY}
                onChange={(e) => setChartY(e.target.value)}
                placeholder={columns[1]?.name ?? "Revenue"}
              />
            </div>
            <div className="ds-sp-field">
              <label htmlFor="data-chart-mark" className="ds-sp-label">
                Mark
              </label>
              <select
                id="data-chart-mark"
                className="ds-sp-input"
                value={chartMark}
                onChange={(e) => setChartMark(e.target.value as "bar" | "line" | "point" | "area")}
              >
                <option value="bar">Bar</option>
                <option value="line">Line</option>
                <option value="point">Scatter</option>
                <option value="area">Area</option>
              </select>
            </div>
            <div className="ds-sp-picker-btns">
              <button
                type="button"
                className="ds-sp-btn is-primary"
                disabled={busy || !filePath.trim()}
                onClick={() =>
                  void enqueueOp("chart-spec", {
                    x: chartX || undefined,
                    y: chartY || undefined,
                    mark: chartMark,
                  })
                }
              >
                Update Chart
              </button>
            </div>
          </div>

          {chartSpec ? (
            <div className="ds-sp-mt">
              <VegaLiteChart spec={chartSpec} />
            </div>
          ) : (
            <div className="ds-sp-empty ds-sp-mt">
              <p>Click <strong>Build Vega-Lite Chart</strong> to generate an interactive chart from your query.</p>
            </div>
          )}
        </section>
      ) : null}

      {tab === "schema" ? (
        <section className="ds-sp-card" data-testid="data-schema-panel">
          {schema?.columns?.length ? (
            <>
              <h2 className="ds-sp-card-title">Schema ({schema.columns.length} columns)</h2>
              <div className="ds-sp-table-scroll">
                <table className="ds-sp-table">
                  <thead>
                    <tr>
                      <th>Column</th>
                      <th>Type</th>
                    </tr>
                  </thead>
                  <tbody>
                    {schema.columns.map((c) => (
                      <tr key={c.name}>
                        <td className="ds-sp-mono">{c.name}</td>
                        <td>{c.type}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
          {summary?.columns?.length ? (
            <>
              <h2 className="ds-sp-card-title ds-sp-mt">Summary statistics</h2>
              <div className="ds-sp-table-scroll">
                <table className="ds-sp-table">
                  <thead>
                    <tr>
                      <th>Column</th>
                      <th>Min</th>
                      <th>Max</th>
                      <th>Distinct</th>
                      <th>Nulls</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.columns.map((c) => (
                      <tr key={c.name}>
                        <td className="ds-sp-mono">{c.name}</td>
                        <td>{c.min !== undefined ? String(c.min) : "—"}</td>
                        <td>{c.max !== undefined ? String(c.max) : "—"}</td>
                        <td>{c.distinct !== undefined ? String(c.distinct) : "—"}</td>
                        <td>{c.nulls !== undefined ? String(c.nulls) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
          {!schema?.columns?.length && !summary?.columns?.length ? (
            <div className="ds-sp-empty">
              <p>Click <strong>Inspect</strong> or <strong>Summarise</strong> to view dataset schema and statistics.</p>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
