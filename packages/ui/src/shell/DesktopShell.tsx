import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, LayoutGroup } from "motion/react";
import { DesktopBackdrop, DEFAULT_SCENE_ID, SCENE_REGISTRY, listScenes } from "../backdrop/DesktopBackdrop.js";
import {
  browserPreferencesStorage,
  loadUserPreferences,
  resolveDesktopConfig,
  saveUserPreferences,
} from "../config/resolve.js";
import type {
  AdminDesktopPolicy,
  DesktopAppDefinition,
  DesktopSurface,
  ResolvedDesktopApp,
  UserDesktopPreferences,
} from "../config/types.js";
import { DesktopThemeProvider, useDesktopTheme } from "../theme/DesktopThemeProvider.js";
import { getTheme, THEME_REGISTRY } from "../theme/registry.js";
import { DesktopDock, type DockAppBadgeState, type DockContextMenuItem } from "./DesktopDock.js";
import { WidgetCanvas } from "../widgets/WidgetCanvas.js";
import { WidgetDrawer, WidgetPreview } from "../widgets/WidgetDrawer.js";
import { WIDGET_REGISTRY, clampWidget, defaultWidgetLayout, placeWidget } from "../widgets/registry.js";
import type { WidgetData } from "../widgets/types.js";
import { SoundHapticsProvider } from "../sound/SoundHapticsProvider.js";
import { playHaptic } from "../sound/engine.js";
import { syncBootBackdropScene } from "../boot/bootBackdropSync.js";
import { DesktopWindow, useEscape } from "./SpatialStage.js";
import { TopStatusBar, type StatusIndicator } from "./TopStatusBar.js";

export type DesktopAppRenderContext = {
  close: () => void;
  openApp: (id: string) => void;
  config: ReturnType<typeof resolveDesktopConfig>;
  policy: AdminDesktopPolicy;
  prefs: UserDesktopPreferences;
  setPrefs: (patch: Partial<UserDesktopPreferences>) => void;
  setPolicy: (patch: Partial<AdminDesktopPolicy>) => void;
};

export type DesktopShellApp = DesktopAppDefinition & {
  /** When true, clicking the dock icon or Quick Launch launches outside Dev Box via onLaunchExternal instead of opening an in-shell window. */
  launchExternally?: boolean;
  render?: (context: DesktopAppRenderContext) => ReactNode;
  info?: ReactNode;
  actions?: (context: DesktopAppRenderContext) => ReactNode;
};

export type DesktopShellProps = {
  surface: DesktopSurface;
  workspaceSuffix: string;
  apps: DesktopShellApp[];
  policy: AdminDesktopPolicy;
  onPolicyChange?: (policy: AdminDesktopPolicy) => void;
  indicators: StatusIndicator[] | ((config: ReturnType<typeof resolveDesktopConfig>) => StatusIndicator[]);
  userName?: string;
  onSignOut?: () => void;
  onLaunchExternal?: (app: ResolvedDesktopApp) => void;
  info?: ReactNode;
  /** Storage key for user preferences. */
  preferencesKey?: string;
  /** Live data for desktop widgets. */
  widgetData?: WidgetData;
  /** Backdrop is rendered by an ancestor (e.g. DesktopBootGate). */
  sharedBackdrop?: boolean;
  /** Live process state badges for dock icons (e.g. launcher apps). */
  dockAppStates?: Record<string, DockAppBadgeState>;
  /** Optional right-click / keyboard context menu for dock icons. */
  dockContextMenu?: (app: ResolvedDesktopApp) => DockContextMenuItem[] | null;
  /** Notifies host when the open window changes (for focus / keep-alive). */
  onOpenAppChange?: (appId: string | null) => void;
  /** Programmatic request to open/focus an app window (bump nonce to re-trigger). */
  openAppRequest?: { id: string | null; nonce: number } | null;
};

