import { useMemo, useState, type FormEvent } from "react";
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
};


const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function history(seed: number, base: number, swing: number) {
  return DAYS.map((day, index) => ({
    day,
    value: Math.round(base + Math.sin(seed + index * 0.9) * swing + index * (swing / 4)),
  }));
}

function UsageApp({ data }: { data: DevBoxData }) {
  const subs = data.subscriptions;
  const pooled = subs.length
    ? Math.round(subs.reduce((sum, s) => sum + s.remainingPercent, 0) / subs.length)
    : 0;
  const trend = useMemo(() => history(1.2, 42, 14), []);
  const bars = useMemo(
    () =>
      DAYS.map((day, index) => ({
        day,
        ...Object.fromEntries(subs.map((s, si) => [s.provider, Math.max(4, Math.round((100 - s.remainingPercent) * (0.55 + 0.12 * ((index + si) % 4))))])),
      })),
    [subs],
  );
  const dotted = useMemo(() => history(2.4, 30, 10).map((d, i) => ({ day: d.day, requests: d.value, latency: 18 + ((i * 7) % 11) })), []);

  return (
    <div className="ds-pane-grid" style={{ gridTemplateColumns: "300px 1fr", alignItems: "start" }}>
      <div className="ds-pane-grid">
        <section className="ds-hud" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
          <div className="ds-hud-title" style={{ alignSelf: "stretch" }}>
            <span>Allowance</span>
            <IconButton label="Refresh usage" onClick={data.onRefresh}>
              <RefreshIcon size={15} active={data.busy} />
            </IconButton>
          </div>
          <RadialMeterChart
            items={subs.length ? subs.map((s) => ({ label: s.label, value: s.remainingPercent })) : [{ label: "—", value: 0 }]}
            centerValue={`${pooled}%`}
            centerLabel="remaining"
            size={176}
          />
          <div style={{ width: "100%" }}>
            {subs.map((s, i) => (
              <div className="ds-kv" key={s.provider}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <span className="ec-legend-swatch" style={{ background: `var(--ds-chart-${(i % 5) + 1})` }} />
                  {s.label}
                </span>
                <strong>{s.remainingPercent}%</strong>
              </div>
            ))}
            {subs.length === 0 ? <div className="ds-kv"><span>No allowance yet</span><strong>—</strong></div> : null}
          </div>
        </section>
        <section className="ds-hud">
          <div className="ds-hud-title">
            <span>Meters</span>
          </div>
          {subs.flatMap((s) =>
            s.meters.map((m) => (
              <div key={`${s.provider}-${m.meterId}`} style={{ marginBottom: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 5 }}>
                  <span style={{ color: "var(--ds-text-2)" }}>{m.label}</span>
                  <span className="ds-mono">{m.remainingPercent}%</span>
                </div>
                <MeterBar value={m.remainingPercent} tone={m.remainingPercent < 20 ? "warn" : "accent"} />
              </div>
            )),
          )}
        </section>
      </div>
      <div className="ds-pane-grid">
        <section className="ds-hud">
          <div className="ds-hud-title">
            <span>Consumption · 7 days</span>
            <span className="ds-hud-meta">units</span>
          </div>
          <ClippedAreaChart data={trend} xKey="day" series={[{ key: "value", label: "Units" }]} height={170} showYAxis />
        </section>
        <div className="ds-pane-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <section className="ds-hud">
            <div className="ds-hud-title">
              <span>By provider</span>
              <ChartLegend series={subs.map((s) => ({ key: s.provider, label: s.label }))} />
            </div>
            <GlowingBarChart
              data={bars}
              xKey="day"
              series={subs.map((s) => ({ key: s.provider, label: s.label }))}
              height={160}
            />
          </section>
          <section className="ds-hud">
            <div className="ds-hud-title">
              <span>Requests</span>
              <span className="ds-hud-meta">dotted</span>
            </div>
            <DottedLineChart
              data={dotted}
              xKey="day"
              series={[
                { key: "requests", label: "Requests" },
                { key: "latency", label: "Latency", color: "var(--ds-chart-2)" },
              ]}
              height={160}
            />
          </section>
        </div>
        <section className="ds-hud">
          <div className="ds-hud-title">
            <span>Trend</span>
          </div>
          <GlowingLineChart data={trend.map((d) => ({ day: d.day, used: 100 - d.value }))} xKey="day" series={[{ key: "used", label: "Remaining", color: "var(--ds-chart-2)" }]} height={120} />
        </section>
      </div>
    </div>
  );
}

