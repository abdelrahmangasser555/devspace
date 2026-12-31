import type {
  AdminDesktopPolicy,
  DesktopAppDefinition,
  DesktopSurface,
  PreferencesStorage,
  ResolvedDesktopApp,
  ResolvedDesktopConfig,
  UserDesktopPreferences,
} from "./types.js";

export const DEFAULT_ADMIN_POLICY: AdminDesktopPolicy = {
  enabledAppIds: null,
  lockedAppIds: [],
  appVersions: {},
  featureFlags: {},
  allowedThemeIds: null,
  enforceThemeId: null,
  regionLabel: "ROUSHDY",
  quotaSummary: null,
};

export const DEFAULT_USER_PREFERENCES: UserDesktopPreferences = {
  themeId: "gaming",
  sceneId: null,
  backdropPaused: false,
  dockSize: "regular",
  pinnedAppIds: null,
  showStatusLabels: false,
  accentByTheme: {},
  soundEnabled: true,
  soundVolume: 60,
  soundProfile: "auto",
  widgets: null,
  reducedMotion: "system",
  highContrast: false,
  textScale: "default",
  windowLayoutByApp: {},
  onboardingCompleted: false,
};

export function resolveDesktopConfig(input: {
  policy: AdminDesktopPolicy;
  prefs: UserDesktopPreferences;
  apps: DesktopAppDefinition[];
  surface: DesktopSurface;
  themeDefaults: Record<string, string>;
  knownThemeIds: string[];
  knownSceneIds: string[];
  fallbackSceneId: string;
  /** Scene id -> theme ids it was designed for. */
  sceneThemes?: Record<string, string[]>;
}): ResolvedDesktopConfig {
  const { policy, prefs } = input;

  // Theme: enforced > user choice within allowed set > default.
  const allowed =
    policy.allowedThemeIds === null
      ? input.knownThemeIds
      : input.knownThemeIds.filter((id) => policy.allowedThemeIds?.includes(id));
  let themeId = prefs.themeId;
  if (policy.enforceThemeId && input.knownThemeIds.includes(policy.enforceThemeId)) {
    themeId = policy.enforceThemeId;
  } else if (!allowed.includes(themeId)) {
    themeId = allowed[0] ?? input.knownThemeIds[0] ?? "gaming";
  }

  const themeScene = input.themeDefaults[themeId] ?? input.fallbackSceneId;
  // A scene chosen under another theme does not carry over: fall back to this theme's own scene.
  const sceneThemeOk = (id: string) => !input.sceneThemes || !input.sceneThemes[id] || input.sceneThemes[id]!.includes(themeId);
  const preferredScene = prefs.sceneId && input.knownSceneIds.includes(prefs.sceneId) && sceneThemeOk(prefs.sceneId) ? prefs.sceneId : themeScene;
  const sceneId = input.knownSceneIds.includes(preferredScene) ? preferredScene : input.fallbackSceneId;
  const accentId = prefs.accentByTheme?.[themeId] ?? null;

  const surfaceApps = input.apps.filter((app) => !app.surfaces || app.surfaces.includes(input.surface));
  const enabled = surfaceApps.filter(
    (app) => policy.enabledAppIds === null || policy.enabledAppIds.includes(app.id) || !app.adminControllable,
  );

  const resolved: ResolvedDesktopApp[] = enabled.map((app) => {
    const locked = policy.lockedAppIds.includes(app.id);
    const pinnedByUser = prefs.pinnedAppIds === null ? true : prefs.pinnedAppIds.includes(app.id);
    const pinned = locked || !app.userPinnable ? true : pinnedByUser;
    return { ...app, locked, pinned, version: policy.appVersions[app.id] ?? null };
  });

  const pinned = resolved.filter((app) => app.pinned);
  const reducedMotion = prefs.reducedMotion === "on" || prefs.reducedMotion === "off" ? prefs.reducedMotion : "system";
  return {
    themeId,
    accentId,
    soundEnabled: prefs.soundEnabled !== false,
    soundVolume: Math.max(0, Math.min(100, Number(prefs.soundVolume ?? 60))),
    soundProfile: prefs.soundProfile ?? "auto",
    widgets: Array.isArray(prefs.widgets) ? prefs.widgets : [],
    themeLocked: Boolean(policy.enforceThemeId),
    allowedThemeIds: policy.allowedThemeIds,
    sceneId,
    backdropPaused: prefs.backdropPaused || reducedMotion === "on",
    dockSize: prefs.dockSize,
    showStatusLabels: prefs.showStatusLabels,
    reducedMotion,
    highContrast: Boolean(prefs.highContrast),
    textScale: prefs.textScale === "large" ? "large" : "default",
    windowLayoutByApp: { ...(prefs.windowLayoutByApp ?? {}) },
    onboardingCompleted: Boolean(prefs.onboardingCompleted),
    mainDockApps: pinned.filter((app) => app.dockPlacement === "main"),
    companionApps: pinned.filter((app) => app.dockPlacement === "companion"),
    availableApps: resolved,
    featureFlags: policy.featureFlags,
    regionLabel: policy.regionLabel,
  };
}

const memory = new Map<string, string>();

export function browserPreferencesStorage(): PreferencesStorage {
  return {
    read(key) {
      try {
        return window.localStorage.getItem(key) ?? memory.get(key) ?? null;
      } catch {
        return memory.get(key) ?? null;
      }
    },
    write(key, value) {
      memory.set(key, value);
      try {
        window.localStorage.setItem(key, value);
      } catch {
        // Storage may be unavailable; the in-memory copy still applies for this session.
      }
    },
  };
}

export function loadUserPreferences(storage: PreferencesStorage, key: string): UserDesktopPreferences {
  const raw = storage.read(key);
  if (!raw) return { ...DEFAULT_USER_PREFERENCES };
  try {
    const parsed = JSON.parse(raw) as Partial<UserDesktopPreferences>;
    return {
      ...DEFAULT_USER_PREFERENCES,
      ...parsed,
      accentByTheme: { ...(parsed.accentByTheme ?? {}) },
      windowLayoutByApp: { ...(parsed.windowLayoutByApp ?? {}) },
      widgets: Array.isArray(parsed.widgets) ? parsed.widgets : null,
    };
  } catch {
    return { ...DEFAULT_USER_PREFERENCES };
  }
}

export function saveUserPreferences(storage: PreferencesStorage, key: string, prefs: UserDesktopPreferences): void {
  storage.write(key, JSON.stringify(prefs));
}
