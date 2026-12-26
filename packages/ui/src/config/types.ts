import type { ReactNode } from "react";

export type DesktopSurface = "dev-box" | "admin";

/**
 * A dock app. Registered once per surface; availability is governed by the
 * admin policy and then layered with the user's own preferences.
 */
export type DesktopAppDefinition = {
  id: string;
  name: string;
  kind: "external" | "builtin";
  dockPlacement: "main" | "companion";
  description: string;
  icon: ReactNode;
  /** Native command / app key used by the Tauri bridge for external apps. */
  externalCommand?: string;
  /** Admin can enable, disable, or lock this app. */
  adminControllable: boolean;
  /** User may pin or unpin this app. */
  userPinnable: boolean;
  /** Surfaces this app belongs to. Empty means both. */
  surfaces?: DesktopSurface[];
};

/**
 * What the DevSpace admin configures for a desktop (region / fleet wide).
 * Admin decisions always govern availability.
 */
export type AdminDesktopPolicy = {
  /** Apps the admin allows. `null` means every registered app. */
  enabledAppIds: string[] | null;
  /** Apps the user cannot unpin or hide. */
  lockedAppIds: string[];
  /** Pinned app versions per app id (external apps). */
  appVersions: Record<string, string>;
  featureFlags: Record<string, boolean>;
  /** Themes the user may choose from. `null` means every registered theme. */
  allowedThemeIds: string[] | null;
  /** Forces one theme for everyone; user theme choice is ignored. */
  enforceThemeId: string | null;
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
  /** Widget ids the user has removed or never added are tracked implicitly by absence. */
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
