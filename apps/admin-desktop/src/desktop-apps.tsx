import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import {
  ActivityIcon,
  ChartLegend,
  CloseIcon,
  MiniPowerBars,
  PowerBarMeter,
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
  twoFactorEnforced?: boolean;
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

export type UserAccessView = {
  regionId: string | null;
  devboxEnabled: boolean;
  apps: Array<{ appId: string; enabled: boolean; channel: string }>;
  quotas: Array<{ provider: string; period: string; limitUnits: number; usedUnits: number }>;
};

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
  regions: string[];
  loadUserAccess: (userId: string) => Promise<UserAccessView | null>;
  setUserQuota: (userId: string, provider: string, period: string, limitUnits: number) => Promise<void>;
  setUserRegion: (userId: string, regionId: string) => Promise<void>;
  setUserDevbox: (userId: string, enabled: boolean) => Promise<void>;
  setUserTwoFactor: (userId: string, enforced: boolean) => Promise<void>;
  setUserActive: (userId: string, active: boolean) => Promise<void>;
  setUserApp: (userId: string, appId: string, enabled: boolean) => Promise<void>;
  setUserChannel: (userId: string, appId: string, channel: string) => Promise<void>;
};

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

type SaveState = "idle" | "saving" | "saved" | "error";

const PROVIDERS: Array<{ id: string; label: string }> = [
  { id: "anthropic", label: "Claude" },
  { id: "openai", label: "Codex" },
  { id: "google", label: "Gemini" },
];

const FALLBACK_REGIONS = ["roushdy", "cairo", "alex"];

function seedLevel(user: AdminUser, index: number) {
  const base = (user.name.length * 11 + index * 23 + user.id.length * 7) % 60;
  return 30 + base;
}

function StatusRing(props: { tone: "ok" | "warn" | "off" }) {
  const color = props.tone === "ok" ? "var(--ds-ok)" : props.tone === "warn" ? "var(--ds-warn)" : "var(--ds-text-3)";
  return (
    <svg viewBox="0 0 46 46" aria-hidden="true">
      <path d="M10 2 H36 L44 10 V36 L36 44 H10 L2 36 V10 Z" fill="url(#none)" style={{ fill: "#14171E" }} stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
      <path d="M10 2 H36 L44 10 V36 L36 44 H10 L2 36 V10 Z" fill="none" stroke={color} strokeOpacity="0.85" strokeWidth="1.4" strokeDasharray="70 60" />
      <path d="M2 36 L10 44" stroke="var(--ds-accent)" strokeWidth="1.6" />
    </svg>
  );
}