export function DesktopShell(props: DesktopShellProps) {
  const storage = useMemo(() => browserPreferencesStorage(), []);
  const key = props.preferencesKey ?? `devspace.desktop.prefs.${props.surface}`;
  const [prefs, setPrefsState] = useState<UserDesktopPreferences>(() => loadUserPreferences(storage, key));

  const setPrefs = useCallback(
    (patch: Partial<UserDesktopPreferences>) => {
      setPrefsState((current) => {
        const next = { ...current, ...patch };
        saveUserPreferences(storage, key, next);
        return next;
      });
    },
    [storage, key],
  );

  const themeDefaults = useMemo(() => {
    const out: Record<string, string> = {};
    for (const theme of Object.values(THEME_REGISTRY)) out[theme.id] = theme.defaultSceneId;
    return out;
  }, []);

  const config = useMemo(
    () =>
      resolveDesktopConfig({
        policy: props.policy,
        prefs,
        apps: props.apps,
        surface: props.surface,
        themeDefaults,
        knownThemeIds: Object.keys(THEME_REGISTRY),
        knownSceneIds: Object.keys(SCENE_REGISTRY),
        sceneThemes: Object.fromEntries(Object.values(SCENE_REGISTRY).map((scene) => [scene.id, scene.themeIds])),
        fallbackSceneId: DEFAULT_SCENE_ID,
      }),
    [props.policy, prefs, props.apps, props.surface, themeDefaults],
  );

  return (
    <DesktopThemeProvider themeId={config.themeId} accentId={config.accentId}>
      <SoundHapticsProvider
        enabled={config.soundEnabled}
        volume={config.soundVolume}
        profile={config.soundProfile}
        themeId={config.themeId}
      >
        <DesktopShellInner {...props} prefs={prefs} setPrefs={setPrefs} config={config} />
      </SoundHapticsProvider>
    </DesktopThemeProvider>
  );
}

