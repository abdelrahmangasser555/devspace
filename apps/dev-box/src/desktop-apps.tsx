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
  OpenBotLogo,
  SettingsLogo,
  UsageLogo,
  type AdminDesktopPolicy,
  type DesktopAppRenderContext,
  type DesktopShellApp,
} from "@devspace/ui";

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

function UsageApp({ data }: { data: DevBoxData }) {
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
  const heatMax = Math.max(1, ...heat.flatMap((d) => d.hours));
  const burn = summary.data?.burnRate;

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
        {summary.error ? <span className="ds-chip">{summary.error}</span> : null}
      </div>

      <div className="ds-burn">
        <div className="ds-burn-item"><span>Pace</span><strong>{burn ? burn.paceUnitsPerDay.toLocaleString() : "—"}<em>u/day</em></strong></div>
        <div className="ds-burn-item"><span>Runway</span><strong>{burn?.runwayDays ?? "—"}<em>days</em></strong></div>
        <div className="ds-burn-item"><span>Peak hour</span><strong>{burn?.peakHour ?? "—"}</strong></div>
        <div className="ds-burn-item"><span>Efficiency</span><strong>{burn?.efficiencyPercent ?? "—"}<em>%</em></strong></div>
      </div>

      <div className="ds-pane-grid" style={{ gridTemplateColumns: "280px 1fr", alignItems: "start" }}>
        <div className="ds-pane-grid">
          <section className="ds-hud" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
            <div className="ds-hud-title" style={{ alignSelf: "stretch" }}>
              <span>Allowance</span>
              <IconButton label="Refresh usage" onClick={() => { summary.reload(); history.reload(); data.onRefresh(); }}>
                <RefreshIcon size={15} active={summary.loading} />
              </IconButton>
            </div>
            <RadialMeterChart
              items={shown.length ? shown.map((s) => ({ label: s.label, value: s.remainingPercent })) : [{ label: "—", value: 0 }]}
              centerValue={pooled + "%"}
              centerLabel="remaining"
              size={150}
            />
            <div style={{ width: "100%" }}>
              {shown.map((s, i) => (
                <div className="ds-kv" key={s.provider}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <span className="ec-legend-swatch" style={{ background: "var(--ds-chart-" + ((i % 5) + 1) + ")" }} />
                    {s.label}
                  </span>
                  <strong>{s.remainingPercent}%</strong>
                </div>
              ))}
            </div>
          </section>
          <section className="ds-hud">
            <div className="ds-hud-title"><span>Activity · day × hour</span></div>
            <div className="ds-heat" role="img" aria-label="Usage intensity by day and hour">
              {heat.map((row) => (
                <div className="ds-heat-row" key={row.day}>
                  <span className="ds-heat-day">{row.day}</span>
                  {row.hours.map((value, hour) => {
                    const v = value / heatMax;
                    return (
                      <span
                        key={hour}
                        className="ds-heat-cell"
                        style={{ background: "rgba(var(--ds-accent-rgb, 255, 30, 60), " + (0.08 + v * 0.82) + ")", boxShadow: v > 0.72 ? "0 0 6px rgba(var(--ds-accent-rgb, 255, 30, 60), 0.45)" : undefined }}
                        title={row.day + " " + String(hour).padStart(2, "0") + ":00"}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </section>
        </div>
        <div className="ds-pane-grid">
          <section className="ds-hud">
            <div className="ds-hud-title">
              <span>Consumption · {range}</span>
              <span className="ds-hud-meta">{history.data ? history.data.requests.toLocaleString() + " requests" : "units"}</span>
            </div>
            <ClippedAreaChart data={trend} xKey="day" series={[{ key: "value", label: "Units" }]} height={132} showYAxis />
          </section>
          <div className="ds-pane-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <section className="ds-hud">
              <div className="ds-hud-title">
                <span>By provider</span>
                <ChartLegend series={seriesKeys.map((k) => ({ key: k, label: labelFor(k) }))} />
              </div>
              <GlowingBarChart data={bars} xKey="day" series={seriesKeys.map((k) => ({ key: k, label: labelFor(k) }))} height={128} />
            </section>
            <section className="ds-hud">
              <div className="ds-hud-title">
                <span>Requests</span>
                <span className="ds-hud-meta">dotted</span>
              </div>
              <DottedLineChart data={requests} xKey="day" series={[{ key: "requests", label: "Requests" }]} height={128} />
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}

function ExplorerApp({ data }: { data: DevBoxData }) {
  const list = useApiData<{ workspaces: Workspace[] }>(data.api, "/v1/devbox/workspaces");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "running" | "dirty">("all");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [repo, setRepo] = useState("");
  const [branch, setBranch] = useState("main");
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const rows = (list.data?.workspaces ?? []).filter((w) => {
    if (query && !(w.name + " " + w.branch + " " + (w.repoUrl ?? "")).toLowerCase().includes(query.toLowerCase())) return false;
    if (filter === "running" && w.containerState !== "running") return false;
    if (filter === "dirty" && w.dirtyFiles === 0) return false;
    return true;
  });

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    try {
      await data.api("/v1/devbox/workspaces", "POST", { name: name.trim(), repoUrl: repo.trim() || undefined, branch: branch.trim() || "main" });
      setName("");
      setRepo("");
      setCreating(false);
      setNotice("Workspace created.");
      list.reload();
      data.onDataChanged?.();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not create workspace.");
    }
  }

  async function sync(ws: Workspace) {
    setBusyId(ws.id);
    try {
      await data.api("/v1/devbox/workspaces", "POST", { action: "sync", id: ws.id });
      setNotice(ws.name + " synced.");
      list.reload();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Sync failed.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div>
      <div className="ds-toolbar">
        <span className="ds-mono ds-muted">/home/{data.userName.toLowerCase().replace(/\s+/g, "-")}/workspaces</span>
        <input className="ds-input" placeholder="Search workspaces, branches…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search workspaces" />
        <Segmented
          label="Filter"
          value={filter}
          options={[{ value: "all", label: "All" }, { value: "running", label: "Running" }, { value: "dirty", label: "Uncommitted" }]}
          onChange={setFilter}
        />
        <span className="ds-toolbar-spacer" />
        <IconButton label="Refresh workspaces" onClick={list.reload}><RefreshIcon size={15} active={list.loading} /></IconButton>
        <button className="ds-btn" type="button" onClick={() => setCreating((v) => !v)}><PlusIcon size={14} /> New Workspace</button>
      </div>
      {creating ? (
        <form className="ds-inline-form" onSubmit={(e) => void create(e)}>
          <input className="ds-input" placeholder="Workspace name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Workspace name" autoFocus />
          <input className="ds-input" placeholder="Repository URL (optional)" value={repo} onChange={(e) => setRepo(e.target.value)} aria-label="Repository URL" style={{ minWidth: 280 }} />
          <input className="ds-input" placeholder="Branch" value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Branch" style={{ width: 140 }} />
          <button className="ds-btn" type="submit">Create</button>
          <button className="ds-btn" type="button" onClick={() => setCreating(false)}>Cancel</button>
        </form>
      ) : null}
      {notice ? <p className="ds-source-note" role="status">{notice}</p> : null}
      {list.error ? <p className="ds-chip">{list.error}</p> : null}
      <div className="ds-ws-grid">
        {rows.map((ws) => (
          <article className="ds-ws-card" key={ws.id}>
            <div className="ds-ws-head">
              <strong>{ws.name}</strong>
              <span className={"ds-chip " + (ws.containerState === "running" ? "ok" : ws.containerState === "error" ? "warn" : "")}>{ws.containerState}</span>
            </div>
            <div className="ds-mono ds-muted" style={{ fontSize: 11.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{ws.repoUrl ?? "local workspace"}</div>
            <div className="ds-ws-meta">
              <span className="ds-chip">⎇ {ws.branch}</span>
              <span className={"ds-chip " + (ws.dirtyFiles ? "warn" : "")}>{ws.dirtyFiles ? ws.dirtyFiles + " uncommitted" : "clean"}</span>
              <span className="ds-chip">opened {relativeTime(ws.lastOpenedAt)}</span>
            </div>
            <div className="ds-ws-actions">
              <button className="ds-btn" type="button" onClick={() => setNotice("G3 Code opens " + ws.name + " as a native app once the desktop launcher is wired.")}>Open in G3 Code</button>
              <button className="ds-btn" type="button" disabled={busyId === ws.id} onClick={() => void sync(ws)}>{busyId === ws.id ? "Syncing…" : "Sync"}</button>
            </div>
          </article>
        ))}
        {!list.loading && rows.length === 0 ? <p className="ds-muted">No workspaces match.</p> : null}
      </div>
    </div>
  );
}

function ConnectionsApp({ data }: { data: DevBoxData }) {
  const conn = useApiData<ConnectionsResponse>(data.api, "/v1/devbox/connections");
  const c = conn.data;
  return (
    <div>
      <div className="ds-toolbar">
        <span className="ds-muted">Pooled default subscriptions are locked by your admin. Health and remaining allowance come from the API.</span>
        <span className="ds-toolbar-spacer" />
        <IconButton label="Refresh connections" onClick={conn.reload}><RefreshIcon size={15} active={conn.loading} /></IconButton>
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
            <div className="ds-ws-head"><h4>{b.name}</h4><span className="ds-chip ok">{b.status}</span></div>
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
            {copied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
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
                    <TrashIcon size={15} />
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

function SettingsApp({ ctx, data }: { ctx: DesktopAppRenderContext; data: DevBoxData }) {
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

export function devBoxApps(data: DevBoxData): DesktopShellApp[] {
  return [
    {
      id: "g3-code",
      name: "G3 Code",
      kind: "external",
      dockPlacement: "main",
      description: "Coding tool",
      icon: <G3CodeLogo size={46} />,
      externalCommand: "g3-code",
      adminControllable: true,
      userPinnable: true,
    },
    {
      id: "explorer",
      name: "Explorer",
      kind: "builtin",
      dockPlacement: "main",
      description: "Files",
      icon: <ExplorerLogo size={46} />,
      adminControllable: true,
      userPinnable: true,
      render: () => <ExplorerApp data={data} />,
    },
    {
      id: "usage",
      name: "Usage",
      kind: "builtin",
      dockPlacement: "main",
      description: "Allowance and consumption",
      icon: <UsageLogo size={46} />,
      adminControllable: true,
      userPinnable: true,
      render: () => <UsageApp data={data} />,
      info: "Each provider is one locked default subscription. Values are percentages remaining.",
    },
    {
      id: "connections",
      name: "Connections",
      kind: "builtin",
      dockPlacement: "main",
      description: "MCP connections",
      icon: <ConnectionsLogo size={46} />,
      adminControllable: true,
      userPinnable: true,
      render: () => <ConnectionsApp data={data} />,
    },
    {
      id: "settings",
      name: "Settings",
      kind: "builtin",
      dockPlacement: "main",
      description: "Desktop preferences",
      icon: <SettingsLogo size={46} />,
      adminControllable: false,
      userPinnable: false,
      render: (ctx) => <SettingsApp ctx={ctx} data={data} />,
    },
    {
      id: "openbot",
      name: "OpenBot",
      kind: "external",
      dockPlacement: "companion",
      description: "Assistant",
      icon: <OpenBotLogo size={48} />,
      externalCommand: "openbot",
      adminControllable: true,
      userPinnable: false,
    },
  ];
}

export function devBoxPolicy(region: string | null): AdminDesktopPolicy {
  return {
    enabledAppIds: null,
    lockedAppIds: ["g3-code", "settings"],
    appVersions: { "g3-code": "dev" },
    featureFlags: {},
    allowedThemeIds: null,
    enforceThemeId: null,
    regionLabel: (region ?? "roushdy").toUpperCase(),
    quotaSummary: null,
  };
}
