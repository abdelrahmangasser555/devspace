import { gamingTheme } from "./gaming.js";
import { sketchbookTheme } from "./sketchbook.js";
import { studioTheme } from "./studio.js";
import { accentVariables, findAccent } from "./accents.js";
import type { DesktopThemeDefinition } from "./types.js";

/** All curated themes (Gaming, Sketchbook, Studio). Add a theme by registering one definition here. */
export const THEME_REGISTRY: Record<string, DesktopThemeDefinition> = {
  [gamingTheme.id]: gamingTheme,
  [sketchbookTheme.id]: sketchbookTheme,
  [studioTheme.id]: studioTheme,
};

export const DEFAULT_THEME_ID = gamingTheme.id;

/** Themes shown in pickers (Studio hidden while focus is Gaming + Comfy). */
export const ACTIVE_THEME_IDS = ["gaming", "sketchbook"] as const;

export function listThemes(): DesktopThemeDefinition[] {
  return Object.values(THEME_REGISTRY);
}

export function listActiveThemes(): DesktopThemeDefinition[] {
  return ACTIVE_THEME_IDS.map((id) => THEME_REGISTRY[id]).filter(Boolean);
}

export function getTheme(id: string | null | undefined): DesktopThemeDefinition {
  if (id && THEME_REGISTRY[id]) return THEME_REGISTRY[id];
  return THEME_REGISTRY[DEFAULT_THEME_ID] ?? gamingTheme;
}

export function themeCssVariables(theme: DesktopThemeDefinition, accentId?: string | null): Record<string, string> {
  const accent = findAccent(theme.accents, accentId ?? theme.defaultAccentId);
  return {
    ...theme.palette,
    ...theme.material,
    ...(accent ? accentVariables(accent) : {}),
    "--ds-font-display": theme.typography.display,
    "--ds-font-sans": theme.typography.sans,
    "--ds-font-mono": theme.typography.mono,
  };
}

export { GAMING_ACCENTS, findAccent } from "./accents.js";
export type { AccentDefinition } from "./accents.js";
export type { DesktopThemeDefinition, IconThemeMode } from "./types.js";