function UserHud(props: { user: AdminUser; data: AdminData; onClose: () => void }) {
  const { user, data } = props;
  const [levels, setLevels] = useState<Record<string, number>>(() =>
    Object.fromEntries(PROVIDERS.map((p, i) => [p.id, seedLevel(user, i)])),
  );
  const [units, setUnits] = useState<Record<string, number | null>>({});
  const [region, setRegion] = useState<string | null>(user.regionId);
  const [devbox, setDevbox] = useState(user.devboxEnabled);
  const [twoFa, setTwoFa] = useState(Boolean(user.twoFactorEnforced));
  const [active, setActive] = useState(!user.disabled);
  const [channels, setChannels] = useState<Record<string, string>>({ t3code: "stable", openbot: "stable" });
  const [apps, setApps] = useState<Record<string, boolean>>({ t3code: true, openbot: true });
  const [save, setSave] = useState<SaveState>("idle");
  const regions = data.regions.length ? data.regions : FALLBACK_REGIONS;
  const quotaTimers = useRef<Record<string, number>>({});

  useEffect(() => {
    let cancelled = false;
    void data
      .loadUserAccess(user.id)
      .then((access) => {
        if (cancelled || !access) return;
        if (access.regionId !== undefined) setRegion(access.regionId);
        setDevbox(access.devboxEnabled);
        const nextLevels: Record<string, number> = {};
        const nextUnits: Record<string, number | null> = {};
        for (const quota of access.quotas) {
          if (quota.period !== "monthly" && nextUnits[quota.provider] !== undefined) continue;
          nextUnits[quota.provider] = quota.limitUnits;
          // Power level is the configured monthly limit: 100% = 100,000 units.
          nextLevels[quota.provider] = Math.max(0, Math.min(100, Math.round(quota.limitUnits / 1000)));
        }
        if (Object.keys(nextUnits).length) {
          setUnits((current) => ({ ...current, ...nextUnits }));
          setLevels((current) => ({ ...current, ...nextLevels }));
        }
        if (access.apps.length) {
          setChannels(Object.fromEntries(access.apps.map((a) => [a.appId, a.channel])));
          setApps(Object.fromEntries(access.apps.map((a) => [a.appId, a.enabled])));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [data, user.id]);

  async function persist(action: () => Promise<void>) {
    setSave("saving");
    try {
      await action();
      setSave("saved");
    } catch {
      setSave("error");
    }
  }

  function onQuota(provider: string, level: number) {
    setLevels((current) => ({ ...current, [provider]: level }));
    setUnits((current) => ({ ...current, [provider]: level * 1000 }));
    window.clearTimeout(quotaTimers.current[provider]);
    quotaTimers.current[provider] = window.setTimeout(() => {
      // Level maps onto the monthly provider quota limit (100% = 100,000 units).
      void persist(() => data.setUserQuota(user.id, provider, "monthly", level * 1000));
    }, 450);
  }

  const usage = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day, i) => ({
    day,
    units: 20 + ((user.name.length * 7 + i * 13) % 60),
  }));

  return (
    <div className="ds-uhud">
      <div className="ds-uhud-head">
        <span className="ds-pod-emblem" style={{ width: 54, height: 54 }}>
          <StatusRing tone={!active ? "off" : devbox ? "ok" : "warn"} />
          <span className="ds-pod-initials" style={{ fontSize: 17 }}>{initials(user.name)}</span>
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="ds-uhud-name">{user.name}</div>
          <div className="ds-mono ds-muted" style={{ fontSize: 12 }}>{user.email}</div>
        </div>
        {user.isOwner ? <span className="ds-chip accent">owner</span> : null}
        <span className={`ds-save-state ${save}`} aria-live="polite">
          {save === "saving" ? "Saving" : save === "saved" ? "Saved" : save === "error" ? "Not saved" : ""}
        </span>
        <IconButton label="Close user" onClick={props.onClose} className="ds-close">
          <CloseIcon size={16} />
        </IconButton>
      </div>

      <div className="ds-uhud-grid">
        <div className="ds-uhud-col">
          <section className="ds-hud">
            <div className="ds-hud-title">
              <span>AI quota</span>
              <span className="ds-hud-meta">monthly</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {PROVIDERS.map((provider) => {
                const level = levels[provider.id] ?? 0;
                const limit = units[provider.id];
                return (
                  <PowerBarMeter
                    key={provider.id}
                    label={provider.label}
                    value={level}
                    readout={
                      limit !== undefined && limit !== null
                        ? `${Math.round(level)}% · ${limit.toLocaleString()} u`
                        : `${Math.round(level)}%`
                    }
                    onChange={(next) => onQuota(provider.id, next)}
                  />
                );
              })}
            </div>
          </section>
          <section className="ds-hud">
            <div className="ds-hud-title"><span>Usage · 7 days</span></div>
            <GlowingBarChart height={118} xKey="day" data={usage} series={[{ key: "units", label: "Units" }]} />
          </section>
        </div>

        <div className="ds-uhud-col">
          <section className="ds-hud">
            <div className="ds-hud-title"><span>Region</span></div>
            <div className="ds-region-pills">
              {regions.map((id) => (
                <button
                  key={id}
                  type="button"
                  className={`ds-region-pill-btn ${region === id ? "is-selected" : ""}`}
                  onClick={() => {
                    setRegion(id);
                    void persist(() => data.setUserRegion(user.id, id));
                  }}
                >
                  {id.toUpperCase()}
                </button>
              ))}
            </div>
          </section>

          <section className="ds-hud">
            <div className="ds-hud-title"><span>Access</span></div>
            <div className="ds-setting-row">
              <span className="ds-setting-label">DevBox access</span>
              <Toggle
                label="DevBox access"
                checked={devbox}
                onChange={(next) => {
                  setDevbox(next);
                  void persist(() => data.setUserDevbox(user.id, next));
                }}
              />
            </div>
            <div className="ds-setting-row">
              <span className="ds-setting-label">2FA enforced</span>
              <Toggle
                label="2FA enforced"
                checked={twoFa}
                onChange={(next) => {
                  setTwoFa(next);
                  void persist(() => data.setUserTwoFactor(user.id, next));
                }}
              />
            </div>
            <div className="ds-setting-row" style={{ borderBottom: 0 }}>
              <span className="ds-setting-label">Account active</span>
              <Toggle
                label="Account active"
                checked={active}
                onChange={(next) => {
                  setActive(next);
                  void persist(() => data.setUserActive(user.id, next));
                }}
              />
            </div>
          </section>

          <section className="ds-hud">
            <div className="ds-hud-title"><span>Apps & channels</span></div>
            {[
              { id: "t3code", label: "G3 Code" },
              { id: "openbot", label: "OpenBot" },
            ].map((app) => (
              <div className="ds-setting-row" key={app.id}>
                <span className="ds-setting-label">
                  <Toggle
                    label={`${app.label} access`}
                    checked={apps[app.id] ?? true}
                    onChange={(next) => {
                      setApps((current) => ({ ...current, [app.id]: next }));
                      void persist(() => data.setUserApp(user.id, app.id, next));
                    }}
                  />
                  {app.label}
                </span>
                <Segmented
                  label={`${app.label} channel`}
                  value={channels[app.id] ?? "stable"}
                  options={[
                    { value: "stable", label: "Stable" },
                    { value: "beta", label: "Beta" },
                    { value: "canary", label: "Canary" },
                  ]}
                  onChange={(channel) => {
                    setChannels((current) => ({ ...current, [app.id]: channel }));
                    void persist(() => data.setUserChannel(user.id, app.id, channel));
                  }}
                />
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}

function UsersApp({ data }: { data: AdminData }) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const users = data.users.filter((u) => `${u.name} ${u.email}`.toLowerCase().includes(query.toLowerCase()));
  const expanded = users.find((u) => u.id === expandedId) ?? null;
  const [podLevels, setPodLevels] = useState<Record<string, number[]>>({});

  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      data.users.map(async (user) => {
        try {
          const access = await data.loadUserAccess(user.id);
          if (!access || !access.quotas.length) return null;
          const monthly = access.quotas.filter((q) => q.period === "monthly");
          const source = monthly.length ? monthly : access.quotas;
          const levels = PROVIDERS.map((provider) => {
            const quota = source.find((q) => q.provider === provider.id);
            if (!quota) return 0;
            return Math.max(0, Math.min(100, Math.round(quota.limitUnits / 1000)));
          });
          return [user.id, levels] as const;
        } catch {
          return null;
        }
      }),
    ).then((rows) => {
      if (cancelled) return;
      const next: Record<string, number[]> = {};
      for (const row of rows) if (row) next[row[0]] = [...row[1]];
      setPodLevels(next);
    });
    return () => {
      cancelled = true;
    };
  }, [data]);

  useEffect(() => {
    if (!expandedId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setExpandedId(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [expandedId]);

  return (
    <div className="ds-users">
      <div className="ds-users-bar">
        <div className="ds-users-count">
          <span className="ds-big">{data.users.length}</span>
          <span className="ds-hud-title">users</span>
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
      <LayoutGroup id="admin-users">
        <div className={`ds-pods ${expanded ? "has-expanded" : ""}`}>
          {users.length === 0 ? <div className="ds-empty">No users</div> : null}
          {users.map((user) => {
            const isExpanded = expanded?.id === user.id;
            const levels = podLevels[user.id] ?? PROVIDERS.map((_, i) => seedLevel(user, i));
            const avg = Math.round(levels.reduce((a, b) => a + b, 0) / levels.length);
            return (
              <div key={user.id} className={`ds-pod-slot ${isExpanded ? "is-expanded" : ""}`}>
                {isExpanded ? null : (
                  <motion.button
                    type="button"
                    layoutId={`admin-user-${user.id}`}
                    className="ds-pod"
                    style={{ borderRadius: 0 }}
                    transition={{ type: "spring", stiffness: 260, damping: 30, mass: 0.9 }}
                    onClick={() => setExpandedId(user.id)}
                    aria-label={`Open ${user.name}`}
                  >
                    <motion.span
                      className="ds-pod-inner"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1, transition: { delay: 0.1, duration: 0.2 } }}
                    >
                      <span className="ds-pod-top">
                        <span className="ds-pod-emblem">
                          <StatusRing tone={user.disabled ? "off" : user.devboxEnabled ? "ok" : "warn"} />
                          <span className="ds-pod-initials">{initials(user.name)}</span>
                        </span>
                        <span className="ds-pod-id">
                          <span className="ds-pod-name" style={{ display: "block" }}>{user.name}</span>
                          <span className="ds-pod-email" style={{ display: "block" }}>{user.email}</span>
                        </span>
                      </span>
                      <span className="ds-pod-bottom">
                        <span className="ds-pod-badges">
                          <span className="ds-chip">{(user.regionId ?? "—").toUpperCase()}</span>
                          <span className={`ds-chip ${user.disabled ? "warn" : user.devboxEnabled ? "ok" : ""}`}>
                            {user.disabled ? "disabled" : user.devboxEnabled ? "devbox" : "no devbox"}
                          </span>
                        </span>
                        <span className="ds-pod-power">
                          <MiniPowerBars values={levels} />
                          <span className="ds-pod-power-label">QUOTA {avg}%</span>
                        </span>
                      </span>
                    </motion.span>
                  </motion.button>
                )}
              </div>
            );
          })}
          <AnimatePresence>
            {expanded ? (
              <motion.div
                key={expanded.id}
                layoutId={`admin-user-${expanded.id}`}
                className="ds-pod-expanded"
                style={{ borderRadius: 14 }}
                transition={{ type: "spring", stiffness: 260, damping: 30, mass: 0.9 }}
              >
                <motion.div
                  className="ds-pod-expanded-inner"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1, transition: { delay: 0.16, duration: 0.24 } }}
                  exit={{ opacity: 0, transition: { duration: 0.08 } }}
                >
                  <UserHud user={expanded} data={data} onClose={() => setExpandedId(null)} />
                </motion.div>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      </LayoutGroup>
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
      info: "Each user is a spatial pod. Open one to set quota power, region, access, and channels.",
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
      info: "Fleet telemetry, node health, and request volume for the cluster.",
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
