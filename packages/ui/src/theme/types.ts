import type { ReactNode } from "react";
import type { AccentDefinition } from "./accents.js";

export type IconThemeMode = "gaming" | "sketchbook" | "studio";

/**
 * A curated desktop theme. Themes are token sets: switching a theme updates
 * palette, surface material, typography, the default backdrop scene, and the
 * icon look, while layout and structure stay identical.
 *
 * To add a theme: add one `DesktopThemeDefinition` here, register it in
 * `THEME_REGISTRY`, and add a matching `[data-theme="<id>"]` block in
 * `themes.css` if the tokens need static fallbacks. Nothing else changes.
 */
export type DesktopThemeDefinition = {
  id: string;
  name: string;
  tagline: string;
  /** CSS custom properties applied on the document root (keys include the leading `--`). */
  palette: Record<string, string>;
  /** Glass / blur / border / radius / specular material tokens. */
  material: Record<string, string>;
  typography: {
    display: string;
    sans: string;
    mono: string;
  };
  defaultSceneId: string;
  /** Dock and companion-pod corner geometry for this theme. */
  dockShape: "chamfered" | "rounded" | "sharp" | "sketch";
  /** 45° corner cut, in px, used when dockShape is chamfered. */
  dockCornerCutPx?: number;
  iconStyle: "precision-line" | "rounded-line" | "solid";
  /** Which bespoke app-logo variant this theme uses. */
  iconMode: IconThemeMode;
  /** Optional accent sub-palettes the user can pick (Gaming ships five). */
  accents?: AccentDefinition[];
  defaultAccentId?: string;
  /** Small swatch colors for theme pickers. */
  swatch: [string, string, string];
};

export type BackdropSceneProps = {
  /** Unique prefix for SVG definition ids. */
  uid: string;
};

export type BackdropSceneDefinition = {
  id: string;
  name: string;
  /** Themes this scene was designed for; it still tints itself from any theme's tokens. */
  themeIds: string[];
  Component: (props: BackdropSceneProps) => ReactNode;
};
