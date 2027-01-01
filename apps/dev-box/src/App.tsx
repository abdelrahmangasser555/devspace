import { Suspense, lazy, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  DesktopBootGate,
  DesktopShell,
  SignInPanel,
  ActivityIcon,
  CpuIcon,
  WifiIcon,
  RadialMeterChart,
  MicroSparkline,
  DEFAULT_SCENE_ID,
  browserPreferencesStorage,
  loadUserPreferences,
  LayersIcon,
  type AdminDesktopPolicy,
  type DockAppBadgeState,
  type DockContextMenuItem,
  type ResolvedDesktopApp,
  type WidgetData,
} from "@devspace/ui";
import { QuotaBanner } from "./quota-banner.js";
import { useWorkspaceStatus, WorkspaceIndicatorPanel, workspaceLabel } from "./workspace-status.js";
import "./usage-ui.css";
import {
  apiRequest,
  confirmTwoFactorSetup,
  createToken,
  loadCore,
  refreshDashboard,
  revokeToken,
  signIn,
  setApiBase,
  signOut,
  startTwoFactorSetup,
  verifyTwoFactor,
  type CoreSnapshot,
} from "./transport.js";
import type { BrainDigestListResponse, BrainOverviewResponse } from "@devspace/contracts";
import { brainFolderLabel } from "./brain-label.js";
import { createDevBoxSearchProviders } from "./search-providers.js";
import { devBoxApps, devBoxPolicy, type ConnectionsResponse, type UsageHistory, type UsageSummary, type Workspace } from "./desktop-apps.js";
import {
  getLauncherSnapshot,
  openExternalLauncherWindow,
  refreshLauncherList,
  requestOpenLauncherApp,
  stopLauncherAppAction,
  subscribeLauncherOpenIntent,
  subscribeLauncherStore,
} from "./launcher-bridge.js";
import type { LauncherAppId } from "@devspace/contracts";
import { runningInTauri } from "./runtime.js";
import { onDeepLink } from "./transport.js";

const LazyRunningAppsPanel = lazy(() => import("./running-apps-panel.js").then((m) => ({ default: m.RunningAppsPanel })));

const emptySnapshot: CoreSnapshot = {
  status: "loading",
  apiBaseUrl: "http://127.0.0.1:3001",
  proxyBaseUrl: "http://127.0.0.1:8080",
  user: null,
  permissions: null,
  setupSecret: null,
  setupOtpauthUrl: null,
  recoveryCodes: null,
  tokens: [],
  subscriptions: [],
  issuedToken: null,
  error: null,
};

type PolicyResponse = { policy: Partial<AdminDesktopPolicy> };

