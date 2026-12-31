/** Marp theme CSS used by Marp Core and marp-cli. Official `/* @theme *\/` header required. */
export const DECK_THEME_CSS: Record<string, string> = {
  gaming: `section { background: #0a0c10; color: #f2f4f8; font-family: "Eurostile", "Trebuchet MS", sans-serif; padding: 48px; } h1 { color: #ff3b5c; }`,
  sketchbook: `section { background: #f6f1e7; color: #2a241c; font-family: "Iowan Old Style", Georgia, serif; padding: 48px; } h1 { color: #5b4636; }`,
  studio: `section { background: #f4f4f2; color: #161616; font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; padding: 48px; } h1 { letter-spacing: 0.04em; }`,
  export: `section { background: #ffffff; color: #111111; font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; padding: 48px; }`,
};

export function marpThemeCss(theme: string): string {
  return `/* @theme ${theme} */\n${DECK_THEME_CSS[theme] ?? DECK_THEME_CSS.export}`;
}
