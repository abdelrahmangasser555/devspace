import { useEffect, useMemo, useState } from "react";
import { ChartLegend, GlowingBarChart, GradientAreaChart } from "@devspace/ui";
import type { UsageDetailResponse } from "@devspace/contracts";

type Api = <T>(path: string, method?: string, body?: unknown) => Promise<T>;

export const DETAIL_PROVIDERS = [
  { id: "claude", label: "Claude" },
  { id: "codex", label: "Codex" },
  { id: "gemini", label: "Gemini" },
] as const;

function isoDay(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return y + "-" + m + "-" + d;
}

function daysAgo(days: number) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return isoDay(date);
}

function detailPath(provider: string, from: string, to: string) {
  const params = new URLSearchParams();
  if (provider !== "all") params.set("provider", provider);
  if (from) params.set("from", new Date(from + "T00:00:00").toISOString());
  if (to) params.set("to", new Date(to + "T23:59:59.999").toISOString());
  return "/v1/usage?" + params.toString();
}

const CLIENT_LABELS: Record<string, string> = {
  "g3-code": "G3 Code",
  t3code: "G3 Code",
  openbot: "Devsist",
  devsist: "Devsist",
  "dev-box": "Dev Box",
  unknown: "Other",
};

function clientLabel(client: string) {
  return CLIENT_LABELS[client] ?? client;
}

