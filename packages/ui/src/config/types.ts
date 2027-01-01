export type DesktopSurface = "dev-box" | "admin";

export type DesktopAppKind = "builtin" | "external";

export type DockPlacement = "main" | "companion";

export type WindowLayoutMode = "standard" | "wide" | "maximized";

export type ReducedMotionPreference = "system" | "on" | "off";

export type TextScalePreference = "default" | "large";

/** Declarative definition of an app that can live on a DevSpace desktop. */
export type DesktopAppDefinition = {
  id: string;
  name: string;
  kind: DesktopAppKind;
  dockPlacement: DockPlacement;
  description: string;
  /** Icon rendered inside the dock slot and window titlebar. */
  icon: import("react").ReactNode;
  /** Surfaces where this app exists. Defaults to both. */
  surfaces?: DesktopSurface[];
  /** For external apps (G3 Code, openbot), the command or protocol to launch. */
  externalCommand?: string;
  /** Admin can disable this app in policy (Settings is typically false). */
  adminControllable?: boolean;
  /** Users can pin/unpin this app from their dock. */
  userPinnable?: boolean;
};

/** What the admin controls for the workspace or user. Persisted server-side. */
export type AdminDesktopPolicy = {
  /** Null = all apps allowed. Otherwise allowlist of app ids. */
  enabledAppIds: string[] | null;
  /** Apps forced onto the dock that users cannot unpin. */
  lockedAppIds: string[];
  /** Pinned app versions shown in status & settings (e.g. { "g3-code": "0.14.2" }). */
  appVersions: Record<string, string>;
  /** Arbitrary feature flags exposed to apps and the shell. */
  featureFlags: Record<string, boolean>;
  /** Null = all themes allowed. */
  allowedThemeIds: string[] | null;
  /** Forces a single theme and disables the theme picker. */
  enforceThemeId: string | null;
  /** Region / cluster badge shown in the top bar. */
  regionLabel: string;
  quotaSummary?: { label: string; remainingPercent: number } | null;
};

/** What the end user configures for their own desktop. Persisted locally. */
export type UserDesktopPreferences = {
  themeId: string;
  sceneId: string | null;
  backdropPaused: boolean;
  dockSize: "compact" | "regular" | "large";
  pinnedAppIds: string[] | null;
  showStatusLabels: boolean;
  /** Accent sub-palette per theme id (e.g. { gaming: "cyan" }). */
  accentByTheme: Record<string, string>;
  /** Sound haptics. */
  soundEnabled: boolean;
  /** 0–100 */
  soundVolume: number;
  soundProfile: "auto" | "mechanical" | "paper" | "glass";
  /** Desktop widgets placed on the home screen. */
  /** null = never customized: the starter layout for the surface is shown. */
  widgets: DesktopWidgetInstance[] | null;
  /** Accessibility & comfort preferences. */
  reducedMotion?: ReducedMotionPreference;
  highContrast?: boolean;
  textScale?: TextScalePreference;
  /** Remembered window layout mode per app id. */
  windowLayoutByApp?: Record<string, WindowLayoutMode>;
  /** Whether the user has completed or dismissed the first-run welcome tour. */
  onboardingCompleted?: boolean;
};

export type DesktopWidgetInstance = {
  id: string;
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  config?: Record<string, unknown>;
};

export type ResolvedDesktopApp = DesktopAppDefinition & {
  locked: boolean;
  pinned: boolean;
  version: string | null;
};

export type ResolvedDesktopConfig = {
  themeId: string;
  accentId: string | null;
  soundEnabled: boolean;
  soundVolume: number;
  soundProfile: UserDesktopPreferences["soundProfile"];
  widgets: DesktopWidgetInstance[];
  themeLocked: boolean;
  allowedThemeIds: string[] | null;
  sceneId: string;
  backdropPaused: boolean;
  dockSize: UserDesktopPreferences["dockSize"];
  showStatusLabels: boolean;
  reducedMotion: ReducedMotionPreference;
  highContrast: boolean;
  textScale: TextScalePreference;
  windowLayoutByApp: Record<string, WindowLayoutMode>;
  onboardingCompleted: boolean;
  mainDockApps: ResolvedDesktopApp[];
  companionApps: ResolvedDesktopApp[];
  /** Every app the admin allows, pinned or not (for the Settings pin list). */
  availableApps: ResolvedDesktopApp[];
  featureFlags: Record<string, boolean>;
  regionLabel: string;
};

export type PreferencesStorage = {
  read: (key: string) => string | null;
  write: (key: string, value: string) => void;
};
