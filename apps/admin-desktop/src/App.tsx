import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { createAdminCore, visibleAdminSections } from "@devspace/admin-core";
import { createApiClient } from "@devspace/api-client";
import { createDashboardSession } from "@devspace/dashboard-core";
import {
  ActivityIcon,
  CpuIcon,
  DesktopBootGate,
  DesktopShell,
  RadialMeterChart,
  SignInPanel,
  WifiIcon,
  DEFAULT_SCENE_ID,
  browserPreferencesStorage,
  loadUserPreferences,
  type AdminDesktopPolicy,
  type WidgetData,
} from "@devspace/ui";
import { apiRequest, getApiBase, setApiBase, tauriTransport } from "./transport.js";
import {
  adminApps,
  defaultAdminPolicy,
  type AdminUser,
  type ClusterNode,
  type LogLine,
  type ReleaseRow,
  type ReleaseApp,
  type DeviceTelemetry,
} from "./desktop-apps.js";

type HealthResponse = {
  servers: Array<{
    id: string;
    hostname: string;
    regionId: string;
    status: string;
    metrics: { cpuPercent: number; memoryTotalBytes: number; memoryUsedBytes: number } | null;
    lastHeartbeatOk: boolean | null;
    telemetry?: DeviceTelemetry | null;
  }>;
};

type RbacUser = AdminUser & {
  role?: { preset: "owner" | "region_admin" | "operator" | "developer"; label: string; regions: string[] };
};

type Overview = {
  users: { total: number; active: number };
  fleetCostUsd: number;
  avgUserCostUsd: number;
};

