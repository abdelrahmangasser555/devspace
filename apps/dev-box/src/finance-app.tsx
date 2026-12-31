import { useCallback, useEffect, useState, type FormEvent } from "react";
import type {
  StudioActualsResponse,
  StudioArtifact,
  StudioFinanceModel,
  StudioInvoice,
  StudioJobResponse,
  StudioListArtifactsResponse,
  StudioSpreadsheetPage,
} from "@devspace/contracts";
import { FinanceLogo, IconButton, RefreshIcon, Segmented } from "@devspace/ui";
import { subscribeStudioOpenIntent, toStudioWorkspacePath } from "./studio-bridge.js";
import {
  StudioJobsTray,
  extractErrorMessage,
  fmtCompactMoney,
  fmtMoney,
  fmtShortDate,
  isRevisionConflictError,
  newIdempotencyKey,
  useStudioJobsPoller,
  type StudioApi,
} from "./studio-shared.js";
import "./studio-apps.css";

type FinanceCohort = {
  id: string;
  startMonth: number;
  customers: number;
  trialMonths: number;
  priceMinor: number;
};

type FinanceAssumptions = {
  currency: string;
  months: number;
  openingCashMinor: number | null;
  officeCutBps: number;
  salaryMinorPerMonth: number;
  subscriptionCostsMinorPerMonth: number;
  otherCostsMinorPerMonth: number;
  churnBps: number;
  cohorts: FinanceCohort[];
};

type MonthlyRow = {
  month: number;
  payingCustomers: number;
  revenueMinor: number;
  officeCutMinor: number;
  retainedMinor: number;
  salaryMinor: number;
  subscriptionsMinor: number;
  otherCostsMinor: number;
  netMinor: number;
  cashInMinor: number;
  cashOutMinor: number;
  closingCashMinor: number | null;
};

type FinanceResults = {
  currency: string;
  cashBasis: true;
  months: MonthlyRow[];
  totals: { revenueMinor: number; officeCutMinor: number; netMinor: number };
  warnings: string[];
  breakEvenMonth: number | null;
  runwayMonths: number | null;
};

type ScenarioCompareItem = {
  name: string;
  results: FinanceResults;
};

type FinanceTab = "models" | "actuals" | "spreadsheet" | "report" | "invoices";

const DEFAULT_ASSUMPTIONS: FinanceAssumptions = {
  currency: "EGP",
  months: 12,
  openingCashMinor: 50_000_00,
  officeCutBps: 3000,
  salaryMinorPerMonth: 10_000_00,
  subscriptionCostsMinorPerMonth: 12_000_00,
  otherCostsMinorPerMonth: 2_000_00,
  churnBps: 500,
  cohorts: [
    { id: "testers", startMonth: 1, customers: 10, trialMonths: 1, priceMinor: 1_800_00 },
    { id: "launch", startMonth: 2, customers: 20, trialMonths: 0, priceMinor: 3_000_00 },
  ],
};

