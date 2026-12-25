import { gamingTheme } from "./gaming.js";
import type { DesktopThemeDefinition } from "./types.js";

/** All curated themes. Add new themes here (4–5 total, deeply crafted). */
export const THEME_REGISTRY: Record<string, DesktopThemeDefinition> = {
  [gamingTheme.id]: gamingTheme,
};

export const DEFAULT_THEME_ID = gamingTheme.id;

export function listThemes(): DesktopThemeDefinition[] {
  return Object.values(THEME_REGISTRY);
}

export function getTheme(id: string | null | undefined): DesktopThemeDefinition {
  if (id && THEME_REGISTRY[id]) return THEME_REGISTRY[id];
  return THEME_REGISTRY[DEFAULT_THEME_ID] ?? gamingTheme;
}

export function themeCssVariables(theme: DesktopThemeDefinition): Record<string, string> {
  return {
    ...theme.palette,
    ...theme.material,
    "--ds-font-display": theme.typography.display,
    "--ds-font-sans": theme.typography.sans,
    "--ds-font-mono": theme.typography.mono,
  };
}

export type { DesktopThemeDefinition } from "./types.js";