/** Per-provider usage detail from GET /v1/usage?provider=&from=&to= with a date range picker. */
export function UsageDetailSection({ api }: { api: Api }) {
  const [from, setFrom] = useState(() => daysAgo(6));
  const [to, setTo] = useState(() => isoDay(new Date()));
  const [provider, setProvider] = useState<string>("all");
  const [rows, setRows] = useState<Record<string, UsageDetailResponse>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const invalid = Boolean(from && to && from > to);

  useEffect(() => {
    if (invalid) return;
    let alive = true;
    setLoading(true);
    Promise.all(
      DETAIL_PROVIDERS.map((p) =>
        api<UsageDetailResponse>(detailPath(p.id, from, to)).then((value) => [p.id, value] as const),
      ),
    )
      .then((entries) => {
        if (!alive) return;
        setRows(Object.fromEntries(entries));
        setError(null);
      })
      .catch((err: unknown) => alive && setError(err instanceof Error ? err.message : "Could not load usage detail."))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [api, from, to, invalid]);

  const shown = provider === "all" ? DETAIL_PROVIDERS : DETAIL_PROVIDERS.filter((p) => p.id === provider);
  const totals = useMemo(
    () =>
      shown.map((p) => ({
        provider: p.label,
        units: rows[p.id]?.units ?? 0,
        requests: rows[p.id]?.requests ?? 0,
        input: rows[p.id]?.inputTokens ?? 0,
        output: rows[p.id]?.outputTokens ?? 0,
      })),
    [rows, provider],
  );
  const sumUnits = totals.reduce((acc, row) => acc + row.units, 0);
  const sumRequests = totals.reduce((acc, row) => acc + row.requests, 0);

  function preset(days: number) {
    setFrom(daysAgo(days - 1));
    setTo(isoDay(new Date()));
  }

  return (
    <section className="ds-usage-detail" data-testid="usage-detail" aria-label="Usage by provider and date range">
      <div className="ds-usage-toolbar ds-usage-detail-toolbar">
        <div className="ds-date-range" role="group" aria-label="Date range">
          <label>
            <span>From</span>
            <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} data-testid="usage-from" />
          </label>
          <label>
            <span>To</span>
            <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} data-testid="usage-to" />
          </label>
          <div className="ds-date-presets">
            {[1, 7, 30].map((days) => (
              <button key={days} type="button" className="ds-chip ds-chip-btn" onClick={() => preset(days)}>
                {days === 1 ? "Today" : days + " days"}
              </button>
            ))}
          </div>
        </div>
        <div className="ds-date-presets" role="group" aria-label="Provider detail">
          {[{ id: "all", label: "All" }, ...DETAIL_PROVIDERS].map((p) => (
            <button
              key={p.id}
              type="button"
              className={"ds-chip ds-chip-btn" + (provider === p.id ? " is-active" : "")}
              aria-pressed={provider === p.id}
              onClick={() => setProvider(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
      {invalid ? <p className="ds-chart-empty" role="alert">The start date is after the end date.</p> : null}
      {error ? <p className="ds-chart-empty" role="alert">{error}</p> : null}

      <div className="ds-pane-grid ds-usage-detail-grid">
        <section className="ds-hud">
          <div className="ds-hud-title">
            <span>Provider totals · selected range</span>
            <span className="ds-hud-meta" data-testid="usage-detail-total">
              {loading ? "Loading…" : sumUnits.toLocaleString("en-GB") + " u · " + sumRequests.toLocaleString("en-GB") + " req"}
            </span>
          </div>
          {sumUnits || sumRequests ? (
            <GlowingBarChart
              data={totals}
              xKey="provider"
              series={[
                { key: "units", label: "Units" },
                { key: "requests", label: "Requests" },
              ]}
              height={170}
              showYAxis
            />
          ) : (
            <p className="ds-chart-empty">{loading ? "Loading provider totals…" : "No recorded usage in this date range."}</p>
          )}
          <ChartLegend series={[{ key: "units", label: "Units" }, { key: "requests", label: "Requests" }]} />
        </section>
        <section className="ds-hud">
          <div className="ds-hud-title">
            <span>Tokens in / out</span>
            <span className="ds-hud-meta">{shown.length === 1 ? shown[0].label : "All providers"}</span>
          </div>
          {totals.some((row) => row.input || row.output) ? (
            <GradientAreaChart
              data={totals.map((row) => ({ provider: row.provider, input: row.input, output: row.output }))}
              xKey="provider"
              series={[
                { key: "input", label: "Input tokens" },
                { key: "output", label: "Output tokens" },
              ]}
              height={170}
              showYAxis
            />
          ) : (
            <p className="ds-chart-empty">{loading ? "Loading tokens…" : "No tokens recorded in this date range."}</p>
          )}
        </section>
      </div>

      <div className="ds-pane-grid ds-usage-provider-cards">
        {shown.map((p, index) => {
          const row = rows[p.id];
          const clients = (row?.byClient ?? []).map((c) => ({ client: clientLabel(c.client), units: c.units, requests: c.requests }));
          return (
            <section className="ds-hud ds-provider-card" key={p.id} data-testid={"usage-provider-" + p.id}>
              <div className="ds-hud-title">
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <span className="ec-legend-swatch" style={{ background: "var(--ds-chart-" + ((index % 5) + 1) + ")" }} />
                  {p.label}
                </span>
                <span className="ds-hud-meta">{(row?.units ?? 0).toLocaleString("en-GB")} u</span>
              </div>
              <div className="ds-provider-stats">
                <div className="ds-kv"><span>Requests</span><strong>{(row?.requests ?? 0).toLocaleString("en-GB")}</strong></div>
                <div className="ds-kv"><span>Input tokens</span><strong>{(row?.inputTokens ?? 0).toLocaleString("en-GB")}</strong></div>
                <div className="ds-kv"><span>Output tokens</span><strong>{(row?.outputTokens ?? 0).toLocaleString("en-GB")}</strong></div>
              </div>
              {clients.length ? (
                <GlowingBarChart
                  data={clients}
                  xKey="client"
                  series={[{ key: "units", label: "Units by app" }]}
                  height={120}
                  unit=" u"
                  yTickUnit="u"
                  showYAxis
                />
              ) : (
                <p className="ds-chart-empty">{loading ? "Loading…" : "No usage from any app in this range."}</p>
              )}
            </section>
          );
        })}
      </div>
    </section>
  );
}
