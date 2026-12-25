import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createAdminCore, visibleAdminSections } from "@devspace/admin-core";
import { createApiClient } from "@devspace/api-client";
import { createDashboardSession } from "@devspace/dashboard-core";
import { ActivityIcon, CpuIcon, DesktopShell, RadialMeterChart, SignInPanel, WifiIcon, type AdminDesktopPolicy } from "@devspace/ui";
import { apiRequest, getApiBase, setApiBase, tauriTransport } from "./transport.js";
import {
  adminApps,
  defaultAdminPolicy,
  type AdminUser,
  type ClusterNode,
  type LogLine,
  type ReleaseRow,
} from "./desktop-apps.js";

type HealthResponse = {
  servers: Array<{
    id: string;
    hostname: string;
    regionId: string;
    status: string;
    metrics: { cpuPercent: number; memoryTotalBytes: number; memoryUsedBytes: number } | null;
    lastHeartbeatOk: boolean | null;
  }>;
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
  const [nodes, setNodes] = useState<ClusterNode[]>([]);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [releases, setReleases] = useState<ReleaseRow[]>([]);
  const [features, setFeatures] = useState<Array<{ id: string; enabled: boolean }>>([]);
  const [busy, setBusy] = useState(false);
  const [policy, setPolicy] = useState<AdminDesktopPolicy>(defaultAdminPolicy);
  const [regions, setRegions] = useState<string[]>([]);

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
          const listed = await apiRequest<{ users: AdminUser[] }>("/v1/admin/users");
          setUsers(listed.users);
          setUsersError(null);
        } catch (error) {
          setUsersError(error instanceof Error ? error.message : "Could not load users.");
        }
      }
      try {
        const listed = await apiRequest<{ regions: Array<{ id: string; name: string }> }>("/v1/admin/regions");
        setRegions(listed.regions.map((region) => region.id));
      } catch {
        // Region list is optional; the HUD falls back to known regions.
      }
      if (sections.some((item) => item.id === "features")) {
        const listed = await admin.listFeatures();
        setFeatures(listed.features.map((item) => ({ id: item.id, enabled: item.enabled })));
      }
      if (sections.some((item) => item.id === "releases")) {
        const loaded = await admin.listReleases("t3code");
        setReleases([{ app: "T3 Code", channel: "stable", version: loaded.current ? loaded.current.version : "none" }]);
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
          })),
        );
        const first = health.servers[0];
        if (first) {
          const logResponse = await apiRequest<{ logs: Array<{ id: string; level: string; source: string; message: string; loggedAt: string }> }>(
            `/v1/admin/servers/${first.id}/logs`,
          );
          setLogs(logResponse.logs.slice(0, 40));
        }
      } catch {
        // Cluster endpoints are permission-gated; leave the panes empty when unavailable.
      }
    } finally {
      setBusy(false);
    }
  }, [admin, state.permissions, state.status]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (state.status !== "signed-in" || !state.user || !state.permissions) {
    return (
      <SignInPanel
        title="DevSpace admin"
        apiBaseUrl={state.apiBaseUrl}
        apiBaseEditable
        busy={state.busy || state.status === "loading"}
        error={state.error}
        twoFactor={state.status === "two-factor"}
        setupRequired={state.status === "setup-2fa"}
        setupSecret={state.setupSecret}
        onApiBaseUrlChange={(value) => {
          void session.setApiBaseUrl(value);
        }}
        onSignIn={(email, password) => session.signIn(email, password)}
        onVerifyTwoFactor={(code) => session.verifyTwoFactor(code)}
        onStartSetup={() => session.startTwoFactorSetup()}
        onConfirmSetup={(code) => session.confirmTwoFactorSetup(code)}
      />
    );
  }

  const online = nodes.filter((node) => node.online).length;
  const region = state.user.regionId ?? policy.regionLabel;

  return (
    <DesktopShell
      surface="admin"
      workspaceSuffix="ADMIN"
      apps={adminApps({
        users,
        usersError,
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
        onToggleFeature: (id, enabled) => {
          void admin.setFeature(id, enabled).then(() => refresh());
        },
      })}
      policy={{ ...policy, regionLabel: String(region).toUpperCase() }}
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