export function App() {
  const client = useMemo(() => createApiClient(tauriTransport()), []);
  const admin = useMemo(() => createAdminCore(client), [client]);
  const session = useMemo(
    () =>
      createDashboardSession({
        kind: "admin",
        client,
        getApiBase,
        setApiBase,
      }),
    [client],
  );
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [usersQuery, setUsersQuery] = useState("");
  const [usersPage, setUsersPage] = useState(1);
  const [usersTotal, setUsersTotal] = useState(0);
  const [usersTotalPages, setUsersTotalPages] = useState(1);
  const [nodes, setNodes] = useState<ClusterNode[]>([]);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [releases, setReleases] = useState<ReleaseRow[]>([]);
  const [features, setFeatures] = useState<Array<{ id: string; enabled: boolean }>>([]);
  const [busy, setBusy] = useState(false);
  const [policy, setPolicy] = useState<AdminDesktopPolicy>(defaultAdminPolicy);
  const [regions, setRegions] = useState<string[]>([]);
  const [releaseApps, setReleaseApps] = useState<ReleaseApp[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [policyStatus, setPolicyStatus] = useState<string | null>(null);

  useEffect(() => {
    void session.load();
  }, [session]);

  const refresh = useCallback(async () => {
    if (state.status !== "signed-in" || !state.permissions) return;
    const sections = visibleAdminSections(state.permissions);
    setBusy(true);
    try {
      if (sections.some((item) => item.id === "users")) {
        try {
          const qs = new URLSearchParams({ page: String(usersPage), pageSize: "20" });
          if (usersQuery.trim()) qs.set("q", usersQuery.trim());
          const listed = await apiRequest<{ users: RbacUser[]; total?: number; totalPages?: number }>("/v1/admin/rbac/users?" + qs.toString());
          setUsers(listed.users);
          setUsersTotal(listed.total ?? listed.users.length);
          setUsersTotalPages(listed.totalPages ?? 1);
          setUsersError(null);
        } catch (error) {
          setUsersError(error instanceof Error ? error.message : "Could not load users.");
        }
      }
      try {
        const listed = await apiRequest<{ regions: Array<{ id: string; name: string }> }>("/v1/admin/regions");
        setRegions(listed.regions.map((region) => region.id).filter((id) => id !== "local"));
      } catch {
        // Region list is optional; the HUD falls back to known regions.
      }
      if (sections.some((item) => item.id === "features")) {
        const listed = await admin.listFeatures();
        setFeatures(listed.features.map((item) => ({ id: item.id, enabled: item.enabled })));
      }
      try {
        const loaded = await apiRequest<{ apps: ReleaseApp[] }>("/v1/admin/releases");
        setReleaseApps(loaded.apps);
        setReleases(loaded.apps.map((app) => ({ app: app.app, channel: "stable", version: app.stable ?? "none" })));
      } catch {
        // Releases are permission-gated.
      }
      try {
        setOverview(await apiRequest<Overview>("/v1/admin/analytics/overview"));
      } catch {
        // Analytics are permission-gated.
      }
      try {
        const remote = await apiRequest<{ policy: Partial<AdminDesktopPolicy> }>("/v1/admin/policies/devbox");
        setPolicy((current) => ({ ...current, ...remote.policy }));
      } catch {
        // Policy read is optional.
      }
      try {
        const health = await apiRequest<HealthResponse>("/v1/admin/servers/health");
        setNodes(
          health.servers.map((server) => ({
            id: server.id,
            hostname: server.hostname,
            status: server.status,
            online: Boolean(server.lastHeartbeatOk) || server.status === "online",
            cpu: Math.round(server.metrics?.cpuPercent ?? 0),
            memory: server.metrics && server.metrics.memoryTotalBytes
              ? Math.round((server.metrics.memoryUsedBytes / server.metrics.memoryTotalBytes) * 100)
              : 0,
            regionId: server.regionId,
            telemetry: server.telemetry ?? null,
          })),
        );
        const logResponse = await apiRequest<{ logs: Array<{ id: string; level: string; source: string; message: string; loggedAt: string }> }>(
          "/v1/admin/servers/logs",
        );
        setLogs(logResponse.logs.slice(-40));
      } catch {
        // Cluster endpoints are permission-gated; leave the panes empty when unavailable.
      }
    } finally {
      setBusy(false);
    }
  }, [admin, state.permissions, state.status, usersPage, usersQuery]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const signedIn = state.status === "signed-in" && Boolean(state.user) && Boolean(state.permissions);
  const desktopPrefs = useMemo(
    () => loadUserPreferences(browserPreferencesStorage(), "devspace.desktop.prefs.admin"),
    [signedIn],
  );

  let content: ReactNode;
  if (!signedIn || !state.user || !state.permissions) {
    content = (
      <SignInPanel
        title="DevSpace admin"
        apiBaseUrl={state.apiBaseUrl}
        apiBaseEditable
        busy={state.busy || state.status === "loading"}
        error={state.error}
        twoFactor={state.status === "two-factor"}
        setupRequired={state.status === "setup-2fa"}
        setupSecret={state.setupSecret}
        onApiBaseUrlChange={(url) => {
          void session.setApiBaseUrl(url);
        }}
        onSignIn={(email, password) => session.signIn(email, password)}
        onVerifyTwoFactor={(code) => session.verifyTwoFactor(code)}
        onStartSetup={() => session.startTwoFactorSetup()}
        onConfirmSetup={(code) => session.confirmTwoFactorSetup(code)}
      />
    );
  } else {
  const online = nodes.filter((node) => node.online).length;
  const region = state.user.regionId ?? policy.regionLabel;

  content = (
    <DesktopShell
      surface="admin"
      sharedBackdrop
      workspaceSuffix="ADMIN"
      apps={adminApps({
        users,
        usersError,
        usersQuery,
        usersPage,
        usersTotal,
        usersTotalPages,
        onUsersQueryChange: (q: string) => { setUsersQuery(q); setUsersPage(1); },
        onUsersPageChange: (p: number) => setUsersPage(Math.max(1, p)),
        nodes,
        logs,
        releases,
        features,
        busy,
        onRefresh: () => void refresh(),
        regions,
        loadUserAccess: (userId) => apiRequest(`/v1/admin/users/${userId}/devbox-access`),
        setUserQuota: async (userId, provider, period, limitUnits) => {
          await apiRequest(`/v1/admin/users/${userId}/quotas`, "PUT", { provider, period, limitUnits });
        },
        setUserRegion: async (userId, regionId) => {
          await apiRequest(`/v1/admin/users/${userId}/devbox-region`, "PUT", { regionId });
        },
        setUserDevbox: async (userId, enabled) => {
          await apiRequest(`/v1/admin/users/${userId}/devbox`, "PUT", { enabled });
        },
        setUserTwoFactor: async (userId, enforced) => {
          await apiRequest(`/v1/admin/users/${userId}/2fa-policy`, "PUT", { enforced });
        },
        setUserActive: async (userId, active) => {
          await apiRequest(`/v1/admin/users/${userId}/${active ? "enable" : "disable"}`, "POST", {});
        },
        setUserApp: async (userId, appId, enabled) => {
          await apiRequest(`/v1/admin/users/${userId}/apps`, "PUT", { apps: [{ appId, enabled }] });
        },
        setUserChannel: async (userId, appId, channel) => {
          await apiRequest(`/v1/admin/users/${userId}/channels`, "PUT", { channels: [{ appId, channel }] });
        },
        api: apiRequest,
        releaseApps,
        policyStatus,
        account: { name: state.user.name, email: state.user.email, role: state.permissions.isOwner ? "Owner" : "Admin" },
        onSignOut: () => void session.signOut(),
        createUser: async (input) => {
          const created = await apiRequest<{ user: { id: string }; setupUrl?: string | null }>("/v1/admin/users", "POST", {
            name: input.name,
            email: input.email,
            regionId: input.regionId || null,
            devboxEnabled: input.devboxEnabled,
            ...(input.password ? { password: input.password } : {}),
            ...(input.allowedProviders !== undefined ? { allowedProviders: input.allowedProviders } : {}),
          });
          if (input.preset !== "developer") {
            await apiRequest("/v1/admin/users/" + created.user.id + "/roles", "PUT", {
              preset: input.preset,
              regions: input.preset === "operator" ? [] : input.regionId ? [input.regionId] : [],
            });
          }
          await refresh();
          return { id: created.user.id, setupUrl: created.setupUrl ?? null };
        },
        updateUser: async (userId, patch) => {
          await apiRequest("/v1/admin/users/" + userId, "PATCH", patch);
          await refresh();
        },
        resetUserPassword: async (userId, input) => {
          return apiRequest<{ ok: boolean; mode: string; setupUrl?: string }>("/v1/admin/users/" + userId + "/reset-password", "POST", input);
        },
        deleteUser: async (userId, confirmEmail) => {
          await apiRequest("/v1/admin/users/" + userId, "DELETE", { confirmEmail });
          await refresh();
        },
        setUserRole: async (userId, preset, regions) => {
          await apiRequest("/v1/admin/users/" + userId + "/roles", "PUT", { preset, regions });
          await refresh();
        },
        promoteRelease: async (app, channel) => {
          const res = await apiRequest<{ apps: ReleaseApp[] }>("/v1/admin/releases/" + app + "/promote", "POST", { channel });
          setReleaseApps(res.apps);
        },
        rollbackRelease: async (app) => {
          const res = await apiRequest<{ apps: ReleaseApp[] }>("/v1/admin/releases/" + app + "/rollback", "POST", {});
          setReleaseApps(res.apps);
        },
        savePolicy: async (patch) => {
          setPolicyStatus("saving…");
          try {
            const res = await apiRequest<{ policy: Partial<AdminDesktopPolicy> }>("/v1/admin/policies/devbox", "PUT", patch);
            setPolicy((current) => ({ ...current, ...res.policy }));
            setPolicyStatus("saved to API");
          } catch (error) {
            setPolicyStatus(error instanceof Error ? error.message : "not saved");
          }
        },
        onToggleFeature: (id, enabled) => {
          void admin.setFeature(id, enabled).then(() => refresh());
        },
      })}
      policy={{ ...policy, regionLabel: String(region).toUpperCase() }}
      widgetData={adminWidgetData(nodes, users, overview)}
      onPolicyChange={setPolicy}
      userName={state.user.name}
      onSignOut={() => {
        void session.signOut();
      }}
      info="DevSpace admin desktop. Users expand in place over the live background. Policy here governs user desktops."
      indicators={[
        {
          id: "fleet",
          label: "Fleet",
          value: nodes.length ? `${online}/${nodes.length}` : "—",
          tone: nodes.length && online < nodes.length ? "warn" : "ok",
          glyph: <CpuIcon size={15} />,
          popover: (
            <>
              {nodes.map((node) => (
                <div className="ds-kv" key={node.id}>
                  <span>{node.hostname}</span>
                  <strong>{node.online ? "online" : node.status}</strong>
                </div>
              ))}
              {nodes.length === 0 ? <div className="ds-kv"><span>Nodes</span><strong>none</strong></div> : null}
            </>
          ),
        },
        {
          id: "gateway",
          label: "Gateway",
          value: "OK",
          tone: "ok",
          glyph: <WifiIcon size={15} />,
          popover: (
            <>
              <div className="ds-kv"><span>MCP gateway</span><strong>reachable</strong></div>
              <div className="ds-kv"><span>API</span><strong>{state.apiBaseUrl.replace(/^https?:\/\//, "")}</strong></div>
            </>
          ),
        },
        {
          id: "quota",
          label: "Usage",
          value: `${users.length} users`,
          tone: "neutral",
          glyph: <ActivityIcon size={15} />,
          meter: users.length ? Math.round((users.filter((u) => u.devboxEnabled).length / users.length) * 100) : 0,
          popover: (
            <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
              <RadialMeterChart
                size={92}
                items={[
                  {
                    label: "Devbox enabled",
                    value: users.length ? (users.filter((u) => u.devboxEnabled).length / users.length) * 100 : 0,
                  },
                ]}
                centerValue={String(users.filter((u) => u.devboxEnabled).length)}
                centerLabel="devbox"
              />
              <div style={{ flex: 1 }}>
                <div className="ds-kv"><span>Users</span><strong>{users.length}</strong></div>
                <div className="ds-kv"><span>Disabled</span><strong>{users.filter((u) => u.disabled).length}</strong></div>
              </div>
            </div>
          ),
        },
      ]}
    />
  );
  }

  return (
    <DesktopBootGate
      themeId={signedIn ? desktopPrefs.themeId : "gaming"}
      sceneId={signedIn ? undefined : DEFAULT_SCENE_ID}
      userName={state.user?.name ?? null}
    >
      {content}
    </DesktopBootGate>
  );
}

function adminWidgetData(nodes: ClusterNode[], users: AdminUser[], overview: Overview | null): WidgetData {
  const temps = nodes.map((n) => n.telemetry?.gpu.temperatureC ?? null).filter((v): v is number => v !== null);
  const watts = nodes.reduce((sum, n) => sum + (n.telemetry ? n.telemetry.gpu.powerW + 60 : 0), 0);
  const pods = nodes.reduce((sum, n) => sum + (n.telemetry ? n.telemetry.pods.filter((p) => p.state === "running").length : 0), 0);
  return {
    fleet: {
      online: nodes.filter((n) => n.online).length,
      total: nodes.length,
      peakTempC: temps.length ? Math.max(...temps) : null,
      watts: nodes.some((n) => n.telemetry) ? Math.round(watts) : null,
      activePods: nodes.some((n) => n.telemetry) ? pods : null,
    },
    users: {
      total: overview?.users.total ?? users.length,
      active: overview?.users.active ?? users.filter((u) => !u.disabled).length,
      monthlyCostUsd: overview?.fleetCostUsd ?? null,
    },
  };
}