export function App() {
  const [state, setState] = useState<CoreSnapshot>(emptySnapshot);
  const [busy, setBusy] = useState(false);
  const [policy, setPolicy] = useState<AdminDesktopPolicy | null>(null);
  const [widgets, setWidgets] = useState<WidgetData>({});
  const [gatewayMs, setGatewayMs] = useState<number | null>(null);
  const [openAppRequest, setOpenAppRequest] = useState<{ id: string | null; nonce: number } | null>(null);
  const [launcherLogsFor, setLauncherLogsFor] = useState<LauncherAppId | null>(null);
  const workspace = useWorkspaceStatus(apiRequest, state.status === "signed-in");
  const launcherSnapshot = useSyncExternalStore(subscribeLauncherStore, getLauncherSnapshot, getLauncherSnapshot);

  async function run(action: () => Promise<CoreSnapshot>) {
    setBusy(true);
    try {
      setState(await action());
    } catch (error) {
      setState((current) => ({
        ...current,
        status: current.status === "loading" ? "signed-out" : current.status,
        error: error instanceof Error ? error.message : "Request failed.",
      }));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void run(loadCore);
  }, []);

  const signedIn = state.status === "signed-in" && Boolean(state.user) && Boolean(state.permissions);
  const desktopPrefs = useMemo(
    () => loadUserPreferences(browserPreferencesStorage(), "devspace.desktop.prefs.dev-box"),
    [signedIn],
  );

  const loadDesktopData = useCallback(async () => {
    if (!signedIn) return;
    const started = performance.now();
    void refreshLauncherList();
    const [prefs, connections, workspaces, summary, history, brainRes, digestsRes] = await Promise.allSettled([
      apiRequest<PolicyResponse>("/v1/devbox/preferences"),
      apiRequest<ConnectionsResponse>("/v1/devbox/connections"),
      apiRequest<{ workspaces: Workspace[] }>("/v1/devbox/workspaces"),
      apiRequest<UsageSummary>("/v1/usage/summary"),
      apiRequest<UsageHistory>("/v1/usage/history?range=7d&provider=all"),
      apiRequest<BrainOverviewResponse>("/v1/brain"),
      apiRequest<BrainDigestListResponse>("/v1/brain/digests?limit=1"),
    ]);
    setGatewayMs(Math.round(performance.now() - started));
    if (prefs.status === "fulfilled") {
      const remote = (prefs.value as PolicyResponse & { policy?: Partial<AdminDesktopPolicy> }).policy ?? {};
      setPolicy({ ...devBoxPolicy(state.user?.regionId ?? null), ...remote, regionLabel: (state.user?.regionId ?? "roushdy").toUpperCase() });
    }
    const next: WidgetData = { userName: state.user?.name, region: state.user?.regionId ?? undefined };
    if (connections.status === "fulfilled") {
      next.subscriptions = connections.value.providers.map((p) => ({ provider: p.provider, label: p.label, remainingPercent: p.remainingPercent }));
    }
    if (workspaces.status === "fulfilled") {
      next.workspaces = workspaces.value.workspaces.map((w) => ({ id: w.id, name: w.name, branch: w.branch, status: w.containerState }));
    }
    if (history.status === "fulfilled") {
      next.activity = history.value.points.map((p) => p.total);
      const active = history.value.points.filter((p) => p.total > 0);
      next.activeMinutesToday = Math.min(600, Math.round((history.value.points.at(-1)?.total ?? 0) / 12));
      let streak = 0;
      for (let i = history.value.points.length - 1; i >= 0 && history.value.points[i]!.total > 0; i--) streak++;
      next.focusStreakDays = Math.min(streak, active.length);
    }
    if (summary.status === "fulfilled" && !next.subscriptions) {
      next.subscriptions = summary.value.providers.map((p) => ({ provider: p.provider, label: p.label, remainingPercent: p.remainingPercent }));
    }
    const folderName = brainFolderLabel(state.user?.name ?? "", state.user?.email ?? "");
    const latestDigest = digestsRes.status === "fulfilled" ? digestsRes.value.digests[0] ?? null : null;
    next.brain = {
      folderName,
      projectCount: brainRes.status === "fulfilled" ? brainRes.value.brain.projectCount : 0,
      latestDigestDay: latestDigest?.day ?? (brainRes.status === "fulfilled" ? brainRes.value.brain.latestDigestDay : null),
      prs: latestDigest?.summary.prs ?? 0,
      workItems: latestDigest?.summary.workItems ?? 0,
      moneyInMinor: latestDigest?.summary.moneyInMinor ?? 0,
      moneyOutMinor: latestDigest?.summary.moneyOutMinor ?? 0,
      currency: "EGP",
      nextItem: latestDigest?.summary.next?.[0] ?? null,
    };
    next.health = { cpuPercent: null, memoryPercent: null, gatewayMs, status: prefs.status === "fulfilled" ? "online" : "degraded" };
    setWidgets(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, state.user?.id]);

  useEffect(() => {
    void loadDesktopData();
  }, [loadDesktopData]);

  useEffect(() => {
    return subscribeLauncherOpenIntent((intent) => {
      if (intent.viewLogs || intent.showCard) {
        setLauncherLogsFor(intent.viewLogs ? intent.appId : null);
        setOpenAppRequest((cur) => ({ id: intent.appId, nonce: (cur?.nonce ?? 0) + 1 }));
        return;
      }
      void openExternalLauncherWindow(intent.appId, {
        open: intent.open,
        retry: intent.retry,
        restart: intent.restart,
      });
    });
  }, []);

  useEffect(() => {
    return onDeepLink((raw) => {
      try {
        const url = new URL(raw);
        const combined = `${url.hostname}${url.pathname}`.replace(/^\/+/, "");
        const parts = combined.split("/").filter(Boolean);
        const appPart = parts[0] === "open" ? parts[1] : parts[0];
        if (appPart !== "g3-code" && appPart !== "openbot" && appPart !== "focus") return;
        if (appPart === "focus") return;
        const appId = appPart;
        const folder = url.searchParams.get("path");
        const chatId = url.searchParams.get("chatId");
        if (folder) requestOpenLauncherApp({ appId, open: { kind: "folder", path: folder } });
        else if (chatId) requestOpenLauncherApp({ appId, open: { kind: "chat", chatId } });
        else requestOpenLauncherApp({ appId });
      } catch {
        // ignore malformed deep links
      }
    });
  }, []);

  const dockAppStates = useMemo<Record<string, DockAppBadgeState>>(() => ({
    "g3-code": launcherSnapshot["g3-code"].status?.state ?? "stopped",
    openbot: launcherSnapshot.openbot.status?.state ?? "stopped",
  }), [launcherSnapshot]);

  const runningLauncherCount = useMemo(() => {
    let count = 0;
    for (const id of ["g3-code", "openbot"] as const) {
      const st = launcherSnapshot[id].status?.state;
      if (st === "ready" || st === "starting" || st === "unhealthy") count += 1;
    }
    return count;
  }, [launcherSnapshot]);

  const handleOpenAppChange = useCallback((id: string | null) => {
    if (id !== null && id !== "g3-code" && id !== "openbot") setLauncherLogsFor(null);
  }, []);

  const anyLauncherCrashed = useMemo(
    () => launcherSnapshot["g3-code"].status?.state === "crashed" || launcherSnapshot.openbot.status?.state === "crashed",
    [launcherSnapshot],
  );

  const dockContextMenu = useCallback((app: ResolvedDesktopApp): DockContextMenuItem[] | null => {
    if (app.id !== "g3-code" && app.id !== "openbot") return null;
    const id = app.id as LauncherAppId;
    const st = launcherSnapshot[id].status?.state ?? "stopped";
    const isRunning = st === "ready" || st === "starting" || st === "unhealthy";
    const items: DockContextMenuItem[] = [
      {
        id: "open",
        label: isRunning ? "Focus window" : `Open ${app.name}`,
        onSelect: () => requestOpenLauncherApp({ appId: id }),
      },
      {
        id: "restart",
        label: "Restart",
        disabled: st === "stopped" || st === "stopping",
        onSelect: () => requestOpenLauncherApp({ appId: id, restart: true }),
      },
      {
        id: "stop",
        label: "Stop process",
        danger: true,
        disabled: st === "stopped" || st === "stopping",
        onSelect: () => void stopLauncherAppAction(id),
      },
      {
        id: "logs",
        label: "View logs",
        onSelect: () => requestOpenLauncherApp({ appId: id, viewLogs: true }),
      },
    ];
    if (id === "g3-code") {
      items.push({
        id: "open-folder",
        label: "Open folder in G3 Code",
        onSelect: () => requestOpenLauncherApp({ appId: "g3-code", open: { kind: "folder", path: "/workspaces" } }),
      });
    }
    return items;
  }, [launcherSnapshot]);

  const searchProviders = useMemo(
    () =>
      createDevBoxSearchProviders({
        openApp: (id) => setOpenAppRequest((cur) => ({ id, nonce: (cur?.nonce ?? 0) + 1 })),
      }),
    [],
  );

  const subs = widgets.subscriptions ?? state.subscriptions;
  const remaining = subs.length ? Math.round(subs.reduce((sum, s) => sum + s.remainingPercent, 0) / subs.length) : 0;

  const shell = signedIn && state.user ? (
    <DesktopShell
      surface="dev-box"
      sharedBackdrop
      workspaceSuffix="DEV-BOX"
      apps={devBoxApps({
        userName: state.user.name,
        userEmail: state.user.email,
        region: state.user.regionId,
        subscriptions: state.subscriptions,
        tokens: state.tokens,
        issuedSecret: state.issuedToken?.secret ?? null,
        busy,
        error: state.error,
        api: apiRequest,
        twoFactorEnabled: state.user.twoFactorEnabled,
        onSignOut: () => void run(signOut),
        onDataChanged: () => void loadDesktopData(),
        launcherLogsFor,
        onRefresh: () => {
          void run(refreshDashboard);
          void loadDesktopData();
        },
        onCreateToken: async (name) => {
          await run(() => createToken(name));
        },
        onRevokeToken: async (id) => {
          await run(() => revokeToken(id));
        },
      })}
      policy={policy ?? devBoxPolicy(state.user.regionId)}
      dockAppStates={dockAppStates}
      dockContextMenu={dockContextMenu}
      onLaunchExternal={(app) => {
        if (app.id === "g3-code" || app.id === "openbot") {
          void openExternalLauncherWindow(app.id);
        }
      }}
      searchProviders={searchProviders}
      openAppRequest={openAppRequest}
      onOpenAppChange={handleOpenAppChange}
      userName={state.user.name}
      widgetData={widgets}
      onSignOut={() => void run(signOut)}
      info="DevSpace dev-box desktop. Built-in apps open over the live background. G3 Code and Devsist launch as native apps."
      indicators={[
        {
          id: "workspace",
          label: "Workspace",
          value: workspace.phase === "waking" ? "Waking " + workspace.progress + "%" : workspaceLabel(workspace.phase),
          tone: workspace.phase === "awake" ? "ok" : workspace.phase === "waking" ? "warn" : "neutral",
          glyph: <><span className={"ds-workspace-orb is-" + workspace.phase} aria-hidden="true" /><QuotaBanner /></>,
          popover: <WorkspaceIndicatorPanel state={workspace} />,
        },
        {
          id: "launcher-apps",
          label: "Running apps",
          value: String(runningLauncherCount),
          tone: anyLauncherCrashed ? "danger" : runningLauncherCount > 0 ? "ok" : "neutral",
          glyph: <LayersIcon size={15} />,
          popover: (
            <Suspense fallback={<div style={{ padding: 12, fontSize: 12 }}>Loading running apps…</div>}>
              <LazyRunningAppsPanel compact />
            </Suspense>
          ),
        },
        {
          id: "health",
          label: "System",
          value: gatewayMs === null ? "…" : gatewayMs < 1500 ? "OK" : "SLOW",
          tone: gatewayMs !== null && gatewayMs >= 1500 ? "warn" : "ok",
          glyph: <CpuIcon size={15} />,
          popover: (
            <>
              <div className="ds-kv"><span>Box</span><strong>online</strong></div>
              <div className="ds-kv"><span>API round trip</span><strong>{gatewayMs === null ? "—" : gatewayMs + " ms"}</strong></div>
              <div className="ds-kv"><span>Session</span><strong>active</strong></div>
            </>
          ),
        },
        {
          id: "network",
          label: "Network",
          value: "API",
          tone: state.error ? "warn" : "ok",
          glyph: <WifiIcon size={15} />,
          popover: (
            <>
              <div className="ds-kv"><span>API</span><strong>{state.apiBaseUrl.replace(/^https?:\/\//, "")}</strong></div>
              <div className="ds-kv"><span>Proxy</span><strong>{state.proxyBaseUrl.replace(/^https?:\/\//, "")}</strong></div>
            </>
          ),
        },
        {
          id: "quota",
          label: "Allowance",
          value: remaining + "%",
          tone: remaining < 20 ? "warn" : "neutral",
          meter: remaining,
          glyph: <ActivityIcon size={15} />,
          popover: (
            <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
              <RadialMeterChart
                size={96}
                items={subs.length ? subs.map((s) => ({ label: s.label, value: s.remainingPercent })) : [{ label: "none", value: 0 }]}
                centerValue={remaining + "%"}
              />
              <div style={{ flex: 1 }}>
                {subs.map((s) => (
                  <div className="ds-kv" key={s.provider}>
                    <span>{s.label}</span>
                    <strong>{s.remainingPercent}%</strong>
                  </div>
                ))}
                <div style={{ marginTop: 8 }}>
                  <MicroSparkline values={(widgets.activity ?? subs.map((s) => s.remainingPercent)).concat([remaining])} width={120} />
                </div>
              </div>
            </div>
          ),
        },
      ]}
    />
  ) : (
    <SignInPanel
      title="DevSpace dev-box"
      apiBaseUrl={state.apiBaseUrl}
      apiBaseEditable
      busy={busy || state.status === "loading"}
      error={state.error}
      twoFactor={state.status === "two-factor"}
      setupRequired={state.status === "setup-2fa"}
      setupSecret={state.setupSecret}
      onApiBaseUrlChange={(url) => {
        void setApiBase(url)
          .then((saved) => setState((current) => ({ ...current, apiBaseUrl: saved, error: null })))
          .catch((error: unknown) =>
            setState((current) => ({ ...current, error: error instanceof Error ? error.message : "Could not save the API address." })),
          );
      }}
      onSignIn={(email, password) => run(() => signIn(email, password))}
      onVerifyTwoFactor={(code) => run(() => verifyTwoFactor(code))}
      onStartSetup={() => run(startTwoFactorSetup)}
      onConfirmSetup={(code) => run(() => confirmTwoFactorSetup(code))}
    />
  );

  return (
    <DesktopBootGate
      themeId={signedIn ? desktopPrefs.themeId : "gaming"}
      sceneId={signedIn ? undefined : DEFAULT_SCENE_ID}
      userName={state.user?.name ?? null}
    >
      {shell}
    </DesktopBootGate>
  );
}
