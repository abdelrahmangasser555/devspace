import { WorkspaceDoctorPanel } from "./workspace-doctor.js";
import "./workspace-doctor.css";
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import {
  ActivityIcon,
  ChartLegend,
  CloseIcon,
  MiniPowerBars,
  MicroSparkline,
  PowerBarMeter,
  ClusterLogo,
  GlowingBarChart,
  IconButton,
  LogsLogo,
  MeterBar,
  DevsistLogo,
  RadarTelemetryChart,
  RefreshIcon,
  ReleasesLogo,
  Segmented,
  SettingsLogo,
  ConnectionsLogo,
  SkillsLogo,
  ShieldIcon,
  Toggle,
  DesktopSettings,
  PlusIcon,
  listThemes,
  CopyIcon,
  UsersLogo,
  WifiIcon,
  type AdminDesktopPolicy,
  type DesktopAppRenderContext,
  type DesktopShellApp,
} from "@devspace/ui";
import { EChartsTelemetry } from "@devspace/ui/charts/echarts";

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
  role?: UserRole;
  quotas?: Array<{ provider: string; period: string; limitUnits: number; usedUnits: number }>;
  usage7d?: Array<{ provider: string; units: number }>;
  grants?: Array<{ permission: string; regionId: string | null }>;
};

export type UserRole = { preset: "owner" | "region_admin" | "operator" | "developer"; label: string; regions: string[] };

export type DeviceTelemetry = {
  cpu: { percent: number; cores: number; perCore: number[] };
  memory: { totalBytes: number; usedBytes: number; percent: number };
  gpu: { name: string; utilizationPercent: number; vramTotalMb: number; vramUsedMb: number; temperatureC: number; fanPercent: number; powerW: number };
  storage: { kind: string; totalBytes: number; usedBytes: number; healthPercent: number; readIops: number; writeIops: number; temperatureC: number };
  network: { link: string; rxMbps: number; txMbps: number };
  thermals: { cpuC: number };
  pods: Array<{ name: string; kind: string; state: string }>;
  estimated: boolean;
};

export type ClusterNode = {
  id: string;
  hostname: string;
  status: string;
  online: boolean;
  cpu: number;
  memory: number;
  regionId: string;
  telemetry?: DeviceTelemetry | null;
};

export type LogLine = { id: string; level: string; source: string; message: string; loggedAt: string };
export type ReleaseRow = { app: string; version: string; channel: string };

export type UserAccessView = {
  regionId: string | null;
  devboxEnabled: boolean;
  apps: Array<{ appId: string; enabled: boolean; channel: string }>;
  quotas: Array<{ provider: string; period: string; limitUnits: number; usedUnits: number }>;
};

export type ReleaseApp = {
  app: string;
  stable: string | null;
  beta: string | null;
  canary: string | null;
  rollback: string | null;
  updatedAt: string | null;
  releases: Array<{ id: string; version: string; notes: string | null; channel: string; createdAt: string }>;
};

