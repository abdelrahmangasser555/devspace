import { useMemo, useState } from "react";
import {
  ActivityIcon,
  ChartLegend,
  ChevronIcon,
  ClusterLogo,
  EChartsTelemetry,
  GlowingBarChart,
  IconButton,
  LogsLogo,
  MeterBar,
  OpenBotLogo,
  RadarTelemetryChart,
  RefreshIcon,
  ReleasesLogo,
  Segmented,
  SettingsLogo,
  ShieldIcon,
  SpatialExpandList,
  Toggle,
  UsersLogo,
  WifiIcon,
  type AdminDesktopPolicy,
  type DesktopAppRenderContext,
  type DesktopShellApp,
} from "@devspace/ui";

export type AdminUser = {
  id: string;
  email: string;
  name: string;
  disabled: boolean;
  regionId: string | null;
  isOwner: boolean;
  twoFactorEnabled: boolean;
  devboxEnabled: boolean;
  createdAt?: string;
};

export type ClusterNode = {
  id: string;
  hostname: string;
  status: string;
  online: boolean;
  cpu: number;
  memory: number;
  regionId: string;
};

export type LogLine = { id: string; level: string; source: string; message: string; loggedAt: string };
export type ReleaseRow = { app: string; version: string; channel: string };

export type AdminData = {
  users: AdminUser[];
  usersError: string | null;
  nodes: ClusterNode[];
  logs: LogLine[];
  releases: ReleaseRow[];
  features: Array<{ id: string; enabled: boolean }>;
  onToggleFeature: (id: string, enabled: boolean) => void;
  onRefresh: () => void;
  busy: boolean;
};

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function UsersApp({ data }: { data: AdminData }) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const users = data.users.filter((u) => `${u.name} ${u.email}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
          <span className="ds-big">{data.users.length}</span>
          <span className="ds-hud-title" style={{ margin: 0 }}>users</span>
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input
            className="ds-input"
            placeholder="Filter"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Filter users"
            style={{ width: 200 }}
          />
          <IconButton label="Refresh users" onClick={data.onRefresh}>
            <RefreshIcon size={15} active={data.busy} />
          </IconButton>
        </div>
      </div>
      {data.usersError ? <div className="ds-chip warn">{data.usersError}</div> : null}
      <div style={{ position: "relative", flex: 1, minHeight: 0 }}>
        <SpatialExpandList
          idPrefix="admin-user"
          expandedId={expandedId}
          onExpandedChange={setExpandedId}
          emptyLabel="No users"
          items={users.map((user) => ({
            id: user.id,
            summary: (
              <div className="ds-user-row">
                <span className="ds-avatar">{initials(user.name)}</span>
                <span className="ds-user-name">{user.name}</span>
                <span className="ds-user-email ds-mono">{user.email}</span>
                <span className="ds-chip">{(user.regionId ?? "—").toUpperCase()}</span>
                <span className={`ds-chip ${user.disabled ? "warn" : user.devboxEnabled ? "ok" : ""}`}>
                  {user.disabled ? "disabled" : user.devboxEnabled ? "devbox" : "no devbox"}
                </span>
                <span className="ds-user-chevron">
                  <ChevronIcon direction="right" size={15} />
                </span>
              </div>
            ),
            detail: (
              <div className="ds-user-detail">
                <div className="ds-user-detail-head">
                  <span className="ds-avatar lg">{initials(user.name)}</span>
                  <div style={{ flex: 1 }}>
                    <div className="ds-user-detail-name">{user.name}</div>
                    <div className="ds-mono ds-muted">{user.email}</div>
                  </div>
                  {user.isOwner ? <span className="ds-chip accent">owner</span> : null}
                  <IconButton label="Back to users" onClick={() => setExpandedId(null)}>
                    <ChevronIcon direction="left" size={16} />
                  </IconButton>
                </div>
                <div className="ds-pane-grid" style={{ gridTemplateColumns: "1fr 1fr", marginTop: 16 }}>
                  <section className="ds-hud">
                    <div className="ds-hud-title"><span>Access</span></div>
                    <div className="ds-kv"><span>Region</span><strong>{(user.regionId ?? "—").toUpperCase()}</strong></div>
                    <div className="ds-kv"><span>Devbox</span><strong>{user.devboxEnabled ? "enabled" : "off"}</strong></div>
                    <div className="ds-kv"><span>Two-factor</span><strong>{user.twoFactorEnabled ? "on" : "off"}</strong></div>
                    <div className="ds-kv"><span>Status</span><strong>{user.disabled ? "disabled" : "active"}</strong></div>
                  </section>
                  <section className="ds-hud">
                    <div className="ds-hud-title">
                      <span>Usage</span>
                      <ChartLegend series={[{ key: "units", label: "Units" }]} />
                    </div>
                    <GlowingBarChart
                      height={150}
                      xKey="day"
                      data={["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day, i) => ({
                        day,
                        units: 20 + ((user.name.length * 7 + i * 13) % 60),
                      }))}
                      series={[{ key: "units", label: "Units" }]}
                    />
                  </section>
                </div>
              </div>
            ),
          }))}
        />
      </div>
    </div>
  );
}

function useSeries(nodes: ClusterNode[]) {
  return useMemo(() => {
    const categories = Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, "0")}:00`);
    const base = nodes.length ? nodes.reduce((s, n) => s + n.cpu, 0) / nodes.length : 35;
    const cpu = categories.map((_, i) => Math.round(base + Math.sin(i / 2.2) * 14 + (i % 5) * 2));
    const mem = categories.map((_, i) => Math.round(48 + Math.cos(i / 3) * 9 + (i % 3)));
    const net = categories.map((_, i) => Math.round(30 + Math.sin(i / 1.7 + 1) * 18 + 20));
    return { categories, cpu, mem, net };
  }, [nodes]);
}