function PnlChart({ rows, currency }: { rows: MonthlyRow[]; currency: string }) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  if (rows.length === 0) return null;
  const w = 520;
  const h = 196;
  const padL = 78;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const maxVal = Math.max(100, ...rows.map((r) => Math.max(r.revenueMinor, Math.abs(r.netMinor), r.cashOutMinor)));
  const step = innerW / rows.length;
  const barW = Math.max(6, Math.min(18, step * 0.36));
  const active = activeIdx !== null ? rows[activeIdx] ?? null : null;

  return (
    <div className="ds-sp-band" style={{ padding: "var(--ds-space-3)" }}>
      <div className="ds-sp-band-head">
        <h4 className="ds-sp-band-title">Monthly P&amp;L ({currency})</h4>
        <div className="ds-sp-legend">
          <span className="ds-sp-legend-item">
            <span className="ds-sp-legend-swatch" style={{ background: "var(--ds-accent)" }} /> Revenue
          </span>
          <span className="ds-sp-legend-item">
            <span className="ds-sp-legend-swatch" style={{ background: "var(--ds-ok)" }} /> Net profit
          </span>
        </div>
      </div>
      <div className="ds-chart-readout" aria-live="polite">
        {active ? (
          <>
            <strong>M{active.month}</strong>
            <span>Revenue {fmtMoney(active.revenueMinor, currency)}</span>
            <span>Outflow {fmtMoney(active.cashOutMinor, currency)}</span>
            <span className={active.netMinor >= 0 ? "is-ok" : "is-danger"}>Net {fmtMoney(active.netMinor, currency)}</span>
          </>
        ) : (
          <span className="ds-chart-readout-hint">Hover or focus any month to inspect exact {currency} figures</span>
        )}
      </div>
      <div className="ds-sp-scroll" tabIndex={0}>
        <svg className="ds-sp-chart-svg" viewBox={`0 0 ${w} ${h}`} role="group" aria-label={`Monthly P&L chart in ${currency}`} data-testid="finance-pnl-chart" onMouseLeave={() => setActiveIdx(null)}>
          {[0, 0.5, 1].map((frac) => {
            const y = padT + innerH * (1 - frac);
            return (
              <g key={frac}>
                <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="var(--ds-line)" strokeWidth="1" strokeDasharray={frac === 0 ? undefined : "3 3"} />
                <text x={padL - 6} y={y + 4} textAnchor="end" fontSize="11" fill="var(--ds-text-2)">
                  {fmtCompactMoney(Math.round(maxVal * frac), currency)}
                </text>
              </g>
            );
          })}
          {rows.map((r, i) => {
            const cx = padL + i * step + step / 2;
            const revH = Math.max(2, (r.revenueMinor / maxVal) * innerH);
            const netH = Math.max(2, (Math.max(0, r.netMinor) / maxVal) * innerH);
            const showLabel = rows.length <= 12 || i % Math.ceil(rows.length / 12) === 0;
            const isHot = activeIdx === i;
            return (
              <g
                key={r.month}
                tabIndex={0}
                role="button"
                aria-label={`Month ${r.month}: Revenue ${fmtMoney(r.revenueMinor, currency)}, Net ${fmtMoney(r.netMinor, currency)}`}
                onMouseEnter={() => setActiveIdx(i)}
                onFocus={() => setActiveIdx(i)}
                onBlur={() => setActiveIdx((cur) => (cur === i ? null : cur))}
                style={{ cursor: "pointer", outline: "none" }}
              >
                <rect
                  x={padL + i * step + 1}
                  y={padT}
                  width={Math.max(4, step - 2)}
                  height={innerH}
                  rx={4}
                  fill={isHot ? "var(--ds-surface-hover)" : "transparent"}
                />
                <rect x={cx - barW - 1} y={padT + innerH - revH} width={barW} height={revH} rx={2} fill="var(--ds-accent)" opacity={activeIdx === null || isHot ? 1 : 0.6}>
                  <title>{`M${r.month} Revenue: ${fmtMoney(r.revenueMinor, currency)}`}</title>
                </rect>
                <rect x={cx + 1} y={padT + innerH - netH} width={barW} height={netH} rx={2} fill={r.netMinor >= 0 ? "var(--ds-ok)" : "var(--ds-danger)"} opacity={activeIdx === null || isHot ? 1 : 0.6}>
                  <title>{`M${r.month} Net: ${fmtMoney(r.netMinor, currency)}`}</title>
                </rect>
                {showLabel ? (
                  <text x={cx} y={h - 8} textAnchor="middle" fontSize="11" fill={isHot ? "var(--ds-text)" : "var(--ds-text-2)"} fontWeight={isHot ? 600 : 400}>
                    M{r.month}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

function CashFlowChart({ rows, currency }: { rows: MonthlyRow[]; currency: string }) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const valid = rows.filter((r) => r.closingCashMinor !== null);
  if (valid.length === 0) return null;
  const w = 520;
  const h = 196;
  const padL = 78;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const vals = valid.map((r) => r.closingCashMinor ?? 0);
  const minVal = Math.min(0, ...vals);
  const maxVal = Math.max(100, ...vals);
  const span = Math.max(1, maxVal - minVal);
  const pts = valid.map((r, i) => {
    const x = padL + (valid.length === 1 ? innerW / 2 : (i / (valid.length - 1)) * innerW);
    const y = padT + innerH - (((r.closingCashMinor ?? 0) - minVal) / span) * innerH;
    return { x, y, month: r.month, val: r.closingCashMinor ?? 0 };
  });
  const pathD = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const areaD = pts.length > 1
    ? `${pathD} L ${pts[pts.length - 1]!.x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${pts[0]!.x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`
    : "";
  const zeroY = padT + innerH - ((0 - minVal) / span) * innerH;
  const active = activeIdx !== null ? pts[activeIdx] ?? null : null;

  return (
    <div className="ds-sp-band" style={{ padding: "var(--ds-space-3)" }}>
      <div className="ds-sp-band-head">
        <h4 className="ds-sp-band-title">Closing Cash Flow ({currency})</h4>
        <span className="ds-sp-mono">End of M{valid[valid.length - 1]?.month}: {fmtMoney(vals[vals.length - 1] ?? 0, currency)}</span>
      </div>
      <div className="ds-chart-readout" aria-live="polite">
        {active ? (
          <>
            <strong>M{active.month}</strong>
            <span className={active.val >= 0 ? "is-ok" : "is-danger"}>Closing cash {fmtMoney(active.val, currency)}</span>
          </>
        ) : (
          <span className="ds-chart-readout-hint">Hover or focus any point to inspect closing cash</span>
        )}
      </div>
      <div className="ds-sp-scroll" tabIndex={0}>
        <svg className="ds-sp-chart-svg" viewBox={`0 0 ${w} ${h}`} role="group" aria-label={`Closing cash flow chart in ${currency}`} data-testid="finance-cashflow-chart" onMouseLeave={() => setActiveIdx(null)}>
          <defs>
            <linearGradient id="ds-fin-cash-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--ds-accent)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--ds-accent)" stopOpacity="0.01" />
            </linearGradient>
          </defs>
          <line x1={padL} y1={zeroY} x2={w - padR} y2={zeroY} stroke="var(--ds-line)" strokeWidth="1" strokeDasharray="3 3" />
          <text x={padL - 6} y={padT + 10} textAnchor="end" fontSize="11" fill="var(--ds-text-2)">
            {fmtCompactMoney(maxVal, currency)}
          </text>
          <text x={padL - 6} y={padT + innerH} textAnchor="end" fontSize="11" fill="var(--ds-text-2)">
            {fmtCompactMoney(minVal, currency)}
          </text>
          {areaD ? <path d={areaD} fill="url(#ds-fin-cash-grad)" /> : null}
          <path d={pathD} fill="none" stroke="var(--ds-accent)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          {pts.map((p, i) => {
            const isHot = activeIdx === i;
            return (
              <g
                key={p.month}
                tabIndex={0}
                role="button"
                aria-label={`Month ${p.month}: Closing cash ${fmtMoney(p.val, currency)}`}
                onMouseEnter={() => setActiveIdx(i)}
                onFocus={() => setActiveIdx(i)}
                onBlur={() => setActiveIdx((cur) => (cur === i ? null : cur))}
                style={{ cursor: "pointer", outline: "none" }}
              >
                <circle cx={p.x} cy={p.y} r={isHot ? 6 : 3.5} fill="var(--ds-accent)" stroke={isHot ? "var(--ds-text)" : "none"} strokeWidth="1.5">
                  <title>{`M${p.month}: ${fmtMoney(p.val, currency)}`}</title>
                </circle>
                {valid.length <= 12 || i % Math.ceil(valid.length / 12) === 0 ? (
                  <text x={p.x} y={h - 8} textAnchor="middle" fontSize="11" fill={isHot ? "var(--ds-text)" : "var(--ds-text-2)"} fontWeight={isHot ? 600 : 400}>
                    M{p.month}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function FinanceApp({ data }: { data: { api: StudioApi; userName: string } }) {
  const api = data.api;
  const [tab, setTab] = useState<FinanceTab>("models");
  const [models, setModels] = useState<StudioArtifact[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Active model & editable assumptions
  const [active, setActive] = useState<StudioFinanceModel | null>(null);
  const [draft, setDraft] = useState<FinanceAssumptions>(DEFAULT_ASSUMPTIONS);
  const [newTitle, setNewTitle] = useState("");
  const [comparison, setComparison] = useState<ScenarioCompareItem[]>([]);

  // Brain actuals
  const [actuals, setActuals] = useState<StudioActualsResponse | null>(null);
  const [actualsProject, setActualsProject] = useState("");

  // Spreadsheet viewer
  const [sheetPath, setSheetPath] = useState("");
  const [sheetData, setSheetData] = useState<StudioSpreadsheetPage | null>(null);
  const [sheetCursorHistory, setSheetCursorHistory] = useState<Array<string | undefined>>([undefined]);
  const [sheetPageIdx, setSheetPageIdx] = useState(0);

  // Sanitised report viewer
  const [reportPath, setReportPath] = useState("");
  const [reportHtml, setReportHtml] = useState<string | null>(null);

  // Invoices
  const [invoices, setInvoices] = useState<StudioInvoice[]>([]);
  const [invCustomer, setInvCustomer] = useState("");
  const [invDesc, setInvDesc] = useState("Monthly DevSpace seat");
  const [invAmountEgp, setInvAmountEgp] = useState("3000");

  const openSpreadsheet = useCallback(
    async (rawPath: string, sheetName?: string, cursor?: string) => {
      const virtualPath = toStudioWorkspacePath(rawPath);
      setSheetPath(virtualPath);
      setTab("spreadsheet");
      setBusy(true);
      setError(null);
      try {
        const params = new URLSearchParams({ path: virtualPath, limit: "25" });
        if (sheetName) params.set("sheet", sheetName);
        if (cursor) params.set("cursor", cursor);
        const page = await api<StudioSpreadsheetPage>(`/v1/studio/spreadsheet?${params.toString()}`);
        setSheetData(page);
      } catch (err) {
        setSheetData(null);
        setError(extractErrorMessage(err, "Could not open spreadsheet."));
      } finally {
        setBusy(false);
      }
    },
    [api],
  );

  const openReport = useCallback(
    async (rawPath: string) => {
      const virtualPath = toStudioWorkspacePath(rawPath);
      setReportPath(virtualPath);
      setTab("report");
      setBusy(true);
      setError(null);
      try {
        const res = await api<{ html: string; path: string }>(`/v1/studio/report?path=${encodeURIComponent(virtualPath)}`);
        setReportHtml(res.html);
      } catch (err) {
        setReportHtml(null);
        setError(extractErrorMessage(err, "Could not open HTML report."));
      } finally {
        setBusy(false);
      }
    },
    [api],
  );

  const jobsState = useStudioJobsPoller(api, "finance", (job) => {
    if (job.outputPath) {
      setNotice(`Export completed: ${job.outputPath.split("/").pop()}`);
    }
  });

  const loadModels = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<StudioListArtifactsResponse>("/v1/studio/finance/models?limit=50");
      setModels(res.items ?? []);
      setError(null);
    } catch (err) {
      setError(extractErrorMessage(err, "Could not load finance models."));
    } finally {
      setLoading(false);
    }
  }, [api]);

  const loadActuals = useCallback(
    async (proj?: string) => {
      setBusy(true);
      try {
        const qs = proj?.trim() ? `?project=${encodeURIComponent(proj.trim())}` : "";
        const res = await api<StudioActualsResponse>(`/v1/studio/finance/actuals${qs}`);
        setActuals(res);
      } catch (err) {
        setError(extractErrorMessage(err, "Could not load actuals from Brain."));
      } finally {
        setBusy(false);
      }
    },
    [api],
  );

  const loadInvoices = useCallback(async () => {
    try {
      const res = await api<{ invoices: StudioInvoice[] }>("/v1/studio/finance/invoices");
      setInvoices(res.invoices ?? []);
    } catch {
      // ignore if empty
    }
  }, [api]);

  const selectModel = useCallback(
    async (id: string) => {
      setBusy(true);
      setError(null);
      try {
        const res = await api<{ model: StudioFinanceModel }>(`/v1/studio/finance/models/${encodeURIComponent(id)}`);
        setActive(res.model);
        setDraft((res.model.model as FinanceAssumptions) ?? DEFAULT_ASSUMPTIONS);
        setComparison([]);
      } catch (err) {
        setError(extractErrorMessage(err, "Could not load model."));
      } finally {
        setBusy(false);
      }
    },
    [api],
  );

  useEffect(() => {
    void loadModels();
  }, [loadModels]);

  useEffect(() => {
    if (tab === "actuals" && !actuals) void loadActuals(actualsProject);
    if (tab === "invoices") void loadInvoices();
  }, [tab, actuals, actualsProject, loadActuals, loadInvoices]);

  useEffect(() => {
    return subscribeStudioOpenIntent("finance", (filePath) => {
      if (filePath.toLowerCase().endsWith(".html")) {
        void openReport(filePath);
      } else {
        setSheetCursorHistory([undefined]);
        setSheetPageIdx(0);
        void openSpreadsheet(filePath);
      }
    });
  }, [openReport, openSpreadsheet]);

  async function onCreateModel(e: FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ model: StudioFinanceModel }>("/v1/studio/finance/models", "POST", {
        title: newTitle.trim(),
        assumptions: DEFAULT_ASSUMPTIONS,
        idempotencyKey: newIdempotencyKey("fin-create"),
      });
      setNewTitle("");
      setActive(res.model);
      setDraft((res.model.model as FinanceAssumptions) ?? DEFAULT_ASSUMPTIONS);
      setComparison([]);
      setNotice(`Created finance model "${res.model.title}".`);
      void loadModels();
    } catch (err) {
      setError(extractErrorMessage(err, "Could not create finance model."));
    } finally {
      setBusy(false);
    }
  }

  async function onSaveAssumptions(e: FormEvent) {
    e.preventDefault();
    if (!active) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ model: StudioFinanceModel }>(
        `/v1/studio/finance/models/${encodeURIComponent(active.id)}`,
        "PATCH",
        { expectedRevision: active.revision, assumptions: draft },
      );
      setActive(res.model);
      setDraft((res.model.model as FinanceAssumptions) ?? draft);
      setNotice(`Updated assumptions (rev ${res.model.revision}) — results recalculated.`);
    } catch (err) {
      const msg = extractErrorMessage(err, "Could not save assumptions.");
      if (isRevisionConflictError(msg)) {
        setError("Model was updated elsewhere (409 conflict). Reloaded latest revision.");
        void selectModel(active.id);
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  }

  async function onCompareScenarios() {
    if (!active) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ comparison: ScenarioCompareItem[] }>(
        `/v1/studio/finance/models/${encodeURIComponent(active.id)}/compare`,
        "POST",
        {
          scenarios: [
            { name: "Base", churnBps: draft.churnBps },
            { name: "Low churn (3%)", churnBps: 300 },
            { name: "High churn (10%)", churnBps: 1000 },
          ],
        },
      );
      setComparison(Array.isArray(res.comparison) ? res.comparison : []);
    } catch (err) {
      setError(extractErrorMessage(err, "Could not run scenario comparison."));
    } finally {
      setBusy(false);
    }
  }

  async function onExport(format: "xlsx" | "md" | "html" | "csv") {
    if (!active) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<StudioJobResponse>(
        `/v1/studio/finance/models/${encodeURIComponent(active.id)}/export`,
        "POST",
        { formats: [format], idempotencyKey: newIdempotencyKey(`fin-${format}`) },
      );
      jobsState.trackJob(res.job);
      setNotice(`Exporting ${format.toUpperCase()}…`);
    } catch (err) {
      setError(extractErrorMessage(err, `Could not export ${format.toUpperCase()}.`));
    } finally {
      setBusy(false);
    }
  }

  async function onCreateInvoice(e: FormEvent) {
    e.preventDefault();
    if (!invCustomer.trim()) return;
    const amountMinor = Math.max(0, Math.round(Number(invAmountEgp || 0) * 100));
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ invoice: StudioInvoice }>("/v1/studio/finance/invoices", "POST", {
        customer: invCustomer.trim(),
        currency: "EGP",
        lines: [{ description: invDesc.trim() || "Service", quantity: 1, unitMinor: amountMinor }],
      });
      setInvoices((prev) => [res.invoice, ...prev]);
      setInvCustomer("");
      setNotice(`Created draft invoice for ${res.invoice.customer}.`);
    } catch (err) {
      setError(extractErrorMessage(err, "Could not create invoice draft."));
    } finally {
      setBusy(false);
    }
  }

  async function onTransitionInvoice(id: string, action: "issue" | "paid" | "void") {
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ invoice?: StudioInvoice }>(
        `/v1/studio/finance/invoices/${encodeURIComponent(id)}/transition`,
        "POST",
        { action, confirm: true },
      );
      if (res.invoice) {
        setInvoices((prev) => prev.map((inv) => (inv.id === id ? res.invoice! : inv)));
        setNotice(`Invoice marked as ${res.invoice.state}.`);
      }
    } catch (err) {
      setError(extractErrorMessage(err, "Could not update invoice state."));
    } finally {
      setBusy(false);
    }
  }

  const results = (active?.results as FinanceResults | undefined) ?? null;
  const currency = results?.currency ?? draft.currency ?? "EGP";

  return (
    <div className="ds-sp" data-testid="finance-app">
      <header className="ds-sp-topbar">
        <div className="ds-sp-identity">
          <FinanceLogo size={24} />
          <h2 className="ds-sp-title">Finance Studio</h2>
          <span className="ds-sp-pill">Models · Actuals · Sheets · Reports</span>
        </div>
        <div className="ds-sp-actions">
          <IconButton label="Refresh finance models" onClick={() => void loadModels()}>
            <RefreshIcon size={16} />
          </IconButton>
        </div>
      </header>

      <nav className="ds-sp-nav" aria-label="Finance studio sections">
        <Segmented
          label="Finance views"
          value={tab}
          onChange={(v) => setTab(v as FinanceTab)}
          options={[
            { value: "models", label: `Models (${models.length})` },
            { value: "actuals", label: "Actuals" },
            { value: "spreadsheet", label: "Spreadsheet" },
            { value: "report", label: "Report" },
            { value: "invoices", label: "Invoices" },
          ]}
        />
      </nav>

      {error ? (
        <div className="ds-sp-banner is-error" role="alert">
          <span>{error}</span>
          <button type="button" className="ds-sp-btn is-sm" onClick={() => setError(null)}>Dismiss</button>
        </div>
      ) : null}

      {notice ? (
        <div className="ds-sp-banner is-ok" role="status">
          <span>{notice}</span>
          <button type="button" className="ds-sp-btn is-sm is-ghost" onClick={() => setNotice(null)}>Hide</button>
        </div>
      ) : null}

      <StudioJobsTray
        jobs={jobsState.jobs}
        busyCancelId={jobsState.busyCancelId}
        onCancel={jobsState.cancelJob}
        onOpenOutput={(outputPath) => {
          if (outputPath.toLowerCase().endsWith(".html")) void openReport(outputPath);
          else void openSpreadsheet(outputPath);
        }}
      />

      {tab === "models" ? (
        <>
          <section className="ds-sp-band" aria-label="Create finance model" style={{ padding: "var(--ds-space-3) var(--ds-space-4)" }}>
            <form className="ds-sp-form-row" style={{ gridTemplateColumns: "1fr auto" }} onSubmit={(e) => void onCreateModel(e)}>
              <div className="ds-sp-field">
                <label className="ds-sp-label" htmlFor="fin-new-title">Model title</label>
                <input
                  id="fin-new-title"
                  className="ds-sp-input"
                  placeholder="Roushdy Office 12-Month Plan"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                />
              </div>
              <button type="submit" className="ds-sp-btn is-primary" disabled={busy || !newTitle.trim()}>
                {busy ? "Creating…" : "Create model"}
              </button>
            </form>
          </section>

          <section className="ds-sp-band" aria-label="Finance models list">
            <div className="ds-sp-band-head">
              <h3 className="ds-sp-band-title">Saved models</h3>
              <span className="ds-sp-mono">{models.length} total</span>
            </div>
            {loading ? (
              <p className="ds-sp-muted">Loading finance models…</p>
            ) : models.length === 0 ? (
              <div className="ds-sp-empty">
                <strong>No models yet.</strong>
                <span>Create a projection model above, or open any XLSX / CSV file from Explorer.</span>
              </div>
            ) : (
              <ul className="ds-sp-list" data-testid="finance-models-list">
                {models.map((m) => (
                  <li key={m.id}>
                    <button
                      type="button"
                      className={"ds-sp-list-row" + (active?.id === m.id ? " is-active" : "")}
                      onClick={() => void selectModel(m.id)}
                    >
                      <span className="ds-sp-list-main">
                        <span className="ds-sp-list-name">{m.title}</span>
                        <span className="ds-sp-mono">{m.path}</span>
                      </span>
                      <span className="ds-sp-actions">
                        <span className="ds-sp-badge">rev {m.revision}</span>
                        <span className="ds-sp-mono">{fmtShortDate(m.updatedAt)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {active && results ? (
            <>
              <section className="ds-sp-band" aria-label="Model assumptions editor" data-testid="finance-assumptions">
                <div className="ds-sp-band-head">
                  <h3 className="ds-sp-band-title">Assumptions · {active.title} (rev {active.revision})</h3>
                  <div className="ds-sp-actions">
                    <button type="button" className="ds-sp-btn is-sm" disabled={busy} onClick={() => void onCompareScenarios()}>
                      Compare scenarios
                    </button>
                    <button type="button" className="ds-sp-btn is-sm" disabled={busy} onClick={() => void onExport("xlsx")}>
                      Export XLSX
                    </button>
                    <button type="button" className="ds-sp-btn is-sm" disabled={busy} onClick={() => void onExport("html")}>
                      Export HTML
                    </button>
                    <button type="button" className="ds-sp-btn is-sm" disabled={busy} onClick={() => void onExport("md")}>
                      Export MD
                    </button>
                  </div>
                </div>
                <form className="ds-sp-form-row" onSubmit={(e) => void onSaveAssumptions(e)}>
                  <div className="ds-sp-field">
                    <label className="ds-sp-label" htmlFor="fin-months">Months</label>
                    <input
                      id="fin-months"
                      type="number"
                      min={1}
                      max={120}
                      className="ds-sp-input is-mono"
                      value={draft.months}
                      onChange={(e) => setDraft((d) => ({ ...d, months: Math.max(1, Number(e.target.value) || 12) }))}
                    />
                  </div>
                  <div className="ds-sp-field">
                    <label className="ds-sp-label" htmlFor="fin-churn">Monthly churn (%)</label>
                    <input
                      id="fin-churn"
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      className="ds-sp-input is-mono"
                      value={Number((draft.churnBps / 100).toFixed(2))}
                      onChange={(e) => setDraft((d) => ({ ...d, churnBps: Math.round(Math.max(0, Number(e.target.value) || 0) * 100) }))}
                    />
                  </div>
                  <div className="ds-sp-field">
                    <label className="ds-sp-label" htmlFor="fin-cut">Office cut (%)</label>
                    <input
                      id="fin-cut"
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      className="ds-sp-input is-mono"
                      value={Number((draft.officeCutBps / 100).toFixed(2))}
                      onChange={(e) => setDraft((d) => ({ ...d, officeCutBps: Math.round(Math.max(0, Number(e.target.value) || 0) * 100) }))}
                    />
                  </div>
                  <div className="ds-sp-field">
                    <label className="ds-sp-label" htmlFor="fin-salary">Salary / mo ({currency})</label>
                    <input
                      id="fin-salary"
                      type="number"
                      min={0}
                      className="ds-sp-input is-mono"
                      value={Math.round(draft.salaryMinorPerMonth / 100)}
                      onChange={(e) => setDraft((d) => ({ ...d, salaryMinorPerMonth: Math.max(0, Math.round(Number(e.target.value) || 0) * 100) }))}
                    />
                  </div>
                  <div className="ds-sp-field">
                    <label className="ds-sp-label" htmlFor="fin-subs">Subscriptions / mo ({currency})</label>
                    <input
                      id="fin-subs"
                      type="number"
                      min={0}
                      className="ds-sp-input is-mono"
                      value={Math.round(draft.subscriptionCostsMinorPerMonth / 100)}
                      onChange={(e) => setDraft((d) => ({ ...d, subscriptionCostsMinorPerMonth: Math.max(0, Math.round(Number(e.target.value) || 0) * 100) }))}
                    />
                  </div>
                  <button type="submit" className="ds-sp-btn is-primary" disabled={busy}>
                    {busy ? "Saving…" : "Recalculate & save"}
                  </button>
                </form>
              </section>

              <section className="ds-sp-kpis" aria-label="Model summary KPIs" data-testid="finance-kpis">
                <div className="ds-sp-kpi">
                  <span className="ds-sp-kpi-label">Total Revenue</span>
                  <span className="ds-sp-kpi-value">{fmtMoney(results.totals.revenueMinor, currency)}</span>
                </div>
                <div className="ds-sp-kpi">
                  <span className="ds-sp-kpi-label">Office Cut</span>
                  <span className="ds-sp-kpi-value">{fmtMoney(results.totals.officeCutMinor, currency)}</span>
                </div>
                <div className="ds-sp-kpi">
                  <span className="ds-sp-kpi-label">Net Profit</span>
                  <span className="ds-sp-kpi-value">{fmtMoney(results.totals.netMinor, currency)}</span>
                </div>
                <div className="ds-sp-kpi">
                  <span className="ds-sp-kpi-label">Break-even / Runway</span>
                  <span className="ds-sp-kpi-value">
                    {results.breakEvenMonth ? `M${results.breakEvenMonth}` : "—"} · {results.runwayMonths !== null ? `${results.runwayMonths} mo` : "∞"}
                  </span>
                </div>
              </section>

              <div className="ds-sp-charts-grid">
                <PnlChart rows={results.months} currency={currency} />
                <CashFlowChart rows={results.months} currency={currency} />
              </div>

              {comparison.length > 0 ? (
                <section className="ds-sp-band" aria-label="Scenario comparison" data-testid="finance-scenarios">
                  <div className="ds-sp-band-head">
                    <h3 className="ds-sp-band-title">Scenario comparison ({currency})</h3>
                  </div>
                  <div className="ds-sp-scroll" tabIndex={0}>
                    <table className="ds-sp-table">
                      <thead>
                        <tr>
                          <th>Scenario</th>
                          <th className="is-num">Total Revenue ({currency})</th>
                          <th className="is-num">Office Cut ({currency})</th>
                          <th className="is-num">Net Profit ({currency})</th>
                          <th className="is-num">Break-even</th>
                        </tr>
                      </thead>
                      <tbody>
                        {comparison.map((sc) => (
                          <tr key={sc.name}>
                            <td><strong>{sc.name}</strong></td>
                            <td className="is-num">{fmtMoney(sc.results.totals.revenueMinor, currency)}</td>
                            <td className="is-num">{fmtMoney(sc.results.totals.officeCutMinor, currency)}</td>
                            <td className="is-num">{fmtMoney(sc.results.totals.netMinor, currency)}</td>
                            <td className="is-num">{sc.results.breakEvenMonth ? `Month ${sc.results.breakEvenMonth}` : "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              ) : null}

              <section className="ds-sp-band" aria-label="Monthly breakdown">
                <div className="ds-sp-band-head">
                  <h3 className="ds-sp-band-title">Monthly P&amp;L &amp; Cash Flow</h3>
                  <span className="ds-sp-mono">{results.months.length} months · {currency}</span>
                </div>
                <div className="ds-sp-scroll" tabIndex={0}>
                  <table className="ds-sp-table">
                    <thead>
                      <tr>
                        <th>Month</th>
                        <th className="is-num">Paying</th>
                        <th className="is-num">Revenue</th>
                        <th className="is-num">Office cut</th>
                        <th className="is-num">Fixed costs</th>
                        <th className="is-num">Net</th>
                        <th className="is-num">Closing cash</th>
                      </tr>
                    </thead>
                    <tbody>
                      {results.months.map((r) => (
                        <tr key={r.month}>
                          <td>M{r.month}</td>
                          <td className="is-num">{r.payingCustomers}</td>
                          <td className="is-num">{fmtMoney(r.revenueMinor, currency)}</td>
                          <td className="is-num">{fmtMoney(r.officeCutMinor, currency)}</td>
                          <td className="is-num">{fmtMoney(r.salaryMinor + r.subscriptionsMinor + r.otherCostsMinor, currency)}</td>
                          <td className="is-num">{fmtMoney(r.netMinor, currency)}</td>
                          <td className="is-num">{r.closingCashMinor !== null ? fmtMoney(r.closingCashMinor, currency) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          ) : null}
        </>
      ) : null}

      {tab === "actuals" ? (
        <section className="ds-sp-band" aria-label="Actuals from Brain" data-testid="finance-actuals">
          <div className="ds-sp-band-head">
            <h3 className="ds-sp-band-title">Brain actuals (recorded money)</h3>
            <form
              className="ds-sp-actions"
              onSubmit={(e) => {
                e.preventDefault();
                void loadActuals(actualsProject);
              }}
            >
              <input
                aria-label="Filter by project slug"
                className="ds-sp-input"
                style={{ width: 160 }}
                placeholder="Project filter (optional)"
                value={actualsProject}
                onChange={(e) => setActualsProject(e.target.value)}
              />
              <button type="submit" className="ds-sp-btn is-sm" disabled={busy}>Load actuals</button>
            </form>
          </div>

          {actuals ? (
            <>
              <div className="ds-sp-kpis">
                {actuals.totals.length === 0 ? (
                  <div className="ds-sp-kpi">
                    <span className="ds-sp-kpi-label">Recorded Totals</span>
                    <span className="ds-sp-kpi-value">EGP 0</span>
                  </div>
                ) : (
                  actuals.totals.map((t) => (
                    <div key={t.currency} className="ds-sp-kpi">
                      <span className="ds-sp-kpi-label">{t.currency} Net (In − Out)</span>
                      <span className="ds-sp-kpi-value">{fmtMoney(t.inMinor - t.outMinor, t.currency)}</span>
                      <span className="ds-sp-mono">
                        In {fmtMoney(t.inMinor, t.currency)} · Out {fmtMoney(t.outMinor, t.currency)}
                      </span>
                    </div>
                  ))
                )}
              </div>
              {actuals.months.length > 0 ? (
                <div className="ds-sp-scroll" tabIndex={0}>
                  <table className="ds-sp-table">
                    <thead>
                      <tr>
                        <th>Month</th>
                        <th>Project</th>
                        <th>Category</th>
                        <th>Direction</th>
                        <th className="is-num">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {actuals.months.map((m, idx) => (
                        <tr key={idx}>
                          <td>{m.month}</td>
                          <td>{m.project ?? "General"}</td>
                          <td>{m.category}</td>
                          <td><span className="ds-sp-badge">{m.direction}</span></td>
                          <td className="is-num">{fmtMoney(m.totalMinor, m.currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="ds-sp-muted">No recorded money entries in Brain for this filter yet.</p>
              )}
            </>
          ) : (
            <p className="ds-sp-muted">Loading actuals…</p>
          )}
        </section>
      ) : null}

      {tab === "spreadsheet" ? (
        <section className="ds-sp-band" aria-label="Spreadsheet viewer" data-testid="finance-spreadsheet">
          <div className="ds-sp-band-head">
            <h3 className="ds-sp-band-title">Spreadsheet viewer (XLSX / CSV)</h3>
            <span className="ds-sp-mono">Paged cells · supports external files</span>
          </div>
          <form
            className="ds-sp-form-row"
            onSubmit={(e) => {
              e.preventDefault();
              if (sheetPath.trim()) {
                setSheetCursorHistory([undefined]);
                setSheetPageIdx(0);
                void openSpreadsheet(sheetPath.trim());
              }
            }}
          >
            <div className="ds-sp-field">
              <label className="ds-sp-label" htmlFor="fin-sheet-path">Workspace file path</label>
              <input
                id="fin-sheet-path"
                className="ds-sp-input is-mono"
                placeholder="/workspaces/demo/ledger.csv"
                value={sheetPath}
                onChange={(e) => setSheetPath(e.target.value)}
              />
            </div>
            <button type="submit" className="ds-sp-btn is-primary" disabled={busy || !sheetPath.trim()}>
              {busy ? "Loading…" : "Open sheet"}
            </button>
          </form>

          {sheetData ? (
            <>
              <div className="ds-sp-band-head">
                <div className="ds-sp-actions" role="tablist" aria-label="Workbook sheets">
                  {sheetData.sheets.map((s) => (
                    <button
                      key={s}
                      type="button"
                      role="tab"
                      aria-selected={s === sheetData.sheet}
                      className={"ds-sp-btn is-sm" + (s === sheetData.sheet ? " is-primary" : "")}
                      onClick={() => {
                        setSheetCursorHistory([undefined]);
                        setSheetPageIdx(0);
                        void openSpreadsheet(sheetPath, s);
                      }}
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <span className="ds-sp-mono">{sheetData.totalCells.toLocaleString("en-GB")} cells</span>
              </div>

              <div className="ds-sp-scroll" tabIndex={0}>
                <table className="ds-sp-table">
                  <thead>
                    <tr>
                      {sheetData.columns.map((c, idx) => (
                        <th key={idx}>{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sheetData.rows.map((row, ri) => (
                      <tr key={ri}>
                        {row.map((cell, ci) => (
                          <td key={ci}>{cell === null || cell === undefined ? "" : String(cell)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="ds-sp-actions">
                <button
                  type="button"
                  className="ds-sp-btn is-sm"
                  disabled={sheetPageIdx <= 0 || busy}
                  onClick={() => {
                    const prevIdx = Math.max(0, sheetPageIdx - 1);
                    setSheetPageIdx(prevIdx);
                    void openSpreadsheet(sheetPath, sheetData.sheet, sheetCursorHistory[prevIdx]);
                  }}
                >
                  Previous page
                </button>
                <span className="ds-sp-mono">Page {sheetPageIdx + 1}</span>
                <button
                  type="button"
                  className="ds-sp-btn is-sm"
                  disabled={!sheetData.nextCursor || busy}
                  onClick={() => {
                    const nextCur = sheetData.nextCursor!;
                    const nextHist = [...sheetCursorHistory.slice(0, sheetPageIdx + 1), nextCur];
                    setSheetCursorHistory(nextHist);
                    setSheetPageIdx(sheetPageIdx + 1);
                    void openSpreadsheet(sheetPath, sheetData.sheet, nextCur);
                  }}
                >
                  Next page
                </button>
              </div>
            </>
          ) : null}
        </section>
      ) : null}

      {tab === "report" ? (
        <section className="ds-sp-band" aria-label="Sanitised HTML report viewer" data-testid="finance-report">
          <div className="ds-sp-band-head">
            <h3 className="ds-sp-band-title">Sanitised HTML report viewer</h3>
            <span className="ds-sp-mono">Sandboxed iframe (no scripts)</span>
          </div>
          <form
            className="ds-sp-form-row"
            onSubmit={(e) => {
              e.preventDefault();
              if (reportPath.trim()) void openReport(reportPath.trim());
            }}
          >
            <div className="ds-sp-field">
              <label className="ds-sp-label" htmlFor="fin-report-path">Workspace HTML path</label>
              <input
                id="fin-report-path"
                className="ds-sp-input is-mono"
                placeholder="/workspaces/demo/summary.report.html"
                value={reportPath}
                onChange={(e) => setReportPath(e.target.value)}
              />
            </div>
            <button type="submit" className="ds-sp-btn is-primary" disabled={busy || !reportPath.trim()}>
              {busy ? "Loading…" : "Open report"}
            </button>
          </form>
          {reportHtml !== null ? (
            <iframe
              title="Sanitised finance report"
              sandbox=""
              srcDoc={reportHtml}
              className="ds-sp-frame"
              data-testid="finance-report-iframe"
            />
          ) : null}
        </section>
      ) : null}

      {tab === "invoices" ? (
        <>
          <section className="ds-sp-band" aria-label="Create invoice draft">
            <div className="ds-sp-band-head">
              <h3 className="ds-sp-band-title">New invoice draft</h3>
              <span className="ds-sp-mono">Drafts require explicit confirmation to issue</span>
            </div>
            <form className="ds-sp-form-row" onSubmit={(e) => void onCreateInvoice(e)}>
              <div className="ds-sp-field">
                <label className="ds-sp-label" htmlFor="inv-customer">Customer</label>
                <input
                  id="inv-customer"
                  className="ds-sp-input"
                  placeholder="Acme Egypt LLC"
                  value={invCustomer}
                  onChange={(e) => setInvCustomer(e.target.value)}
                />
              </div>
              <div className="ds-sp-field">
                <label className="ds-sp-label" htmlFor="inv-desc">Line description</label>
                <input
                  id="inv-desc"
                  className="ds-sp-input"
                  value={invDesc}
                  onChange={(e) => setInvDesc(e.target.value)}
                />
              </div>
              <div className="ds-sp-field">
                <label className="ds-sp-label" htmlFor="inv-amount">Amount (EGP)</label>
                <input
                  id="inv-amount"
                  type="number"
                  min={0}
                  className="ds-sp-input is-mono"
                  value={invAmountEgp}
                  onChange={(e) => setInvAmountEgp(e.target.value)}
                />
              </div>
              <button type="submit" className="ds-sp-btn is-primary" disabled={busy || !invCustomer.trim()}>
                Create draft
              </button>
            </form>
          </section>

          <section className="ds-sp-band" aria-label="Invoices list" data-testid="finance-invoices-list">
            <div className="ds-sp-band-head">
              <h3 className="ds-sp-band-title">Invoices</h3>
              <span className="ds-sp-mono">{invoices.length} total</span>
            </div>
            {invoices.length === 0 ? (
              <div className="ds-sp-empty">
                <strong>No invoices yet.</strong>
                <span>Create an invoice draft above to issue or track payments.</span>
              </div>
            ) : (
              <div className="ds-sp-scroll" tabIndex={0}>
                <table className="ds-sp-table">
                  <thead>
                    <tr>
                      <th>Number</th>
                      <th>Customer</th>
                      <th>State</th>
                      <th className="is-num">Total</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="ds-sp-mono">{inv.number ? `#${inv.number}` : "Draft"}</td>
                        <td>{inv.customer}</td>
                        <td><span className={"ds-sp-badge is-" + inv.state}>{inv.state}</span></td>
                        <td className="is-num">{fmtMoney(inv.totalMinor, inv.currency)}</td>
                        <td>
                          <div className="ds-sp-actions">
                            {inv.state === "draft" ? (
                              <button type="button" className="ds-sp-btn is-sm" disabled={busy} onClick={() => void onTransitionInvoice(inv.id, "issue")}>
                                Issue
                              </button>
                            ) : null}
                            {inv.state === "issued" ? (
                              <button type="button" className="ds-sp-btn is-sm" disabled={busy} onClick={() => void onTransitionInvoice(inv.id, "paid")}>
                                Mark paid
                              </button>
                            ) : null}
                            {inv.state !== "void" && inv.state !== "paid" ? (
                              <button type="button" className="ds-sp-btn is-sm is-danger" disabled={busy} onClick={() => void onTransitionInvoice(inv.id, "void")}>
                                Void
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
