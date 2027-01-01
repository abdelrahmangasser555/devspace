import { Suspense, lazy } from "react";
import { isQuotaMessage } from "./quota.js";
const LazyRunningAppsPanel = lazy(() => import("./running-apps-panel.js").then((m) => ({ default: m.RunningAppsPanel })));
const LazyMySubscriptionsPanel = lazy(() => import("./my-subscriptions.js").then((m) => ({ default: m.MySubscriptionsPanel })));
import { useEffect, useState, type FormEvent } from "react";
import {
  CheckIcon,
  ClippedAreaChart,
  CopyIcon,
  DottedLineChart,
  GlowingBarChart,
  GlowingLineChart,
  IconButton,
  MeterBar,
  PlusIcon,
  ActivityRhythmChart,
  RadialMeterChart,
  RefreshIcon,
  Segmented,
  ShieldIcon,
  Toggle,
  DesktopSettings,
  TrashIcon,
  ChartLegend,
  ConnectionsLogo,
  ExplorerLogo,
  G3CodeLogo,
  DevsistLogo,
  SettingsLogo,
  UsageLogo,
  type AdminDesktopPolicy,
  type DesktopAppRenderContext,
  type DesktopShellApp,
} from "@devspace/ui";
import { ExplorerApp } from "./explorer.js";
import { UsageDetailSection } from "./usage-detail.js";

export type UsageSubscription = {
  provider: string;
  label: string;
  remainingPercent: number;
  meters: Array<{ meterId: string; label: string; usedPercent: number; remainingPercent: number; resetsAt: string | null }>;
};
export type TokenRow = {
  id: string;
  name: string;
  token_prefix: string;
  created_at: string | null;
  revoked_at: string | null;
};

export type DevBoxData = {
  userName: string;
  userEmail: string;
  region: string | null;
  subscriptions: UsageSubscription[];
  tokens: TokenRow[];
  issuedSecret: string | null;
  busy: boolean;
  error: string | null;
  onRefresh: () => void;
  onCreateToken: (name: string) => Promise<void>;
  onRevokeToken: (id: string) => Promise<void>;
  api: <T>(path: string, method?: string, body?: unknown) => Promise<T>;
  twoFactorEnabled?: boolean;
  onSignOut?: () => void;
  onDataChanged?: () => void;
};



const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export type Workspace = {
  id: string;
  name: string;
  repoUrl: string | null;
  branch: string;
  dirtyFiles: number;
  containerState: "running" | "stopped" | "starting" | "error";
  lastOpenedAt: string | null;
  updatedAt: string;
};

export type UsageProvider = {
  provider: string;
  label: string;
  remainingPercent: number;
  usedPercent: number;
  limitUnits: number;
  usedUnits: number;
  estimated?: boolean;
};

export type UsageSummary = {
  providers: UsageProvider[];
  pooledRemainingPercent: number;
  burnRate: { paceUnitsPerDay: number; runwayDays: number | null; peakHour: string; efficiencyPercent: number };
  heatmap: Array<{ day: string; hours: number[] }>;
  source: "recorded" | "estimated";
};

export type UsageHistory = {
  range: string;
  provider: string;
  points: Array<Record<string, number | string> & { label: string; total: number }>;
  requests: number;
  source: "recorded" | "estimated";
};

export type ConnectionsResponse = {
  providers: Array<{ provider: string; label: string; locked: boolean; defaultSubscription: boolean; remainingPercent: number; health: string }>;
  github: { connected: boolean; login: string | null };
  mcpServers: Array<{ id: string; name: string; kind: string; status: string }>;
  bridges: Array<{ id: string; name: string; status: string; detail: string }>;
};

type Api = <T>(path: string, method?: string, body?: unknown) => Promise<T>;

function useApiData<T>(api: Api, path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    setLoading(true);
    api<T>(path)
      .then((value) => {
        if (!alive) return;
        setData(value);
        setError(null);
      })
      .catch((err: unknown) => alive && setError(err instanceof Error ? err.message : "Request failed."))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tick, ...deps]);
  return { data, error, loading, reload: () => setTick((t) => t + 1), setData };
}

function relativeTime(iso: string | null) {
  if (!iso) return "never";
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return mins + "m ago";
  const hours = Math.round(mins / 60);
  if (hours < 24) return hours + "h ago";
  return Math.round(hours / 24) + "d ago";
}

function SourceNote({ source }: { source?: string }) {
  if (source !== "estimated") return null;
  return <span className="ds-source-note" title="No usage has been recorded yet, so the API returned a deterministic estimate.">estimated · no recorded usage yet</span>;
}

