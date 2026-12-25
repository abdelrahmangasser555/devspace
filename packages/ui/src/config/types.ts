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
};

export type ResolvedDesktopApp = DesktopAppDefinition & {
  locked: boolean;
  pinned: boolean;
  version: string | null;
};

export type ResolvedDesktopConfig = {
  themeId: string;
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
