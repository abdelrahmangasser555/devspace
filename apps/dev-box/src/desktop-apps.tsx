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
  listScenes,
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
  const [range, setRange] = useState<"24H" | "7D" | "30D">("7D");
  const [focus, setFocus] = useState("all");
  const subs = data.subscriptions;
  const shown = focus === "all" ? subs : subs.filter((s) => s.provider === focus);
  const pooled = shown.length
    ? Math.round(shown.reduce((sum, s) => sum + s.remainingPercent, 0) / shown.length)
    : 0;
  const labels =
    range === "24H"
      ? Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, "0")}`)
      : range === "7D"
        ? DAYS
        : Array.from({ length: 30 }, (_, i) => String(i + 1));
  const usedBase = shown.length ? shown.reduce((sum, s) => sum + (100 - s.remainingPercent), 0) / shown.length : 28;

  const trend = useMemo(
    () =>
      labels.map((day, index) => ({
        day,
        value: Math.max(4, Math.round(usedBase * (0.72 + 0.28 * Math.sin(index * 0.7 + (range === "30D" ? 1 : 0))) + (index % 5) * 2)),
      })),
    [labels, usedBase, range],
  );
  const bars = useMemo(
    () =>
      labels.map((day, index) => ({
        day,
        ...Object.fromEntries(
          shown.map((s, si) => [
            s.provider,
            Math.max(4, Math.round((100 - s.remainingPercent) * (0.55 + 0.12 * ((index + si) % 4)))),
          ]),
        ),
      })),
    [labels, shown],
  );
  const dotted = useMemo(
    () =>
      labels.map((day, i) => ({
        day,
        requests: Math.round(22 + usedBase * 0.4 + Math.sin(i * 0.8) * 8),
        latency: 16 + ((i * 7) % 11),
      })),
    [labels, usedBase],
  );
  const heat = useMemo(() => {
    const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    return days.map((day, di) =>
      Array.from({ length: 24 }, (_, hour) => {
        const wave = Math.sin((hour - 8) / 3.2) * 0.5 + 0.5;
        const dayBias = di >= 5 ? 0.45 : 0.85;
        const focusBias = focus === "all" ? 1 : 0.7 + (focus.length % 3) * 0.1;
        return Math.max(0.04, Math.min(1, wave * dayBias * focusBias * (0.55 + usedBase / 140) + ((hour + di) % 4) * 0.04));
      }),
    );
  }, [focus, usedBase]);

  const pace = Math.round(usedBase * (range === "24H" ? 1.4 : range === "30D" ? 0.8 : 1));
  const runway = Math.max(1, Math.round((pooled / Math.max(8, pace)) * (range === "24H" ? 8 : 18)));
  const peakHour = `${String(14 + (focus === "all" ? 0 : focus.length % 4)).padStart(2, "0")}:00`;
  const efficiency = Math.max(40, Math.min(98, Math.round(100 - usedBase * 0.35)));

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
          options={[
            { value: "all", label: "All" },
            ...subs.map((s) => ({ value: s.provider, label: s.label })),
          ]}
          onChange={setFocus}
        />
      </div>

      <div className="ds-burn">
        <div className="ds-burn-item">
          <span>Pace</span>
          <strong>{pace}<em>u/h</em></strong>
        </div>
        <div className="ds-burn-item">
          <span>Runway</span>
          <strong>{runway}<em>h</em></strong>
        </div>
        <div className="ds-burn-item">
          <span>Peak hour</span>
          <strong>{peakHour}</strong>
        </div>
        <div className="ds-burn-item">
          <span>Efficiency</span>
          <strong>{efficiency}<em>%</em></strong>
        </div>
      </div>

      <div className="ds-pane-grid" style={{ gridTemplateColumns: "280px 1fr", alignItems: "start" }}>
        <div className="ds-pane-grid">
          <section className="ds-hud" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
            <div className="ds-hud-title" style={{ alignSelf: "stretch" }}>
              <span>Allowance</span>
              <IconButton label="Refresh usage" onClick={data.onRefresh}>
                <RefreshIcon size={15} active={data.busy} />
              </IconButton>
            </div>
            <RadialMeterChart
              items={shown.length ? shown.map((s) => ({ label: s.label, value: s.remainingPercent })) : [{ label: "—", value: 0 }]}
              centerValue={`${pooled}%`}
              centerLabel="remaining"
              size={150}
            />
            <div style={{ width: "100%" }}>
              {shown.map((s, i) => (
                <div className="ds-kv" key={s.provider}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <span className="ec-legend-swatch" style={{ background: `var(--ds-chart-${(i % 5) + 1})` }} />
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
              {heat.map((row, di) => (
                <div className="ds-heat-row" key={DAYS[di]}>
                  <span className="ds-heat-day">{DAYS[di]}</span>
                  {row.map((value, hour) => (
                    <span
                      key={hour}
                      className="ds-heat-cell"
                      style={{ background: `rgba(var(--ds-accent-rgb, 255, 30, 60), ${0.08 + value * 0.82})`, boxShadow: value > 0.72 ? "0 0 6px rgba(var(--ds-accent-rgb, 255, 30, 60), 0.45)" : undefined }}
                      title={`${DAYS[di]} ${String(hour).padStart(2, "0")}:00`}
                    />
                  ))}
                </div>
              ))}
            </div>
          </section>
        </div>
        <div className="ds-pane-grid">
          <section className="ds-hud">
            <div className="ds-hud-title">
              <span>Consumption · {range}</span>
              <span className="ds-hud-meta">units</span>
            </div>
            <ClippedAreaChart data={trend} xKey="day" series={[{ key: "value", label: "Units" }]} height={132} showYAxis />
          </section>
          <div className="ds-pane-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <section className="ds-hud">
              <div className="ds-hud-title">
                <span>By provider</span>
                <ChartLegend series={shown.map((s) => ({ key: s.provider, label: s.label }))} />
              </div>
              <GlowingBarChart
                data={bars}
                xKey="day"
                series={shown.map((s) => ({ key: s.provider, label: s.label }))}
                height={128}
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
                height={128}
              />
            </section>
          </div>
        </div>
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
                options={listScenes().map((scene) => ({ value: scene.id, label: scene.name }))}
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