function DesktopShellInner(
  props: DesktopShellProps & {
    prefs: UserDesktopPreferences;
    setPrefs: (patch: Partial<UserDesktopPreferences>) => void;
    config: ReturnType<typeof resolveDesktopConfig>;
  },
) {
  const { theme, accentId } = useDesktopTheme();
  const themeKey = `${theme.id}:${accentId ?? ""}`;
  const previousThemeKey = useRef<string | null>(null);
  useEffect(() => {
    if (previousThemeKey.current !== null && previousThemeKey.current !== themeKey) playHaptic("themeSwitch");
    previousThemeKey.current = themeKey;
  }, [themeKey]);
  useEffect(() => {
    if (props.sharedBackdrop) syncBootBackdropScene(props.config.sceneId);
  }, [props.sharedBackdrop, props.config.sceneId]);
  const [openAppId, setOpenAppId] = useState<string | null>(null);
  const [launched, setLaunched] = useState<string[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [widgetsOpen, setWidgetsOpen] = useState(false);
  const [libraryDrag, setLibraryDrag] = useState<{ type: string; x: number; y: number } | null>(null);
  const widgets = props.prefs.widgets ?? defaultWidgetLayout(props.surface, typeof window !== "undefined" ? window.innerWidth : 1280);
  const setWidgets = (next: typeof widgets) => props.setPrefs({ widgets: next });

  const openApp = props.apps.find((app) => app.id === openAppId) ?? null;
  const openAllowed = openApp && props.config.availableApps.some((app) => app.id === openApp.id);

  const close = useCallback(() => {
    setOpenAppId((current) => {
      if (current) playHaptic("windowClose");
      return null;
    });
  }, []);
  useEscape(close, Boolean(openAppId));

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const setPolicy = useCallback(
    (patch: Partial<AdminDesktopPolicy>) => {
      props.onPolicyChange?.({ ...props.policy, ...patch });
    },
    [props],
  );

  const openAppById = useCallback((id: string) => {
    const fullApp = props.apps.find((a) => a.id === id);
    const resolved = props.config.availableApps.find((a) => a.id === id);
    if (fullApp?.launchExternally && resolved) {
      playHaptic("windowOpen");
      props.onLaunchExternal?.(resolved);
      return;
    }
    playHaptic("windowOpen");
    setOpenAppId(id);
  }, [props]);

  useEffect(() => {
    props.onOpenAppChange?.(openAppId);
  }, [openAppId, props.onOpenAppChange]);

  const lastRequestNonce = useRef<number | null>(null);
  useEffect(() => {
    const req = props.openAppRequest;
    if (!req || req.nonce === lastRequestNonce.current) return;
    lastRequestNonce.current = req.nonce;
    if (req.id) {
      playHaptic("windowOpen");
      setOpenAppId(req.id);
    } else {
      setOpenAppId(null);
    }
  }, [props.openAppRequest]);

  const context: DesktopAppRenderContext = {
    close,
    openApp: openAppById,
    config: props.config,
    policy: props.policy,
    prefs: props.prefs,
    setPrefs: props.setPrefs,
    setPolicy,
  };

  function onSelect(app: ResolvedDesktopApp) {
    const fullApp = props.apps.find((a) => a.id === app.id);
    if (app.kind === "external" && !fullApp?.render) {
      playHaptic("click");
      setLaunched((current) => (current.includes(app.id) ? current : [...current, app.id]));
      props.onLaunchExternal?.(app);
      setToast(`Launching ${app.name}${app.version ? ` · ${app.version}` : ""}`);
      return;
    }
    if (app.kind === "external" && fullApp?.launchExternally) {
      playHaptic("windowOpen");
      props.onLaunchExternal?.(app);
      return;
    }
    if (app.kind === "external" && fullApp?.render) {
      playHaptic("windowOpen");
      props.onLaunchExternal?.(app);
      // Single-instance focus: rapid clicks keep the window open rather than toggling closed.
      setOpenAppId(app.id);
      return;
    }
    playHaptic(openAppId === app.id ? "windowClose" : "windowOpen");
    setOpenAppId((current) => (current === app.id ? null : app.id));
  }

  const indicators = typeof props.indicators === "function" ? props.indicators(props.config) : props.indicators;

  return (
    <div
      className="ds-desktop"
      data-surface={props.surface}
      data-dock={props.config.dockSize}
      data-dock-shape={theme.dockShape}
      style={{ ["--ds-dock-cut" as string]: `${theme.dockCornerCutPx ?? 14}px` }}
      data-app-open={openApp && openAllowed ? "true" : "false"}
    >
      {props.sharedBackdrop ? null : (
        <DesktopBackdrop sceneId={props.config.sceneId} paused={props.config.backdropPaused} />
      )}
      <div className="ds-scrim" aria-hidden="true" />
      <LayoutGroup id={`ds-${props.surface}`}>
        <TopStatusBar
          workspaceLabel={`${props.config.regionLabel} · ${props.workspaceSuffix}`}
          indicators={indicators}
          showLabels={props.config.showStatusLabels}
          backdropPaused={props.config.backdropPaused}
          onToggleBackdrop={() => props.setPrefs({ backdropPaused: !props.prefs.backdropPaused })}
          themeName={theme.name}
          scenes={listScenes()
            .filter((scene) => scene.themeIds.includes(props.config.themeId))
            .map((scene) => ({ id: scene.id, name: scene.name }))}
          sceneId={props.config.sceneId}
          onSceneChange={(sceneId) => props.setPrefs({ sceneId })}
          widgetsOpen={widgetsOpen}
          onToggleWidgets={() => {
            playHaptic("click");
            setWidgetsOpen((v) => !v);
          }}
          info={props.info}
          userName={props.userName}
          onSignOut={props.onSignOut}
        />
        <WidgetCanvas
          widgets={widgets}
          onChange={setWidgets}
          data={props.widgetData ?? {}}
          surface={props.surface}
          hidden={Boolean(openApp && openAllowed)}
          libraryDrag={Boolean(libraryDrag)}
          openApp={(appId) => {
            const app = [...props.config.mainDockApps, ...props.config.companionApps].find((a) => a.id === appId);
            if (app) onSelect(app);
          }}
        />
        <WidgetDrawer
          open={widgetsOpen}
          surface={props.surface}
          widgets={widgets}
          data={props.widgetData ?? {}}
          draggingOut={Boolean(libraryDrag)}
          onAdd={(type) => {
            const stage = document.querySelector(".ds-widget-canvas");
            if (!stage) return;
            const canvas = { w: stage?.clientWidth ?? window.innerWidth, h: stage?.clientHeight ?? 600 };
            setWidgets([...widgets, placeWidget(type, widgets, canvas)]);
          }}
          onRemoveType={(type) => {
            playHaptic("toggleOff");
            setWidgets(widgets.filter((w) => w.type !== type));
          }}
          onReset={() => {
            playHaptic("widgetDrop");
            props.setPrefs({ widgets: null });
          }}
          onClose={() => setWidgetsOpen(false)}
          onDragOutStart={(type, point) => setLibraryDrag({ type, ...point })}
          onDragOutMove={(point) => setLibraryDrag((cur) => (cur ? { ...cur, ...point } : cur))}
          onDragOutEnd={(type, point) => {
            const drag = { type };
            setLibraryDrag(null);
            if (!drag) return;
            const stage = document.querySelector(".ds-widget-canvas");
            if (!stage) return;
            const rect = stage.getBoundingClientRect();
            const inside = point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;
            if (!inside) {
              playHaptic("error");
              return;
            }
            const def = WIDGET_REGISTRY[drag.type];
            const size = def?.defaultSize ?? { w: 280, h: 200 };
            const placed = clampWidget(
              {
                id: `w-${drag.type}-${Date.now().toString(36)}`,
                type: drag.type,
                x: Math.round((point.x - rect.left - size.w / 2) / 16) * 16,
                y: Math.round((point.y - rect.top - 24) / 16) * 16,
                w: size.w,
                h: size.h,
              },
              { w: rect.width, h: rect.height },
            );
            // Dropping a type that is already on the desktop moves it to the drop point.
            const existing = widgets.find((w) => w.type === drag.type);
            setWidgets(existing ? widgets.map((w) => (w.id === existing.id ? { ...w, x: placed.x, y: placed.y } : w)) : [...widgets, placed]);
            playHaptic("widgetDrop");
            setWidgetsOpen(false);
          }}
        />
        {libraryDrag ? (
          <div
            className="ds-widget-ghost"
            data-widget-ghost={libraryDrag.type}
            style={{ left: libraryDrag.x, top: libraryDrag.y }}
            aria-hidden="true"
          >
            <WidgetPreview type={libraryDrag.type} data={props.widgetData ?? {}} surface={props.surface} scale={0.8} />
          </div>
        ) : null}
        <main className="ds-stage">
          <AnimatePresence>
          {openApp && openAllowed ? (
            <DesktopWindow
              key={openApp.id}
              appId={openApp.id}
              title={openApp.name}
              icon={openApp.icon}
              info={openApp.info}
              actions={openApp.actions?.(context)}
                            onClose={close}
            >
              {openApp.render?.(context)}
            </DesktopWindow>
          ) : null}
          </AnimatePresence>
        </main>
        <DesktopDock
          mainApps={props.config.mainDockApps}
          companionApps={props.config.companionApps}
          activeAppId={openAppId}
          openAppIds={openAppId ? [openAppId] : []}
          launchedExternalIds={launched}
          appStates={props.dockAppStates}
          getContextMenu={props.dockContextMenu}
          size={props.config.dockSize}
          onSelect={onSelect}
        />
      </LayoutGroup>
      {toast ? (
        <div className="ds-toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  );
}

export { getTheme };