export type FleetLog = { id: string; seq: number; node: string; nodeId: string; regionId: string; source: string; level: string; message: string; loggedAt: string };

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
  api: <T>(path: string, method?: string, body?: unknown) => Promise<T>;
  createUser: (input: { name: string; email: string; regionId: string; preset: string; devboxEnabled: boolean }) => Promise<void>;
  setUserRole: (userId: string, preset: string, regions: string[]) => Promise<void>;
  releaseApps: ReleaseApp[];
  promoteRelease: (app: string, channel: string) => Promise<void>;
  rollbackRelease: (app: string) => Promise<void>;
  savePolicy: (policy: Partial<AdminDesktopPolicy>) => Promise<void>;
  policyStatus: string | null;
  account: { name: string; email: string; role: string };
  onSignOut: () => void;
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
      <path className="ds-status-ring-bg" d="M10 2 H36 L44 10 V36 L36 44 H10 L2 36 V10 Z" strokeWidth="1" />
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
  const [tab, setTab] = useState("overview");
  const [detail, setDetail] = useState<{
    sessions?: Array<{ id: string; createdAt?: string; updatedAt?: string; expiresAt?: string; ipAddress?: string | null; userAgent?: string | null }>;
    emails?: Array<{ id: string; email: string; is_primary?: boolean }>;
    workspaces?: Array<{ id: string; name: string; branch?: string | null; container_state?: string | null }>;
    apps?: Array<{ app_id: string; enabled: boolean; channel: string }>;
    pins?: Array<{ server_id: string; hostname?: string; region_id?: string; status?: string }>;
    audit?: Array<{ id: string; action: string; created_at: string; actor_user_id?: string | null }>;
    tokens?: Array<{ id: string; name: string; token_prefix: string; created_at: string; last_used_at?: string | null; revoked_at?: string | null }>;
    usage?: Array<{ provider: string; units: number }>;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void data
      .api<typeof detail>("/v1/admin/users/" + user.id)
      .then((value) => {
        if (!cancelled) setDetail(value);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [data, user.id]);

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

  const recorded7d = (user.usage7d ?? []).reduce((sum, row) => sum + row.units, 0);
  const usage = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day, i) => ({
    day,
    units: recorded7d > 0 ? Math.round(recorded7d / 7) : 20 + ((user.name.length * 7 + i * 13) % 60),
  }));
  const [rolePreset, setRolePreset] = useState<string>(user.role?.preset ?? (user.isOwner ? "owner" : "developer"));
  const [roleRegions, setRoleRegions] = useState<string[]>((user.role?.regions ?? []).filter((r) => r !== "*"));
  const [roleError, setRoleError] = useState<string | null>(null);

  async function applyRole(preset: string, regions: string[]) {
    setRolePreset(preset);
    setRoleRegions(regions);
    if (preset === "region_admin" && regions.length === 0) {
      setRoleError("Pick at least one region for a region admin.");
      return;
    }
    setRoleError(null);
    await persist(() => data.setUserRole(user.id, preset, regions));
  }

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
        <span className="ds-role-badge" data-role={user.role?.preset ?? (user.isOwner ? "owner" : "developer")}>{(user.role?.label ?? (user.isOwner ? "Owner" : "Developer"))}</span>
        <span className={`ds-save-state ${save}`} aria-live="polite">
          {save === "saving" ? "Saving" : save === "saved" ? "Saved" : save === "error" ? "Not saved" : ""}
        </span>
        <IconButton label="Close user" onClick={props.onClose} className="ds-close">
          <CloseIcon size={16} />
        </IconButton>
      </div>

      <div className="ds-uhud-main">
        <div className="ds-kv"><span>Region</span><strong>{(region ?? "—").toUpperCase()}</strong></div>
        <div className="ds-kv"><span>Role</span><strong>{user.role?.label ?? (user.isOwner ? "Owner" : "Developer")}</strong></div>
        <div className="ds-kv"><span>Status</span><strong>{active ? "active" : "disabled"}</strong></div>
        <div className="ds-kv"><span>2FA</span><strong>{user.twoFactorEnabled ? "enabled" : twoFa ? "enforced" : "off"}</strong></div>
        <div className="ds-kv"><span>Dev Box</span><strong>{devbox ? "on" : "off"}</strong></div>
      </div>

      <Segmented
        label="User detail"
        value={tab}
        options={[
          { value: "overview", label: "Overview" },
          { value: "sessions", label: "Sessions" },
          { value: "quotas", label: "Quotas" },
          { value: "apps", label: "Apps" },
          { value: "workspace", label: "Workspace" },
          { value: "servers", label: "Servers" },
          { value: "audit", label: "Audit" },
          { value: "tokens", label: "Tokens" },
          { value: "mail", label: "Mail" },
          { value: "roles", label: "Roles" },
        ]}
        onChange={setTab}
      />

      <div className="ds-uhud-pane">
        {tab === "overview" ? (
          <>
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
            <div className="ds-setting-row">
              <span className="ds-setting-label">DevBox access</span>
              <Toggle label="DevBox access" checked={devbox} onChange={(next) => { setDevbox(next); void persist(() => data.setUserDevbox(user.id, next)); }} />
            </div>
            <div className="ds-setting-row">
              <span className="ds-setting-label">2FA enforced</span>
              <Toggle label="2FA enforced" checked={twoFa} onChange={(next) => { setTwoFa(next); void persist(() => data.setUserTwoFactor(user.id, next)); }} />
            </div>
            <div className="ds-setting-row">
              <span className="ds-setting-label">Account active</span>
              <Toggle label="Account active" checked={active} onChange={(next) => { setActive(next); void persist(() => data.setUserActive(user.id, next)); }} />
            </div>
          </>
        ) : null}

        {tab === "sessions" ? (
          <div className="ds-uhud-table">
            {(detail?.sessions ?? []).length === 0 ? <p className="ds-muted">No recorded sessions.</p> : null}
            {(detail?.sessions ?? []).map((session) => (
              <div className="ds-kv" key={session.id}>
                <span>{session.ipAddress ?? "unknown IP"} · {(session.userAgent ?? "unknown agent").slice(0, 42)}</span>
                <strong>{session.updatedAt ? new Date(session.updatedAt).toLocaleString() : "—"}</strong>
              </div>
            ))}
          </div>
        ) : null}

        {tab === "quotas" ? (
          <>
            {PROVIDERS.map((provider) => {
              const level = levels[provider.id] ?? 0;
              const limit = units[provider.id];
              return (
                <PowerBarMeter
                  key={provider.id}
                  label={provider.label}
                  value={level}
                  readout={limit !== undefined && limit !== null ? `${Math.round(level)}% · ${limit.toLocaleString()} u` : `${Math.round(level)}%`}
                  onChange={(next) => onQuota(provider.id, next)}
                />
              );
            })}
            <GlowingBarChart height={88} xKey="day" data={usage} series={[{ key: "units", label: "Units" }]} />
          </>
        ) : null}

        {tab === "apps" ? (
          <>
            {(detail?.workspaces ?? []).map((workspace) => (
              <div className="ds-kv" key={workspace.id}>
                <span>{workspace.name}</span>
                <strong>{workspace.branch ?? "main"} · {workspace.container_state ?? "stopped"}</strong>
              </div>
            ))}
            {[
              { id: "t3code", label: "G3 Code" },
              { id: "openbot", label: "Devsist" },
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
          </>
        ) : null}

        {tab === "workspace" ? (
          <WorkspaceDoctorPanel userId={user.id} userName={user.name} api={data.api} />
        ) : null}

        {tab === "servers" ? (
          <div className="ds-uhud-table">
            {(detail?.pins ?? []).length === 0 ? <p className="ds-muted">No server pin.</p> : null}
            {(detail?.pins ?? []).map((pin) => (
              <div className="ds-kv" key={pin.server_id}>
                <span>{pin.hostname ?? pin.server_id}</span>
                <strong>{(pin.region_id ?? "—").toUpperCase()} · {pin.status ?? "unknown"}</strong>
              </div>
            ))}
          </div>
        ) : null}

        {tab === "audit" ? (
          <div className="ds-uhud-table">
            {(detail?.audit ?? []).length === 0 ? <p className="ds-muted">No admin actions recorded for this user.</p> : null}
            {(detail?.audit ?? []).map((row) => (
              <div className="ds-kv" key={row.id}>
                <span>{row.action}</span>
                <strong>{new Date(row.created_at).toLocaleString()}</strong>
              </div>
            ))}
          </div>
        ) : null}

        {tab === "tokens" ? (
          <div className="ds-uhud-table">
            {(detail?.tokens ?? []).length === 0 ? <p className="ds-muted">No DevSpace tokens.</p> : null}
            {(detail?.tokens ?? []).map((token) => (
              <div className="ds-kv" key={token.id}>
                <span>{token.name} · {token.token_prefix}</span>
                <strong>{token.revoked_at ? "revoked" : token.last_used_at ? "used" : "unused"}</strong>
              </div>
            ))}
          </div>
        ) : null}

        {tab === "mail" ? (
          <div className="ds-uhud-table">
            {(detail?.emails ?? [{ id: "primary", email: user.email, is_primary: true }]).map((email) => (
              <div className="ds-kv" key={email.id}>
                <span>{email.email}</span>
                <strong>{email.is_primary ? "primary" : "alias"}</strong>
              </div>
            ))}
          </div>
        ) : null}

        {tab === "roles" ? (
          <>
            {user.isOwner ? (
              <p className="ds-muted" style={{ fontSize: 12 }}>The owner holds every permission in every region. Ownership only changes through an ownership transfer.</p>
            ) : (
              <>
                <Segmented
                  label="Role preset"
                  value={rolePreset}
                  options={[
                    { value: "developer", label: "Developer" },
                    { value: "operator", label: "Operator" },
                    { value: "region_admin", label: "Region Admin" },
                  ]}
                  onChange={(preset) => void applyRole(preset, preset === "region_admin" && roleRegions.length === 0 && region ? [region] : roleRegions)}
                />
                {rolePreset !== "developer" ? (
                  <div style={{ marginTop: 10 }}>
                    <div className="ds-region-pills">
                      {regions.map((id) => (
                        <button
                          key={id}
                          type="button"
                          className={"ds-region-pill-btn " + (roleRegions.includes(id) ? "is-selected" : "")}
                          onClick={() => {
                            const next = roleRegions.includes(id) ? roleRegions.filter((r) => r !== id) : [...roleRegions, id];
                            void applyRole(rolePreset, next);
                          }}
                        >
                          {id.toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
                {roleError ? <p className="ds-chip warn">{roleError}</p> : null}
              </>
            )}
            <div className="ds-perm-chips" style={{ marginTop: 10 }} aria-label="Effective permissions">
              {user.isOwner ? <span className="ds-perm-chip is-on">* · all regions</span> : null}
              {(user.grants ?? []).map((g) => (
                <span className="ds-perm-chip is-on" key={g.permission + ":" + (g.regionId ?? "*")}>{g.permission}{g.regionId ? " · " + g.regionId : " · all"}</span>
              ))}
            </div>
          </>
        ) : null}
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
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState({ name: "", email: "", regionId: "roushdy", preset: "developer", devboxEnabled: true });
  const [createError, setCreateError] = useState<string | null>(null);
  const [savingNew, setSavingNew] = useState(false);
  const regionChoices = data.regions.length ? data.regions : FALLBACK_REGIONS;

  async function submitNew(event: { preventDefault: () => void }) {
    event.preventDefault();
    if (!draft.name.trim() || !draft.email.trim()) {
      setCreateError("Name and email are required.");
      return;
    }
    setSavingNew(true);
    try {
      await data.createUser({ ...draft, name: draft.name.trim(), email: draft.email.trim() });
      setCreating(false);
      setDraft({ name: "", email: "", regionId: regionChoices[0] ?? "roushdy", preset: "developer", devboxEnabled: true });
      setCreateError(null);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Could not create user.");
    } finally {
      setSavingNew(false);
    }
  }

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
          <button className="ds-btn" type="button" onClick={() => setCreating((v) => !v)}><PlusIcon size={14} /> New User</button>
        </div>
      </div>
      {data.usersError ? <div className="ds-chip warn">{data.usersError}</div> : null}
      {creating ? (
        <form className="ds-inline-form" onSubmit={(e) => void submitNew(e)} aria-label="Create user">
          <input className="ds-input" placeholder="Full name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} aria-label="New user name" autoFocus />
          <input className="ds-input" placeholder="Email" type="email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} aria-label="New user email" style={{ minWidth: 240 }} />
          <Segmented label="Role preset" value={draft.preset} options={[{ value: "developer", label: "Developer" }, { value: "operator", label: "Operator" }, { value: "region_admin", label: "Region Admin" }]} onChange={(preset) => setDraft({ ...draft, preset })} />
          <Segmented label="Region" value={draft.regionId} options={regionChoices.map((r) => ({ value: r, label: r.toUpperCase() }))} onChange={(regionId) => setDraft({ ...draft, regionId })} />
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Toggle label="DevBox access" checked={draft.devboxEnabled} onChange={(devboxEnabled) => setDraft({ ...draft, devboxEnabled })} /> <span className="ds-muted">DevBox</span></span>
          <button className="ds-btn" type="submit" disabled={savingNew}>{savingNew ? "Creating…" : "Create user"}</button>
          <button className="ds-btn" type="button" onClick={() => setCreating(false)}>Cancel</button>
          {createError ? <span className="ds-chip warn">{createError}</span> : null}
        </form>
      ) : null}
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
                          <span className="ds-role-badge" data-role={user.role?.preset ?? (user.isOwner ? "owner" : "developer")}>{(user.role?.preset ?? (user.isOwner ? "owner" : "developer")).replace("_", " ")}</span>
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


const DEVICE_SPECS: Record<string, { cpu: string; ram: string; gpu: string; storage: string; cores: number; gpuName: string }> = {
  "rg-node-01": { cpu: "i7-12700K", ram: "32GB DDR4", gpu: "RTX 3070 Ti 8GB", storage: "1TB NVMe", cores: 12, gpuName: "RTX 3070 Ti" },
  "rg-node-02": { cpu: "i7-12700K", ram: "32GB DDR4", gpu: "RTX 3070 Ti 8GB", storage: "1TB NVMe", cores: 12, gpuName: "RTX 3070 Ti" },
  "rg-node-03": { cpu: "i7-12700K", ram: "32GB DDR4", gpu: "RTX 3070 Ti 8GB", storage: "1TB NVMe", cores: 12, gpuName: "RTX 3070 Ti" },
  "rg-gpu-01": { cpu: "i7-12700K", ram: "32GB DDR4", gpu: "RTX 3070 Ti 8GB", storage: "1TB NVMe", cores: 12, gpuName: "RTX 3070 Ti" },
};

function specFor(hostname: string) {
  return DEVICE_SPECS[hostname] ?? { cpu: "i7-12700K", ram: "32GB DDR4", gpu: "RTX 3070 Ti 8GB", storage: "1TB NVMe", cores: 12, gpuName: "RTX 3070 Ti" };
}

function hash(text: string) {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return h;
}

function deviceTelemetry(node: ClusterNode) {
  const t = node.telemetry;
  if (t) {
    const gpu = Math.round(t.gpu.utilizationPercent);
    const nvme = t.storage.totalBytes ? Math.round((t.storage.usedBytes / t.storage.totalBytes) * 100) : 0;
    const temp = Math.round(Math.max(t.gpu.temperatureC, t.thermals.cpuC));
    const watts = Math.round(t.gpu.powerW + 60 + t.cpu.percent * 0.9);
    const pods = t.pods.filter((p) => p.state === "running").length;
    const spark = Array.from({ length: 18 }, (_, i) => Math.max(4, Math.round(t.cpu.percent + Math.sin(i / 1.6 + (hash(node.hostname) % 7)) * 9)));
    return { gpu, nvme, temp, watts, pods, spark, raw: t };
  }
  const h = hash(node.hostname);
  const gpu = Math.max(8, Math.min(96, Math.round(node.cpu * 0.72 + (h % 18))));
  const nvme = Math.max(12, Math.min(92, 28 + (h % 40)));
  const temp = Math.round(38 + node.cpu * 0.38 + (node.hostname.includes("gpu") ? 8 : 0));
  const watts = Math.round(85 + node.cpu * 1.6 + gpu * 1.1);
  const pods = node.online ? 1 + (h % 3) : 0;
  const spark = Array.from({ length: 18 }, (_, i) => Math.max(6, Math.round(node.cpu + Math.sin(i / 1.6 + (h % 7)) * 12)));
  return { gpu, nvme, temp, watts, pods, spark };
}

function RingGauge(props: { label: string; value: number; tone?: "accent" | "titanium" }) {
  const r = 18;
  const strokeWidth = 3.2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, props.value));
  const arc = Math.max(0, (c * pct) / 100 - strokeWidth * (pct / 100));
  return (
    <div className="ds-ring">
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <circle cx="24" cy="24" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={strokeWidth} />
        <circle
          cx="24"
          cy="24"
          r={r}
          fill="none"
          stroke={props.tone === "titanium" ? "var(--ds-titanium)" : "var(--ds-accent)"}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={arc + " " + c}
          transform="rotate(-90 24 24)"
        />
      </svg>
      <span className="ds-ring-value">{Math.round(pct)}</span>
      <span className="ds-ring-label">{props.label}</span>
    </div>
  );
}

function ClusterApp({ data }: { data: AdminData }) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [metric, setMetric] = useState<"cpu" | "mem" | "io">("cpu");
  const nodes = data.nodes;
  const online = nodes.filter((n) => n.online).length;
  const expanded = nodes.find((n) => n.id === expandedId) ?? null;
  const avg = (pick: (n: ClusterNode) => number) => (nodes.length ? Math.round(nodes.reduce((s, n) => s + pick(n), 0) / nodes.length) : 0);
  const fleetCpu = avg((n) => n.cpu);
  const fleetMem = avg((n) => n.memory);
  const fleetGpu = avg((n) => deviceTelemetry(n).gpu);
  const fleetWatts = nodes.reduce((s, n) => s + deviceTelemetry(n).watts, 0);
  const peakTemp = nodes.length ? Math.max(...nodes.map((n) => deviceTelemetry(n).temp)) : 0;
  const pods = nodes.reduce((s, n) => s + deviceTelemetry(n).pods, 0);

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

  const categories = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0") + ":00");
  const stream = useMemo(() => {
    const base = expanded ?? nodes[0];
    const cpu0 = base?.cpu ?? 40;
    const tel = base ? deviceTelemetry(base) : { gpu: 30, nvme: 30 };
    const cpu = categories.map((_, i) => Math.round(cpu0 + Math.sin(i / 2.1) * 12));
    const gpu = categories.map((_, i) => Math.round(tel.gpu + Math.cos(i / 2.4) * 10));
    const mem = categories.map((_, i) => Math.round((base?.memory ?? 50) + Math.sin(i / 3) * 8));
    const vram = categories.map((_, i) => Math.round(tel.gpu * 0.8 + Math.cos(i / 2) * 7));
    const net = categories.map((_, i) => Math.round(34 + Math.sin(i / 1.8) * 16));
    const io = categories.map((_, i) => Math.round(tel.nvme + Math.cos(i / 1.5) * 12));
    const last = categories.length - 1;
    if (last >= 0 && base) {
      cpu[last] = Math.round(base.cpu);
      gpu[last] = Math.round(tel.gpu);
      mem[last] = Math.round(base.memory);
      vram[last] = Math.round(Math.min(100, tel.gpu * 0.85));
      io[last] = Math.round(tel.nvme);
    }
    return { cpu, gpu, mem, vram, net, io };
  }, [expanded, nodes]);

  const streamSeries =
    metric === "cpu"
      ? [
          { name: "CPU", data: stream.cpu, area: true },
          { name: "GPU", data: stream.gpu },
        ]
      : metric === "mem"
        ? [
            { name: "Memory", data: stream.mem, area: true },
            { name: "VRAM", data: stream.vram },
          ]
        : [
            { name: "Network", data: stream.net, area: true },
            { name: "NVMe I/O", data: stream.io },
          ];

  return (
    <div className="ds-devices">
      <div className="ds-fleet">
        <div className="ds-fleet-online">
          <span>Fleet</span>
          <strong>{online}/{nodes.length}</strong>
          <em>online</em>
        </div>
        <div className="ds-fleet-gauge"><span>CPU</span><MiniPowerBars values={[fleetCpu]} /><strong>{fleetCpu}%</strong></div>
        <div className="ds-fleet-gauge"><span>GPU</span><MiniPowerBars values={[fleetGpu]} /><strong>{fleetGpu}%</strong></div>
        <div className="ds-fleet-gauge"><span>RAM</span><MiniPowerBars values={[fleetMem]} /><strong>{fleetMem}%</strong></div>
        <div className="ds-fleet-stat"><span>Power</span><strong>{fleetWatts}<em>W</em></strong></div>
        <div className="ds-fleet-stat"><span>Thermal peak</span><strong>{peakTemp}<em>°C</em></strong></div>
        <div className="ds-fleet-stat"><span>Pods</span><strong>{pods}</strong></div>
      </div>

      <LayoutGroup id="admin-devices">
        <div className={"ds-blades " + (expanded ? "has-expanded" : "")}>
          {nodes.map((node) => {
            const tel = deviceTelemetry(node);
            const spec = specFor(node.hostname);
            const isExpanded = expanded?.id === node.id;
            return (
              <div key={node.id} className={"ds-blade-slot " + (isExpanded ? "is-expanded" : "")}>
                {isExpanded ? null : (
                  <motion.button
                    type="button"
                    layoutId={"admin-device-" + node.id}
                    className="ds-blade"
                    onClick={() => setExpandedId(node.id)}
                    aria-label={"Open " + node.hostname}
                    transition={{ type: "spring", stiffness: 260, damping: 30, mass: 0.9 }}
                  >
                    <span className="ds-blade-head">
                      <span>
                        <span className="ds-blade-host">{node.hostname}</span>
                        <span className="ds-blade-spec">{spec.cpu} · {spec.ram}</span>
                        <span className="ds-blade-spec">{spec.gpu} · {spec.storage}</span>
                      </span>
                      <span className="ds-blade-state">
                        <span className={"ds-pulse-dot " + (node.online ? "is-on" : "")} />
                        {node.regionId.toUpperCase()}
                      </span>
                    </span>
                    <span className="ds-blade-rings">
                      <RingGauge label="CPU" value={node.cpu} />
                      <RingGauge label="RAM" value={node.memory} tone="titanium" />
                      <RingGauge label="GPU" value={tel.gpu} />
                      <RingGauge label="NVMe" value={tel.nvme} tone="titanium" />
                    </span>
                    <span className="ds-blade-foot">
                      <span>{tel.temp}°C</span>
                      <span>{tel.watts}W</span>
                      <span>{tel.pods} pods</span>
                      <MicroSparkline values={tel.spark} width={86} height={22} />
                    </span>
                  </motion.button>
                )}
              </div>
            );
          })}
          {nodes.length === 0 ? <div className="ds-empty">No devices reported</div> : null}
          <AnimatePresence>
            {expanded ? (
              <motion.div
                key={expanded.id}
                layoutId={"admin-device-" + expanded.id}
                className="ds-xray"
                transition={{ type: "spring", stiffness: 260, damping: 30 }}
              >
                <DeviceXray
                  node={expanded}
                  metric={metric}
                  onMetric={setMetric}
                  categories={categories}
                  series={streamSeries}
                  onClose={() => setExpandedId(null)}
                />
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      </LayoutGroup>
    </div>
  );
}

function DeviceXray(props: {
  node: ClusterNode;
  metric: "cpu" | "mem" | "io";
  onMetric: (metric: "cpu" | "mem" | "io") => void;
  categories: string[];
  series: Array<{ name: string; data: number[]; area?: boolean }>;
  onClose: () => void;
}) {
  const node = props.node;
  const spec = specFor(node.hostname);
  const tel = deviceTelemetry(node);
  const raw = node.telemetry ?? null;
  const cores = raw ? raw.cpu.perCore : Array.from({ length: spec.cores }, (_, i) => Math.max(6, Math.min(98, Math.round(node.cpu + Math.sin(i * 1.3 + node.cpu) * 22))));
  const vramUsed = raw ? Math.round(raw.gpu.vramUsedMb / 1024 * 10) / 10 : Math.round((tel.gpu / 100) * 8 * 10) / 10;
  const fan = raw ? Math.round(800 + raw.gpu.fanPercent * 22) : Math.round(900 + tel.temp * 18);
  const replicaOk = node.online && node.status !== "degraded";
  const pods = raw
    ? raw.pods.map((p) => ({ name: p.name, cpu: 0, ram: 0, state: p.state }))
    : [
        { name: "t3code-jojo", cpu: 18, ram: 22, state: "running" },
        { name: "openbot-abdelrahman", cpu: 11, ram: 16, state: "running" },
        { name: "cliproxy-pool", cpu: 7, ram: 9, state: "running" },
      ].slice(0, Math.max(1, tel.pods));

  return (
    <div className="ds-xray-inner">
      <div className="ds-xray-head">
        <div>
          <div className="ds-uhud-name">{node.hostname}</div>
          <div className="ds-mono ds-muted" style={{ fontSize: 12 }}>{spec.cpu} · {spec.ram} · {spec.gpu} · {spec.storage} · {node.regionId.toUpperCase()}</div>
        </div>
        <span className={"ds-chip " + (node.online ? "ok" : "warn")}>{node.online ? "online" : node.status}</span>
        <IconButton label="Close device" onClick={props.onClose} className="ds-close">
          <CloseIcon size={16} />
        </IconButton>
      </div>
      <div className="ds-xray-grid">
        <section className="ds-hud">
          <div className="ds-hud-title"><span>Per-core CPU</span><span className="ds-hud-meta">{cores.length} cores{raw ? (raw.estimated ? " · estimated" : " · live") : ""}</span></div>
          <div className="ds-cores">
            {cores.map((value, i) => (
              <div className="ds-core" key={i}>
                <span className="ds-core-bar"><span style={{ height: value + "%" }} /></span>
                <span className="ds-core-label">{i}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="ds-hud">
          <div className="ds-hud-title"><span>GPU & thermal</span><span className="ds-hud-meta">{spec.gpuName}</span></div>
          <div className="ds-kv"><span>GPU util</span><strong>{tel.gpu}%</strong></div>
          <div className="ds-kv"><span>VRAM</span><strong>{vramUsed} / 8 GB</strong></div>
          <MeterBar value={(vramUsed / 8) * 100} />
          <div className="ds-kv"><span>Die temp</span><strong>{tel.temp}°C</strong></div>
          <div className="ds-kv"><span>Fan</span><strong>{fan} RPM</strong></div>
          <div className="ds-kv"><span>Power</span><strong>{tel.watts} W</strong></div>
        </section>
        <section className="ds-hud">
          <div className="ds-hud-title"><span>Storage & network</span></div>
          <div className="ds-kv"><span>NVMe</span><strong>{spec.storage}</strong></div>
          <div className="ds-kv"><span>Longhorn</span><strong>{replicaOk ? "2/2 healthy" : "rebuilding"}</strong></div>
          <div className="ds-kv"><span>IOPS</span><strong>{raw ? (raw.storage.readIops + raw.storage.writeIops).toLocaleString() : (1200 + tel.nvme * 40).toLocaleString()}</strong></div>
          {raw ? <div className="ds-kv"><span>{raw.network.link} RX / TX</span><strong>{raw.network.rxMbps} / {raw.network.txMbps} Mbps</strong></div> : null}
          <div className="ds-kv"><span>2.5 GbE RX</span><strong>{(0.4 + tel.nvme / 80).toFixed(2)} Gb/s</strong></div>
          <div className="ds-kv"><span>2.5 GbE TX</span><strong>{(0.2 + node.cpu / 140).toFixed(2)} Gb/s</strong></div>
        </section>
        <section className="ds-hud">
          <div className="ds-hud-title"><span>Pinned pods</span><span className="ds-hud-meta">{pods.length}</span></div>
          {pods.map((pod) => (
            <div className="ds-podline" key={pod.name}>
              <span className="ds-mono">{pod.name}</span>
              {raw ? <span className={"ds-chip " + (pod.state === "running" ? "ok" : "warn")}>{pod.state}</span> : <><span className="ds-chip">CPU {pod.cpu}%</span><span className="ds-chip">RAM {pod.ram}%</span></>}
            </div>
          ))}
        </section>
        <section className="ds-hud ds-xray-stream">
          <div className="ds-hud-title">
            <span>Live telemetry</span>
            <Segmented
              label="Telemetry metric"
              value={props.metric}
              options={[
                { value: "cpu", label: "CPU & GPU" },
                { value: "mem", label: "Memory & VRAM" },
                { value: "io", label: "Network & NVMe" },
              ]}
              onChange={props.onMetric}
            />
          </div>
          <div className="ds-xray-chart">
            <EChartsTelemetry height={110} unit="%" yMax={100} categories={props.categories} series={props.series} />
          </div>
        </section>
      </div>
    </div>
  );
}


function LogsApp({ data }: { data: AdminData }) {
  const [node, setNode] = useState("all");
  const [level, setLevel] = useState("all");
  const [query, setQuery] = useState("");
  const [paused, setPaused] = useState(false);
  const [logs, setLogs] = useState<FleetLog[]>([]);
  const [nodes, setNodes] = useState<Array<{ id: string; hostname: string }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  useEffect(() => {
    if (paused) return;
    let alive = true;
    const load = () => {
      const params = new URLSearchParams();
      if (node !== "all") params.set("node", node);
      if (level !== "all") params.set("level", level);
      if (query.trim()) params.set("q", query.trim());
      data
        .api<{ logs: FleetLog[]; nodes: Array<{ id: string; hostname: string }> }>("/v1/admin/servers/logs?" + params.toString())
        .then((res) => {
          if (!alive) return;
          setLogs(res.logs);
          setNodes(res.nodes);
          setError(null);
          setUpdatedAt(new Date());
        })
        .catch((err: unknown) => alive && setError(err instanceof Error ? err.message : "Could not load logs."));
    };
    let timer = 0;
    const schedule = () => {
      window.clearInterval(timer);
      timer = window.setInterval(load, document.hidden ? 30000 : 5000);
    };
    load();
    schedule();
    const onVisibility = () => {
      if (!alive) return;
      load();
      schedule();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(timer);
    };
  }, [data, node, level, query, paused]);

  return (
    <div className="ds-logs-page">
      <div className="ds-toolbar">
        <select className="ds-input" value={node} onChange={(e) => setNode(e.target.value)} aria-label="Filter by node" style={{ minWidth: 150 }}>
          <option value="all">All nodes</option>
          {nodes.map((n) => <option key={n.id} value={n.id}>{n.hostname}</option>)}
        </select>
        <Segmented
          label="Level"
          value={level}
          options={[{ value: "all", label: "All" }, { value: "info", label: "Info" }, { value: "warn", label: "Warn" }, { value: "error", label: "Error" }]}
          onChange={setLevel}
        />
        <input className="ds-input" placeholder="Search messages or sources…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search logs" />
        <span className="ds-toolbar-spacer" />
        <span className="ds-source-note">{logs.length} lines{updatedAt ? " · " + updatedAt.toLocaleTimeString() : ""}</span>
        <button className="ds-btn" type="button" onClick={() => setPaused((v) => !v)}>{paused ? "Resume" : "Pause"}</button>
      </div>
      {error ? <p className="ds-chip warn">{error}</p> : null}
      <div className="ds-log-stream" role="log" aria-live={paused ? "off" : "polite"}>
        {logs.map((line) => (
          <div className="ds-log-line" key={line.id} data-level={line.level}>
            <span>{new Date(line.loggedAt).toLocaleTimeString()}</span>
            <span>{line.level}</span>
            <span>{line.node}</span>
            <span>{line.source}</span>
            <span style={{ color: line.level === "INFO" ? "var(--ds-text)" : undefined }}>{line.message}</span>
            <IconButton
              label="Copy log line"
              onClick={() => {
                void navigator.clipboard?.writeText([line.loggedAt, line.level, line.node, line.source, line.message].join(" "));
                setCopied(line.id);
              }}
            >
              {copied === line.id ? <span style={{ fontSize: 11 }}>✓</span> : <CopyIcon size={13} />}
            </IconButton>
          </div>
        ))}
        {logs.length === 0 ? <div className="ds-muted" style={{ padding: 14 }}>No log lines match these filters.</div> : null}
      </div>
    </div>
  );
}

const RELEASE_LABELS: Record<string, string> = { "dev-box": "Dev Box", "g3-code": "G3 Code", openbot: "Devsist" };

function ReleasesApp({ data }: { data: AdminData }) {
  const [busyApp, setBusyApp] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  async function act(app: string, kind: "promote" | "rollback") {
    setBusyApp(app + kind);
    try {
      if (kind === "promote") await data.promoteRelease(app, "canary");
      else await data.rollbackRelease(app);
      setMessage((RELEASE_LABELS[app] ?? app) + (kind === "promote" ? " canary promoted to stable." : " rolled back to the reserved version."));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Release action failed.");
    } finally {
      setBusyApp(null);
    }
  }
  return (
    <div>
      <div className="ds-toolbar">
        <span className="ds-muted">A/B release channels. Promote moves the current canary to stable and keeps the previous stable as the reserved rollback.</span>
        <span className="ds-toolbar-spacer" />
        <IconButton label="Refresh releases" onClick={data.onRefresh}><RefreshIcon size={15} active={data.busy} /></IconButton>
      </div>
      {message ? <p className="ds-source-note" role="status">{message}</p> : null}
      <div className="ds-release-grid">
        {data.releaseApps.map((app) => (
          <section className="ds-release-card" key={app.app}>
            <div className="ds-ws-head">
              <strong style={{ fontFamily: "var(--ds-font-display)", letterSpacing: "0.06em" }}>{RELEASE_LABELS[app.app] ?? app.app}</strong>
              <span className="ds-chip">{app.releases.length} builds</span>
            </div>
            <div className="ds-release-versions">
              <div><span>Stable</span><strong>{app.stable ?? "—"}</strong></div>
              <div><span>Beta</span><strong>{app.beta ?? "—"}</strong></div>
              <div><span>Canary</span><strong>{app.canary ?? "—"}</strong></div>
              <div><span>Rollback</span><strong>{app.rollback ?? "—"}</strong></div>
            </div>
            <div className="ds-ws-actions">
              <button className="ds-btn" type="button" disabled={!app.canary || app.canary === app.stable || busyApp !== null} onClick={() => void act(app.app, "promote")}>
                {busyApp === app.app + "promote" ? "Promoting…" : "Promote canary"}
              </button>
              <button className="ds-btn" type="button" disabled={!app.rollback || busyApp !== null} onClick={() => void act(app.app, "rollback")}>
                {busyApp === app.app + "rollback" ? "Rolling back…" : "Rollback"}
              </button>
            </div>
            <table className="ds-table">
              <tbody>
                {app.releases.slice(0, 4).map((r) => (
                  <tr key={r.id}>
                    <td className="ds-mono" style={{ color: "var(--ds-text)" }}>{r.version}</td>
                    <td className="ds-mono">{r.channel}</td>
                    <td className="num ds-muted">{new Date(r.createdAt).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
        {data.releaseApps.length === 0 ? <p className="ds-muted">No releases registered yet.</p> : null}
      </div>
    </div>
  );
}

const POLICY_APPS: Array<{ id: string; name: string }> = [
  { id: "g3-code", name: "G3 Code" },
  { id: "explorer", name: "Explorer" },
  { id: "usage", name: "Usage" },
  { id: "marketplace", name: "Marketplace" },
  { id: "skills", name: "Skills" },
  { id: "connections", name: "Connections" },
  { id: "openbot", name: "Devsist" },
];


function PolicyEditor({ ctx, data }: { ctx: DesktopAppRenderContext; data: AdminData }) {
  const enabled = ctx.policy.enabledAppIds;
  const themes = listThemes();
  const allowed = ctx.policy.allowedThemeIds;
  const save = (patch: Partial<AdminDesktopPolicy>) => {
    ctx.setPolicy(patch);
    void data.savePolicy(patch);
  };
  return (
    <>
      <div className="ds-hud-title">
        <span>Apps on user desktops</span>
        <span className="ds-hud-meta">{data.policyStatus ?? "saved to API"}</span>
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
                  label={"Lock " + app.name}
                  checked={locked}
                  onChange={(next) => save({ lockedAppIds: next ? [...ctx.policy.lockedAppIds, app.id] : ctx.policy.lockedAppIds.filter((id) => id !== app.id) })}
                />
              </span>
              <Toggle
                label={"Enable " + app.name}
                checked={on}
                onChange={(next) => {
                  const base = enabled ?? POLICY_APPS.map((a) => a.id);
                  save({ enabledAppIds: next ? [...new Set([...base, app.id])] : base.filter((id) => id !== app.id) });
                }}
              />
            </span>
          </div>
        );
      })}
      <div className="ds-settings-heading"><span>Themes users may choose</span></div>
      {themes.map((theme) => {
        const on = allowed === null || allowed.includes(theme.id);
        return (
          <div className="ds-setting-row" key={theme.id}>
            <span className="ds-setting-label">{theme.name}</span>
            <Toggle
              label={"Allow " + theme.name}
              checked={on}
              onChange={(next) => {
                const base = allowed ?? themes.map((t) => t.id);
                const ids = next ? [...new Set([...base, theme.id])] : base.filter((id) => id !== theme.id);
                save({ allowedThemeIds: ids.length === themes.length ? null : ids });
              }}
            />
          </div>
        );
      })}
      <div className="ds-setting-row">
        <span className="ds-setting-label">Enforce theme</span>
        <Segmented
          label="Enforce theme"
          value={ctx.policy.enforceThemeId ?? "none"}
          options={[{ value: "none", label: "None" }, ...themes.map((t) => ({ value: t.id, label: t.name }))]}
          onChange={(value) => save({ enforceThemeId: value === "none" ? null : value })}
        />
      </div>
      <div className="ds-settings-heading"><span>Feature switches</span></div>
      {data.features.map((feature) => (
        <div className="ds-setting-row" key={feature.id}>
          <span className="ds-setting-label ds-mono">{feature.id}</span>
          <Toggle label={feature.id} checked={feature.enabled} onChange={(next) => data.onToggleFeature(feature.id, next)} />
        </div>
      ))}
      {data.features.length === 0 ? <div className="ds-muted">No feature switches</div> : null}
    </>
  );
}

function SettingsApp({ ctx, data }: { ctx: DesktopAppRenderContext; data: AdminData }) {
  return (
    <DesktopSettings
      ctx={ctx}
      surface="admin"
      policySlot={<PolicyEditor ctx={ctx} data={data} />}
      accountSlot={
        <>
          <div className="ds-kv"><span>Name</span><strong>{data.account.name}</strong></div>
          <div className="ds-kv"><span>Email</span><strong>{data.account.email}</strong></div>
          <div className="ds-kv"><span>Role</span><strong>{data.account.role}</strong></div>
          <div style={{ marginTop: 16 }}>
            <button className="ds-btn" type="button" onClick={data.onSignOut}>Sign out</button>
          </div>
        </>
      }
    />
  );
}

const LazySkillsModerationApp = lazy(() => import("./skills-moderation.js").then((m) => ({ default: m.SkillsModerationApp })));
const LazyMarketplaceAdminApp = lazy(() => import("./marketplace-admin.js").then((m) => ({ default: m.MarketplaceAdminApp })));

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
      id: "marketplace",
      name: "Marketplace",
      kind: "builtin",
      dockPlacement: "main",
      description: "MCP catalogue & org skills",
      icon: <ConnectionsLogo size={46} />,
      adminControllable: false,
      userPinnable: true,
      render: () => <Suspense fallback={<div style={{ padding: 20, opacity: 0.6 }}>Loading…</div>}><LazyMarketplaceAdminApp data={data} /></Suspense>,
      info: "Manage the shared MCP connector catalogue and org-publish skills to all company developers.",
    },
    {
      id: "skills",
      name: "Skills",
      kind: "builtin",
      dockPlacement: "main",
      description: "Skill moderation",
      icon: <SkillsLogo size={46} />,
      adminControllable: false,
      userPinnable: true,
      render: () => <Suspense fallback={<div style={{ padding: 24, opacity: 0.6 }}>Loading…</div>}><LazySkillsModerationApp data={data} /></Suspense>,
      info: "Review and approve or reject community skills submitted for the Marketplace.",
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
      name: "Devsist",
      kind: "external",
      dockPlacement: "companion",
      description: "Assistant",
      icon: <DevsistLogo size={48} />,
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