export function UsageApp({ data }: { data: DevBoxData }) {
  const [range, setRange] = useState<"24H" | "7D" | "30D">("7D");
  const [focus, setFocus] = useState("all");
  const summary = useApiData<UsageSummary>(data.api, "/v1/usage/summary");
  const history = useApiData<UsageHistory>(data.api, "/v1/usage/history?range=" + range.toLowerCase() + "&provider=" + focus);
  const providers = summary.data?.providers ?? [];
  const shown = focus === "all" ? providers : providers.filter((p) => p.provider === focus);
  const pooled = focus === "all"
    ? Math.round(summary.data?.pooledRemainingPercent ?? 0)
    : Math.round(shown[0]?.remainingPercent ?? 0);
  const points = history.data?.points ?? [];
  const seriesKeys = focus === "all" ? ["claude", "codex", "gemini"] : [focus];
  const labelFor = (key: string) => providers.find((p) => p.provider === key)?.label ?? key;
  const trend = points.map((p) => ({ day: p.label, value: p.total }));
  const bars = points.map((p) => ({ day: p.label, ...Object.fromEntries(seriesKeys.map((k) => [k, Number(p[k] ?? 0)])) }));
  const requests = points.map((p, i) => ({ day: p.label, requests: Math.round((history.data?.requests ?? 0) / Math.max(1, points.length) * (0.6 + ((i * 7) % 5) / 6)) }));
  const heat = summary.data?.heatmap ?? [];
  const burn = summary.data?.burnRate;
  const totalUnits = trend.reduce((acc, row) => acc + Number(row.value ?? 0), 0);
  const totalRequests = history.data?.requests ?? 0;
  const reqBucket = range === "24H" ? "req/hr" : "req/day";
  const isInitialLoading = (summary.loading && !summary.data) || (history.loading && !history.data);

  return (
    <div className="ds-usage">
      <div className="ds-usage-toolbar">
        <Segmented
          label="Timeframe"
          value={range}
          options={[
            { value: "24H", label: "24H" },
            { value: "7D", label: "7D" },
            { value: "30D", label: "30D" },
          ]}
          onChange={setRange}
        />
        <Segmented
          label="Provider"
          value={focus}
          options={[{ value: "all", label: "All" }, ...providers.map((s) => ({ value: s.provider, label: s.label }))]}
          onChange={setFocus}
        />
        <SourceNote source={history.data?.source} />
        {summary.error && !isQuotaMessage(summary.error) ? <span className="ds-chip">{summary.error}</span> : null}
      </div>

      <div className="ds-burn">
        <div className="ds-burn-item">
          <span>Pace</span>
          <strong>{burn ? burn.paceUnitsPerDay.toLocaleString("en-GB") : "—"}<em>u/day</em></strong>
        </div>
        <div className="ds-burn-item">
          <span>Runway</span>
          <strong>{burn?.runwayDays != null ? burn.runwayDays.toLocaleString("en-GB", { maximumFractionDigits: 1 }) : "—"}<em>days</em></strong>
        </div>
        <div className="ds-burn-item">
          <span>Peak hour</span>
          <strong>{burn?.peakHour ?? "—"}<em>UTC+2</em></strong>
        </div>
        <div className="ds-burn-item">
          <span>Efficiency</span>
          <strong>{burn?.efficiencyPercent != null ? burn.efficiencyPercent.toLocaleString("en-GB") : "—"}<em>%</em></strong>
        </div>
      </div>

      <div className="ds-pane-grid ds-usage-grid">
        <div className="ds-pane-grid">
          <section className="ds-hud ds-usage-allowance">
            <div className="ds-hud-title" style={{ alignSelf: "stretch" }}>
              <span>Allowance</span>
              <IconButton label="Refresh usage" onClick={() => { summary.reload(); history.reload(); data.onRefresh(); }}>
                <RefreshIcon size={16} active={summary.loading} />
              </IconButton>
            </div>
            <RadialMeterChart
              items={shown.length ? shown.map((s) => ({ label: s.label, value: s.remainingPercent })) : [{ label: "—", value: 0 }]}
              centerValue={pooled.toLocaleString("en-GB") + "%"}
              centerLabel="remaining"
              size={148}
            />
            <div style={{ width: "100%" }}>
              {shown.length ? shown.map((s, i) => (
                <div className="ds-kv" key={s.provider}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <span className="ec-legend-swatch" style={{ background: "var(--ds-chart-" + ((i % 5) + 1) + ")" }} />
                    {s.label}
                  </span>
                  <strong>{s.remainingPercent.toLocaleString("en-GB", { maximumFractionDigits: 1 })}%</strong>
                </div>
              )) : (
                <p className="ds-chart-empty">{summary.loading ? "Loading provider allowances…" : "No active provider subscriptions."}</p>
              )}
            </div>
          </section>
          <section className="ds-hud">
            <div className="ds-hud-title">
              <span>Activity rhythm</span>
              <span className="ds-hud-meta">24h · units</span>
            </div>
            {heat.length ? (
              <ActivityRhythmChart days={heat} height={208} />
            ) : (
              <p className="ds-chart-empty">{summary.loading ? "Loading activity rhythm…" : "No hourly activity recorded yet."}</p>
            )}
          </section>
        </div>
        <div className="ds-pane-grid">
          <section className="ds-hud">
            <div className="ds-hud-title">
              <span>Consumption · {range}</span>
              <span className="ds-hud-meta">
                {isInitialLoading ? "Loading…" : `${totalUnits.toLocaleString("en-GB")} u total`}
              </span>
            </div>
            {trend.length ? (
              <ClippedAreaChart data={trend} xKey="day" series={[{ key: "value", label: "Consumption" }]} height={144} unit=" u" yTickUnit="u" showYAxis />
            ) : (
              <p className="ds-chart-empty">{history.loading ? "Loading consumption history…" : "No consumption recorded in this window."}</p>
            )}
          </section>
          <div className="ds-pane-grid ds-usage-subgrid">
            <section className="ds-hud">
              <div className="ds-hud-title">
                <span>By provider · units</span>
                <ChartLegend series={seriesKeys.map((k) => ({ key: k, label: labelFor(k) }))} />
              </div>
              {bars.length ? (
                <GlowingBarChart data={bars} xKey="day" series={seriesKeys.map((k) => ({ key: k, label: labelFor(k) }))} height={140} unit=" u" yTickUnit="u" showYAxis />
              ) : (
                <p className="ds-chart-empty">{history.loading ? "Loading provider split…" : "No provider data in this window."}</p>
              )}
            </section>
            <section className="ds-hud">
              <div className="ds-hud-title">
                <span>Requests</span>
                <span className="ds-hud-meta">
                  {isInitialLoading ? "Loading…" : `${totalRequests.toLocaleString("en-GB")} total · ${reqBucket}`}
                </span>
              </div>
              {requests.length ? (
                <DottedLineChart data={requests} xKey="day" series={[{ key: "requests", label: "Requests" }]} height={140} unit=" req" showYAxis />
              ) : (
                <p className="ds-chart-empty">{history.loading ? "Loading request volume…" : "No requests in this window."}</p>
              )}
            </section>
          </div>
        </div>
      </div>
      <UsageDetailSection api={data.api} />
    </div>
  );
}

