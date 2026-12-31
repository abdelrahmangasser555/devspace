export { SignInPanel } from "./SignInPanel.js";
export { AppShell } from "./AppShell.js";
export type { NavItem } from "./AppShell.js";

// Theme system
export { DesktopThemeProvider, useDesktopTheme } from "./theme/DesktopThemeProvider.js";
export {
  THEME_REGISTRY,
  DEFAULT_THEME_ID,
  getTheme,
  listThemes,
  listActiveThemes,
  themeCssVariables,
} from "./theme/registry.js";
export { gamingTheme } from "./theme/gaming.js";
export type { DesktopThemeDefinition, BackdropSceneDefinition, BackdropSceneProps } from "./theme/types.js";

// Backdrop engine
export { DesktopBackdrop, SCENE_REGISTRY, DEFAULT_SCENE_ID, listScenes } from "./backdrop/DesktopBackdrop.js";
export { DesktopBootGate } from "./boot/DesktopBootGate.js";
export { GLITCH_CYCLE_S } from "./brand/glitchConfig.js";

// App & policy config engine
export {
  DEFAULT_ADMIN_POLICY,
  DEFAULT_USER_PREFERENCES,
  resolveDesktopConfig,
  browserPreferencesStorage,
  loadUserPreferences,
  saveUserPreferences,
} from "./config/resolve.js";
export type {
  AdminDesktopPolicy,
  UserDesktopPreferences,
  DesktopAppDefinition,
  DesktopSurface,
  ResolvedDesktopApp,
  ResolvedDesktopConfig,
  PreferencesStorage,
  WindowLayoutMode,
  ReducedMotionPreference,
  TextScalePreference,
} from "./config/types.js";

// Shell
export { DesktopShell } from "./shell/DesktopShell.js";
export type { DesktopShellProps, DesktopShellApp, DesktopAppRenderContext } from "./shell/DesktopShell.js";
export { TopStatusBar, DevSpaceMark } from "./shell/TopStatusBar.js";
export type { StatusIndicator, StatusTone } from "./shell/TopStatusBar.js";
export { DesktopDock } from "./shell/DesktopDock.js";
export type { DockAppBadgeState, DockContextMenuItem } from "./shell/DesktopDock.js";
export { DesktopWindow, SpatialStage, useEscape } from "./shell/SpatialStage.js";
export { SpatialExpandList } from "./shell/SpatialExpandList.js";
export type { SpatialExpandItem } from "./shell/SpatialExpandList.js";
export { IconButton, InfoHint, Toggle, Segmented, MeterBar } from "./shell/controls.js";
export { ToastProvider, useToast } from "./shell/ToastProvider.js";
export type { ToastApi, ToastInput, ToastTone } from "./shell/ToastProvider.js";
export { CommandPalette } from "./shell/CommandPalette.js";
export type { CommandCategory, CommandSearchItem, CommandSearchProvider, CommandPaletteProps } from "./shell/CommandPalette.js";
export { OnboardingTour } from "./shell/OnboardingTour.js";
export type { OnboardingTourProps } from "./shell/OnboardingTour.js";

// Charts (EvilCharts aesthetic)
export {
  GlowingLineChart,
  DottedLineChart,
  GlowingBarChart,
  GradientAreaChart,
  ClippedAreaChart,
  RadialMeterChart,
  RadarTelemetryChart,
  ActivityRhythmChart,
  MicroSparkline,
  ChartLegend,
  ChartFrame,
} from "./charts/index.js";
export type { ChartSeries, ChartDatum } from "./charts/index.js";

// Animate UI action icons
export * from "./icons/animated/index.js";

// Bespoke app logos
export * from "./icons/apps/index.js";
export { PowerBarMeter, MiniPowerBars } from "./shell/PowerBarMeter.js";
export type { PowerBarMeterProps } from "./shell/PowerBarMeter.js";

// Sound haptics (procedural Web Audio)
export { SoundHapticsProvider, useSoundHaptics, playHaptic } from "./sound/SoundHapticsProvider.js";
export { SOUND_PROFILES, profileForTheme, resolveSoundProfile, configureSoundHaptics } from "./sound/engine.js";
export type { HapticKind, SoundProfileId, SoundProfileSetting } from "./sound/engine.js";
export { GAMING_ACCENTS } from "./theme/registry.js";
export type { AccentDefinition, IconThemeMode } from "./theme/registry.js";
export type { DesktopWidgetInstance } from "./config/types.js";
export { WidgetCanvas } from "./widgets/WidgetCanvas.js";
export { WidgetDrawer } from "./widgets/WidgetDrawer.js";
export { WIDGET_REGISTRY, listWidgets, defaultWidgetLayout, placeWidget, clampWidget } from "./widgets/registry.js";
export type { WidgetData, WidgetDefinition } from "./widgets/types.js";

export { DesktopSettings } from "./shell/DesktopSettings.js";
export type { SettingsSection } from "./shell/DesktopSettings.js";
export { AnimatePresence, motion } from "motion/react";