function ClusterApp({ data }: { data: AdminData }) {
  const series = useSeries(data.nodes);
  const online = data.nodes.filter((n) => n.online).length;
  return (
    <div className="ds-pane-grid" style={{ gridTemplateColumns: "1.6fr 1fr" }}>
      <div className="ds-pane-grid">
        <section className="ds-hud">
          <div className="ds-hud-title">
            <span>Fleet telemetry · 24h</span>
            <span className="ds-hud-meta">{online}/{data.nodes.length} online</span>
          </div>
          <EChartsTelemetry
            height={230}
            unit="%"
            yMax={100}
            categories={series.categories}
            series={[
              { name: "CPU", data: series.cpu, area: true },
              { name: "Memory", data: series.mem },
              { name: "Network", data: series.net },
            ]}
          />
        </section>
        <section className="ds-hud">
          <div className="ds-hud-title"><span>Nodes</span></div>
          <table className="ds-table">
            <thead>
              <tr>
                <th>Host</th>
                <th>Region</th>
                <th>CPU</th>
                <th>Memory</th>
                <th className="num">State</th>
              </tr>
            </thead>
            <tbody>
              {data.nodes.map((node) => (
                <tr key={node.id}>
                  <td style={{ color: "var(--ds-text)" }} className="ds-mono">{node.hostname}</td>
                  <td>{node.regionId.toUpperCase()}</td>
                  <td style={{ width: 120 }}><MeterBar value={node.cpu} /></td>
                  <td style={{ width: 120 }}><MeterBar value={node.memory} tone="ok" /></td>
                  <td className="num"><span className={`ds-chip ${node.online ? "ok" : "warn"}`}>{node.online ? "online" : node.status}</span></td>
                </tr>
              ))}
              {data.nodes.length === 0 ? (
                <tr><td colSpan={5} className="ds-muted">No nodes reported</td></tr>
              ) : null}
            </tbody>
          </table>
        </section>
      </div>
      <div className="ds-pane-grid">
        <section className="ds-hud">
          <div className="ds-hud-title"><span>Node profile</span></div>
          <RadarTelemetryChart
            height={230}
            axisKey="axis"
            data={[
              { axis: "CPU", load: series.cpu.at(-1) ?? 0, cap: 80 },
              { axis: "Memory", load: series.mem.at(-1) ?? 0, cap: 85 },
              { axis: "Disk", load: 42, cap: 90 },
              { axis: "Network", load: series.net.at(-1) ?? 0, cap: 70 },
              { axis: "GPU", load: 36, cap: 75 },
            ]}
            series={[
              { key: "load", label: "Load" },
              { key: "cap", label: "Capacity", color: "var(--ds-chart-3)" },
            ]}
          />
        </section>
        <section className="ds-hud">
          <div className="ds-hud-title"><span>Requests</span></div>
          <EChartsTelemetry
            height={150}
            categories={series.categories.filter((_, i) => i % 2 === 0)}
            series={[{ name: "Requests", data: series.net.filter((_, i) => i % 2 === 0), kind: "bar" }]}
          />
        </section>
      </div>
    </div>
  );
}

