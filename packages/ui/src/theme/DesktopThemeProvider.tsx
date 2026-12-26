import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import { DEFAULT_THEME_ID, getTheme, themeCssVariables, THEME_REGISTRY } from "./registry.js";
import { findAccent } from "./accents.js";
import type { DesktopThemeDefinition, IconThemeMode } from "./types.js";

type ThemeContextValue = {
  theme: DesktopThemeDefinition;
  themes: DesktopThemeDefinition[];
  /** Active accent id (only meaningful when the theme declares accents). */
  accentId: string | null;
  iconMode: IconThemeMode;
};

const ThemeContext = createContext<ThemeContextValue>({
  theme: getTheme(DEFAULT_THEME_ID),
  themes: Object.values(THEME_REGISTRY),
  accentId: null,
  iconMode: "gaming",
});

/**
 * Applies `data-theme`, `data-accent` and the theme's CSS custom properties on
 * the document root so every shell surface, chart, icon and backdrop scene
 * reads the same tokens.
 */
export function DesktopThemeProvider(props: { themeId?: string | null; accentId?: string | null; children: ReactNode }) {
  const theme = getTheme(props.themeId);
  const accent = findAccent(theme.accents, props.accentId ?? theme.defaultAccentId);
  const accentId = accent?.id ?? null;
  const value = useMemo<ThemeContextValue>(
    () => ({ theme, themes: Object.values(THEME_REGISTRY), accentId, iconMode: theme.iconMode }),
    [theme, accentId],
  );

  useEffect(() => {
    const root = document.documentElement;
    const previous = root.getAttribute("data-theme");
    const vars = themeCssVariables(theme, accentId);
    root.setAttribute("data-theme", theme.id);
    root.setAttribute("data-icon-style", theme.iconStyle);
    root.setAttribute("data-icon-mode", theme.iconMode);
    if (accentId) root.setAttribute("data-accent", accentId);
    else root.removeAttribute("data-accent");
    for (const [key, val] of Object.entries(vars)) root.style.setProperty(key, val);
    return () => {
      if (previous) root.setAttribute("data-theme", previous);
    };
  }, [theme, accentId]);

  return <ThemeContext.Provider value={value}>{props.children}</ThemeContext.Provider>;
}

export function useDesktopTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