export function ConnectionsApp({ data }: { data: DevBoxData }) {
  const conn = useApiData<ConnectionsResponse>(data.api, "/v1/devbox/connections");
  const c = conn.data;
  return (
    <div>
      <div className="ds-toolbar">
        <span className="ds-muted">Pooled default subscriptions are locked by your admin. Health and remaining allowance come from the API.</span>
        <span className="ds-toolbar-spacer" />
        <IconButton label="Refresh connections" onClick={conn.reload}><RefreshIcon size={16} active={conn.loading} /></IconButton>
      </div>
      {conn.error ? <p className="ds-chip">{conn.error}</p> : null}
      <div className="ds-settings-heading"><span>AI providers · pooled defaults</span></div>
      <div className="ds-conn-grid">
        {(c?.providers ?? []).map((p) => (
          <section className="ds-conn-card" key={p.provider}>
            <div className="ds-ws-head">
              <h4>{p.label}</h4>
              <span style={{ display: "inline-flex", gap: 6 }}>
                <span className="ds-lock"><ShieldIcon size={12} /> LOCKED</span>
                <span className={"ds-chip " + (p.health === "healthy" ? "ok" : "warn")}>{p.health}</span>
              </span>
            </div>
            <MeterBar value={p.remainingPercent} />
            <div className="ds-kv"><span>Remaining</span><strong>{p.remainingPercent}%</strong></div>
          </section>
        ))}
      </div>
      <div className="ds-settings-heading"><span>Accounts & harnesses</span></div>
      <div className="ds-conn-grid">
        <section className="ds-conn-card">
          <div className="ds-ws-head"><h4>GitHub</h4><span className={"ds-chip " + (c?.github.connected ? "ok" : "")}>{c?.github.connected ? "linked" : "not linked"}</span></div>
          <div className="ds-kv"><span>Account</span><strong>{c?.github.login ?? "—"}</strong></div>
        </section>
        {(c?.mcpServers ?? []).map((m) => (
          <section className="ds-conn-card" key={m.id}>
            <div className="ds-ws-head"><h4>{m.name}</h4><span className="ds-chip ok">{m.status}</span></div>
            <div className="ds-kv"><span>Kind</span><strong>{m.kind}</strong></div>
          </section>
        ))}
        {c && c.mcpServers.length === 0 ? (
          <section className="ds-conn-card"><div className="ds-ws-head"><h4>MCP servers</h4><span className="ds-chip">none</span></div><span className="ds-muted">No MCP harness connected yet.</span></section>
        ) : null}
        {(c?.bridges ?? []).map((b) => (
          <section className="ds-conn-card" key={b.id}>
            <div className="ds-ws-head"><h4>{b.name}</h4><span className={"ds-chip " + (b.status === "ready" ? "ok" : "warn")}>{b.status}</span></div>
            <span className="ds-muted">{b.detail}</span>
          </section>
        ))}
      </div>
    </div>
  );
}

