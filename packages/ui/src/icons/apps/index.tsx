import type { ReactNode } from "react";
import { DevsistBlobatar } from "../../DevsistBlobatar.js";
import { findAccent } from "../../theme/accents.js";
import { useDesktopTheme } from "../../theme/DesktopThemeProvider.js";
import { UnifiedLogo, type LogoId } from "./logo-system.js";

export type IconThemeMode = "gaming" | "sketchbook" | "studio";

export type AppLogoProps = {
  size?: number;
  className?: string;
  title?: string;
  /** Force a theme variant; defaults to the active desktop theme. */
  themeMode?: IconThemeMode;
};

export type SketchLogoId = LogoId;

/**
 * Bespoke app logos. Every logo is drawn by the unified 48×48 logo system
 * (`logo-system.tsx`) so all apps share one grid, optical weight, stroke
 * width and tile language within each theme (Gaming, Sketchbook, Studio).
 */
function ThemedLogo(props: { id: LogoId; logo: AppLogoProps }): ReactNode {
  const { iconMode } = useDesktopTheme();
  const mode = props.logo.themeMode ?? iconMode;
  return <UnifiedLogo id={props.id} mode={mode} {...props.logo} />;
}

export function G3CodeLogo(props: AppLogoProps) {
  return <ThemedLogo id="g3-code" logo={props} />;
}
export function DevsistLogo(props: AppLogoProps) {
  const { theme, accentId } = useDesktopTheme();
  const accent = findAccent(theme.accents, accentId ?? theme.defaultAccentId);
  const color = accent?.color ?? "#FF1E3C";
  return (
    <DevsistBlobatar
      size={props.size ?? 48}
      accentColor={color}
      animate={undefined}
      hoverAngry
      className={props.className}
      title={props.title ?? "Devsist"}
    />
  );
}
/** @deprecated Use DevsistLogo. */
export const OpenBotLogo = DevsistLogo;
export function ExplorerLogo(props: AppLogoProps) {
  return <ThemedLogo id="explorer" logo={props} />;
}
export function SkillsLogo(props: AppLogoProps) {
  return <ThemedLogo id="skills" logo={props} />;
}
export function BrainLogo(props: AppLogoProps) {
  return <ThemedLogo id="brain" logo={props} />;
}
export function VideoLogo(props: AppLogoProps) {
  return <ThemedLogo id="video" logo={props} />;
}
export function PresentationsLogo(props: AppLogoProps) {
  return <ThemedLogo id="presentations" logo={props} />;
}
export function FinanceLogo(props: AppLogoProps) {
  return <ThemedLogo id="finance" logo={props} />;
}
export function DocumentsLogo(props: AppLogoProps) {
  return <ThemedLogo id="documents" logo={props} />;
}
export function DiagramsLogo(props: AppLogoProps) {
  return <ThemedLogo id="diagrams" logo={props} />;
}
export function DataLogo(props: AppLogoProps) {
  return <ThemedLogo id="data" logo={props} />;
}
export function ImagesLogo(props: AppLogoProps) {
  return <ThemedLogo id="images" logo={props} />;
}
export function AudioLogo(props: AppLogoProps) {
  return <ThemedLogo id="audio" logo={props} />;
}
export function ConnectionsLogo(props: AppLogoProps) {
  return <ThemedLogo id="connections" logo={props} />;
}
export function UsageLogo(props: AppLogoProps) {
  return <ThemedLogo id="usage" logo={props} />;
}
export function SettingsLogo(props: AppLogoProps) {
  return <ThemedLogo id="settings" logo={props} />;
}
export function UsersLogo(props: AppLogoProps) {
  return <ThemedLogo id="users" logo={props} />;
}
export function ClusterLogo(props: AppLogoProps) {
  return <ThemedLogo id="cluster" logo={props} />;
}
export function LogsLogo(props: AppLogoProps) {
  return <ThemedLogo id="logs" logo={props} />;
}
export function ReleasesLogo(props: AppLogoProps) {
  return <ThemedLogo id="releases" logo={props} />;
}

export const APP_LOGOS = {
  "g3-code": G3CodeLogo,
  devsist: DevsistLogo,
  openbot: DevsistLogo,
  explorer: ExplorerLogo,
  skills: SkillsLogo,
  brain: BrainLogo,
  video: VideoLogo,
  presentations: PresentationsLogo,
  finance: FinanceLogo,
  documents: DocumentsLogo,
  diagrams: DiagramsLogo,
  data: DataLogo,
  images: ImagesLogo,
  audio: AudioLogo,
  connections: ConnectionsLogo,
  usage: UsageLogo,
  settings: SettingsLogo,
  users: UsersLogo,
  cluster: ClusterLogo,
  logs: LogsLogo,
  releases: ReleasesLogo,
} as const;

export type AppLogoId = keyof typeof APP_LOGOS;
