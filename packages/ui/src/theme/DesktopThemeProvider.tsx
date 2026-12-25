import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import { DEFAULT_THEME_ID, getTheme, themeCssVariables, THEME_REGISTRY } from "./registry.js";
import type { DesktopThemeDefinition } from "./types.js";

type ThemeContextValue = {
  theme: DesktopThemeDefinition;
  themes: DesktopThemeDefinition[];
};

const ThemeContext = createContext<ThemeContextValue>({
  theme: getTheme(DEFAULT_THEME_ID),
  themes: Object.values(THEME_REGISTRY),
});

/**
 * Applies `data-theme` and the theme's CSS custom properties on the document
 * root so every shell surface, chart, and backdrop scene reads the same tokens.
 */
export function DesktopThemeProvider(props: { themeId?: string | null; children: ReactNode }) {
  const theme = getTheme(props.themeId);
  const value = useMemo<ThemeContextValue>(() => ({ theme, themes: Object.values(THEME_REGISTRY) }), [theme]);

  useEffect(() => {
    const root = document.documentElement;
    const previous = root.getAttribute("data-theme");
    const vars = themeCssVariables(theme);
    root.setAttribute("data-theme", theme.id);
    root.setAttribute("data-icon-style", theme.iconStyle);
    for (const [key, val] of Object.entries(vars)) root.style.setProperty(key, val);
    return () => {
      if (previous) root.setAttribute("data-theme", previous);
    };
  }, [theme]);

  return <ThemeContext.Provider value={value}>{props.children}</ThemeContext.Provider>;
}

export function useDesktopTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