function ExplorerApp({ data }: { data: DevBoxData }) {
  const rows = [
    { name: "workspace", kind: "dir", size: "—", mod: "today" },
    { name: "projects", kind: "dir", size: "—", mod: "today" },
    { name: ".devspace", kind: "dir", size: "—", mod: "yesterday" },
    { name: "README.md", kind: "file", size: "4.2 KB", mod: "2d" },
  ];
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
        <span className="ds-chip">~</span>
        <span className="ds-mono ds-muted">/home/{data.userName.toLowerCase().replace(/\s+/g, "-")}</span>
      </div>
      <table className="ds-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Kind</th>
            <th className="num">Size</th>
            <th className="num">Modified</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name}>
              <td style={{ color: "var(--ds-text)" }}>{row.name}</td>
              <td>{row.kind}</td>
              <td className="num">{row.size}</td>
              <td className="num">{row.mod}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ConnectionsApp() {
  const rows = [
    { name: "MCP gateway", target: "gateway", state: "connected" },
    { name: "Cloud files", target: "cloud", state: "connected" },
    { name: "GitHub", target: "conn", state: "idle" },
  ];
  return (
    <table className="ds-table">
      <thead>
        <tr>
          <th>Connection</th>
          <th>Route</th>
          <th className="num">State</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.name}>
            <td style={{ color: "var(--ds-text)" }}>{row.name}</td>
            <td className="ds-mono">{row.target}</td>
            <td className="num">
              <span className={`ds-chip ${row.state === "connected" ? "ok" : ""}`}>{row.state}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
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
  const [tab, setTab] = useState<"appearance" | "dock" | "account">("appearance");
  const pinned = ctx.prefs.pinnedAppIds;
  return (
    <div className="ds-settings">
      <nav className="ds-settings-nav">
        {(["appearance", "dock", "account"] as const).map((id) => (
          <button key={id} type="button" className={tab === id ? "is-active" : ""} onClick={() => setTab(id)}>
            {id === "appearance" ? "Appearance" : id === "dock" ? "Dock" : "Account"}
          </button>
        ))}
      </nav>
      <div>
        {tab === "appearance" ? (
          <>
            <div className="ds-setting-row">
              <span className="ds-setting-label">Theme</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                {ctx.config.themeLocked ? (
                  <span className="ds-lock">
                    <ShieldIcon size={13} /> ADMIN
                  </span>
                ) : null}
                <Segmented
                  label="Theme"
                  value={ctx.config.themeId}
                  disabled={ctx.config.themeLocked}
                  options={[{ value: "gaming", label: "Gaming" }]}
                  onChange={(themeId) => ctx.setPrefs({ themeId })}
                />
              </span>
            </div>
            <div className="ds-setting-row">
              <span className="ds-setting-label">Background</span>
              <Segmented
                label="Background scene"
                value={ctx.config.sceneId}
                options={[{ value: "gaming-turbo-rig", label: "Turbo Rig" }]}
                onChange={(sceneId) => ctx.setPrefs({ sceneId })}
              />
            </div>
            <div className="ds-setting-row">
              <span className="ds-setting-label">Animate background</span>
              <Toggle
                label="Animate background"
                checked={!ctx.prefs.backdropPaused}
                onChange={(on) => ctx.setPrefs({ backdropPaused: !on })}
              />
            </div>
            <div className="ds-setting-row">
              <span className="ds-setting-label">Status labels</span>
              <Toggle
                label="Status labels"
                checked={ctx.prefs.showStatusLabels}
                onChange={(showStatusLabels) => ctx.setPrefs({ showStatusLabels })}
              />
            </div>
          </>
        ) : null}
        {tab === "dock" ? (
          <>
            <div className="ds-setting-row">
              <span className="ds-setting-label">Dock size</span>
              <Segmented
                label="Dock size"
                value={ctx.prefs.dockSize}
                options={[
                  { value: "compact", label: "Compact" },
                  { value: "regular", label: "Regular" },
                  { value: "large", label: "Large" },
                ]}
                onChange={(dockSize) => ctx.setPrefs({ dockSize })}
              />
            </div>
            {ctx.config.availableApps.map((app) => {
              const isPinned = app.pinned;
              return (
                <div className="ds-setting-row" key={app.id}>
                  <span className="ds-setting-label">
                    <span style={{ width: 22, height: 22, display: "inline-flex" }}>{app.icon}</span>
                    {app.name}
                    {app.locked ? (
                      <span className="ds-lock">
                        <ShieldIcon size={13} /> LOCKED
                      </span>
                    ) : null}
                  </span>
                  <Toggle
                    label={`Pin ${app.name}`}
                    checked={isPinned}
                    disabled={app.locked || !app.userPinnable}
                    onChange={(next) => {
                      const base = pinned ?? ctx.config.availableApps.map((a) => a.id);
                      const nextIds = next ? [...new Set([...base, app.id])] : base.filter((id) => id !== app.id);
                      ctx.setPrefs({ pinnedAppIds: nextIds });
                    }}
                  />
                </div>
              );
            })}
          </>
        ) : null}
        {tab === "account" ? (
          <>
            <div className="ds-kv"><span>Name</span><strong>{data.userName}</strong></div>
            <div className="ds-kv"><span>Email</span><strong>{data.userEmail}</strong></div>
            <div className="ds-kv"><span>Region</span><strong>{data.region ?? ctx.config.regionLabel}</strong></div>
            <TokensBlock data={data} />
          </>
        ) : null}
      </div>
    </div>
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
      render: () => <ConnectionsApp />,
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