function LogsApp({ data }: { data: AdminData }) {
  return (
    <table className="ds-table">
      <thead>
        <tr>
          <th>Time</th>
          <th>Level</th>
          <th>Source</th>
          <th>Message</th>
        </tr>
      </thead>
      <tbody>
        {data.logs.map((line) => (
          <tr key={line.id}>
            <td className="ds-mono">{line.loggedAt}</td>
            <td><span className={`ds-chip ${line.level === "error" ? "accent" : line.level === "warn" ? "warn" : ""}`}>{line.level}</span></td>
            <td className="ds-mono">{line.source}</td>
            <td style={{ color: "var(--ds-text)" }}>{line.message}</td>
          </tr>
        ))}
        {data.logs.length === 0 ? <tr><td colSpan={4} className="ds-muted">No log lines</td></tr> : null}
      </tbody>
    </table>
  );
}

function ReleasesApp({ data }: { data: AdminData }) {
  return (
    <table className="ds-table">
      <thead>
        <tr>
          <th>App</th>
          <th>Channel</th>
          <th className="num">Version</th>
        </tr>
      </thead>
      <tbody>
        {data.releases.map((row) => (
          <tr key={`${row.app}-${row.channel}`}>
            <td style={{ color: "var(--ds-text)" }}>{row.app}</td>
            <td className="ds-mono">{row.channel}</td>
            <td className="num">{row.version}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const POLICY_APPS: Array<{ id: string; name: string }> = [
  { id: "g3-code", name: "G3 Code" },
  { id: "explorer", name: "Explorer" },
  { id: "usage", name: "Usage" },
  { id: "connections", name: "Connections" },
  { id: "openbot", name: "OpenBot" },
];

function SettingsApp({ ctx, data }: { ctx: DesktopAppRenderContext; data: AdminData }) {
  const [tab, setTab] = useState<"policy" | "appearance" | "features">("policy");
  const enabled = ctx.policy.enabledAppIds;
  return (
    <div className="ds-settings">
      <nav className="ds-settings-nav">
        {(["policy", "features", "appearance"] as const).map((id) => (
          <button key={id} type="button" className={tab === id ? "is-active" : ""} onClick={() => setTab(id)}>
            {id === "policy" ? "Dev-box policy" : id === "features" ? "Features" : "Appearance"}
          </button>
        ))}
      </nav>
      <div>
        {tab === "policy" ? (
          <>
            <div className="ds-hud-title">
              <span>Apps on user desktops</span>
              <span className="ds-hud-meta">admin</span>
            </div>
            {POLICY_APPS.map((app) => {
              const on = enabled === null || enabled.includes(app.id);
              const locked = ctx.policy.lockedAppIds.includes(app.id);
              return (
                <div className="ds-setting-row" key={app.id}>
                  <span className="ds-setting-label">{app.name}</span>
                  <span style={{ display: "inline-flex", gap: 16, alignItems: "center" }}>
                    <span className="ds-lock">
                      <ShieldIcon size={13} />
                      <Toggle
                        label={`Lock ${app.name}`}
                        checked={locked}
                        onChange={(next) =>
                          ctx.setPolicy({
                            lockedAppIds: next
                              ? [...ctx.policy.lockedAppIds, app.id]
                              : ctx.policy.lockedAppIds.filter((id) => id !== app.id),
                          })
                        }
                      />
                    </span>
                    <Toggle
                      label={`Enable ${app.name}`}
                      checked={on}
                      onChange={(next) => {
                        const base = enabled ?? POLICY_APPS.map((a) => a.id);
                        ctx.setPolicy({ enabledAppIds: next ? [...new Set([...base, app.id])] : base.filter((id) => id !== app.id) });
                      }}
                    />
                  </span>
                </div>
              );
            })}
            <div className="ds-setting-row">
              <span className="ds-setting-label">Enforce theme</span>
              <Toggle
                label="Enforce Gaming theme"
                checked={ctx.policy.enforceThemeId === "gaming"}
                onChange={(next) => ctx.setPolicy({ enforceThemeId: next ? "gaming" : null })}
              />
            </div>
          </>
        ) : null}
        {tab === "features" ? (
          <>
            {data.features.map((feature) => (
              <div className="ds-setting-row" key={feature.id}>
                <span className="ds-setting-label ds-mono">{feature.id}</span>
                <Toggle label={feature.id} checked={feature.enabled} onChange={(next) => data.onToggleFeature(feature.id, next)} />
              </div>
            ))}
            {data.features.length === 0 ? <div className="ds-muted">No feature switches</div> : null}
          </>
        ) : null}
        {tab === "appearance" ? (
          <>
            <div className="ds-setting-row">
              <span className="ds-setting-label">Theme</span>
              <Segmented label="Admin theme" value={ctx.config.themeId} options={[{ value: "gaming", label: "Gaming" }]} onChange={(themeId) => ctx.setPrefs({ themeId })} />
            </div>
            <div className="ds-setting-row">
              <span className="ds-setting-label">Animate background</span>
              <Toggle label="Animate background" checked={!ctx.prefs.backdropPaused} onChange={(on) => ctx.setPrefs({ backdropPaused: !on })} />
            </div>
            <div className="ds-setting-row">
              <span className="ds-setting-label">Dock size</span>
              <Segmented
                label="Admin dock size"
                value={ctx.prefs.dockSize}
                options={[
                  { value: "compact", label: "Compact" },
                  { value: "regular", label: "Regular" },
                  { value: "large", label: "Large" },
                ]}
                onChange={(dockSize) => ctx.setPrefs({ dockSize })}
              />
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

export function adminApps(data: AdminData): DesktopShellApp[] {
  return [
    {
      id: "users",
      name: "Users",
      kind: "builtin",
      dockPlacement: "main",
      description: "Users",
      icon: <UsersLogo size={46} />,
      adminControllable: false,
      userPinnable: true,
      render: () => <UsersApp data={data} />,
    },
    {
      id: "cluster",
      name: "Cluster",
      kind: "builtin",
      dockPlacement: "main",
      description: "Cluster telemetry",
      icon: <ClusterLogo size={46} />,
      adminControllable: false,
      userPinnable: true,
      render: () => <ClusterApp data={data} />,
    },
    {
      id: "logs",
      name: "Logs",
      kind: "builtin",
      dockPlacement: "main",
      description: "Logs",
      icon: <LogsLogo size={46} />,
      adminControllable: false,
      userPinnable: true,
      render: () => <LogsApp data={data} />,
    },
    {
      id: "releases",
      name: "Releases",
      kind: "builtin",
      dockPlacement: "main",
      description: "Releases",
      icon: <ReleasesLogo size={46} />,
      adminControllable: false,
      userPinnable: true,
      render: () => <ReleasesApp data={data} />,
    },
    {
      id: "settings",
      name: "Settings",
      kind: "builtin",
      dockPlacement: "main",
      description: "Admin policy",
      icon: <SettingsLogo size={46} />,
      adminControllable: false,
      userPinnable: false,
      render: (ctx) => <SettingsApp ctx={ctx} data={data} />,
      info: "Policy set here governs user desktops. Locked apps cannot be unpinned by users.",
    },
    {
      id: "openbot",
      name: "OpenBot",
      kind: "external",
      dockPlacement: "companion",
      description: "Assistant",
      icon: <OpenBotLogo size={48} />,
      externalCommand: "openbot",
      adminControllable: false,
      userPinnable: false,
    },
  ];
}

export const defaultAdminPolicy: AdminDesktopPolicy = {
  enabledAppIds: null,
  lockedAppIds: ["g3-code"],
  appVersions: {},
  featureFlags: {},
  allowedThemeIds: null,
  enforceThemeId: null,
  regionLabel: "ROUSHDY",
  quotaSummary: null,
};

export { ActivityIcon, WifiIcon };