function TokensBlock({ data }: { data: DevBoxData }) {
  const [name, setName] = useState("default");
  const [copied, setCopied] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    await data.onCreateToken(name);
  }
  return (
    <div style={{ marginTop: 18 }}>
      <div className="ds-hud-title">
        <span>DevSpace tokens</span>
      </div>
      <form onSubmit={(e) => void submit(e)} style={{ display: "flex", gap: 8, marginBottom: 10 }}>
        <input className="ds-input" value={name} onChange={(e) => setName(e.target.value)} aria-label="Token name" />
        <button className="ds-btn" type="submit" disabled={data.busy}>
          <PlusIcon size={14} /> Create
        </button>
      </form>
      {data.issuedSecret ? (
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10 }}>
          <input className="ds-input ds-mono" readOnly value={data.issuedSecret} style={{ flex: 1 }} aria-label="New token secret" />
          <IconButton
            label="Copy token"
            onClick={() => {
              void navigator.clipboard?.writeText(data.issuedSecret ?? "");
              setCopied(true);
            }}
          >
            {copied ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
          </IconButton>
        </div>
      ) : null}
      <table className="ds-table">
        <tbody>
          {data.tokens.map((token) => (
            <tr key={token.id}>
              <td style={{ color: "var(--ds-text)" }}>{token.name}</td>
              <td className="ds-mono">{token.token_prefix}</td>
              <td className="num">
                {token.revoked_at ? (
                  <span className="ds-chip">revoked</span>
                ) : (
                  <IconButton label={`Revoke ${token.name}`} onClick={() => void data.onRevokeToken(token.id)}>
                    <TrashIcon size={16} />
                  </IconButton>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SettingsApp({ ctx, data }: { ctx: DesktopAppRenderContext; data: DevBoxData }) {
  return (
    <DesktopSettings
      ctx={ctx}
      surface="dev-box"
      accountSlot={
        <>
          <div className="ds-kv"><span>Name</span><strong>{data.userName}</strong></div>
          <div className="ds-kv"><span>Email</span><strong>{data.userEmail}</strong></div>
          <div className="ds-kv"><span>Region</span><strong>{(data.region ?? ctx.config.regionLabel).toUpperCase()}</strong></div>
          <div className="ds-kv"><span>Two-factor authentication</span><strong>{data.twoFactorEnabled ? "Enabled" : "Not enabled"}</strong></div>
          <div style={{ marginTop: 18, marginBottom: 18 }}>
            <h4 className="ds-section-title" style={{ marginBottom: 8 }}>Running apps</h4>
            <Suspense fallback={<div style={{ fontSize: 12, opacity: 0.7 }}>Loading running apps…</div>}>
              <LazyRunningAppsPanel />
            </Suspense>
          </div>
          <Suspense fallback={<div style={{ fontSize: 12, opacity: 0.7 }}>Loading subscriptions…</div>}>
            <LazyMySubscriptionsPanel />
          </Suspense>
          <TokensBlock data={data} />
          {data.onSignOut ? (
            <div style={{ marginTop: 16 }}>
              <button className="ds-btn" type="button" onClick={data.onSignOut}>Sign out</button>
            </div>
          ) : null}
        </>
      }
    />
  );
}

