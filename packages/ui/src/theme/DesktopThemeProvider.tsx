import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { DEFAULT_THEME_ID, getTheme, themeCssVariables, THEME_REGISTRY } from "./registry.js";
import { findAccent } from "./accents.js";
import type { DesktopThemeDefinition, IconThemeMode } from "./types.js";
import type { ReducedMotionPreference, TextScalePreference } from "../config/types.js";

type ThemeContextValue = {
  theme: DesktopThemeDefinition;
  themes: DesktopThemeDefinition[];
  /** Active accent id (only meaningful when the theme declares accents). */
  accentId: string | null;
  iconMode: IconThemeMode;
  reducedMotion: boolean;
  highContrast: boolean;
  textScale: TextScalePreference;
};

const ThemeContext = createContext<ThemeContextValue>({
  theme: getTheme(DEFAULT_THEME_ID),
  themes: Object.values(THEME_REGISTRY),
  accentId: null,
  iconMode: "gaming",
  reducedMotion: false,
  highContrast: false,
  textScale: "default",
});

function readSystemReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Applies `data-theme`, `data-accent`, `data-reduced-motion`, `data-contrast`,
 * `data-text-scale`, and the theme's CSS custom properties on the document root so
 * every shell surface, chart, icon and backdrop scene reads the same tokens.
 */
export function DesktopThemeProvider(props: {
  themeId?: string | null;
  accentId?: string | null;
  reducedMotion?: ReducedMotionPreference;
  highContrast?: boolean;
  textScale?: TextScalePreference;
  children: ReactNode;
}) {
  const theme = getTheme(props.themeId);
  const accent = findAccent(theme.accents, props.accentId ?? theme.defaultAccentId);
  const accentId = accent?.id ?? null;
  const prefMotion = props.reducedMotion ?? "system";
  const [systemReduced, setSystemReduced] = useState<boolean>(readSystemReducedMotion);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setSystemReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setSystemReduced(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const reducedMotion = prefMotion === "on" || (prefMotion === "system" && systemReduced);
  const highContrast = Boolean(props.highContrast);
  const textScale: TextScalePreference = props.textScale === "large" ? "large" : "default";

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, themes: Object.values(THEME_REGISTRY), accentId, iconMode: theme.iconMode, reducedMotion, highContrast, textScale }),
    [theme, accentId, reducedMotion, highContrast, textScale],
  );

  useEffect(() => {
    const root = document.documentElement;
    const previous = root.getAttribute("data-theme");
    const vars = themeCssVariables(theme, accentId);
    root.setAttribute("data-theme", theme.id);
    root.setAttribute("data-icon-style", theme.iconStyle);
    root.setAttribute("data-icon-mode", theme.iconMode);
    root.setAttribute("data-reduced-motion", reducedMotion ? "true" : "false");
    root.setAttribute("data-contrast", highContrast ? "high" : "default");
    root.setAttribute("data-text-scale", textScale);
    if (accentId) root.setAttribute("data-accent", accentId);
    else root.removeAttribute("data-accent");
    for (const [key, val] of Object.entries(vars)) root.style.setProperty(key, val);
    return () => {
      if (previous) root.setAttribute("data-theme", previous);
    };
  }, [theme, accentId, reducedMotion, highContrast, textScale]);

  return <ThemeContext.Provider value={value}>{props.children}</ThemeContext.Provider>;
}

export function useDesktopTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
