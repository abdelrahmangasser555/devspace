import { Marpit } from "@marp-team/marpit";
import type { Deck } from "./deck.js";
import { deckToMarkdown } from "./deck.js";

const THEME_CSS: Record<string, string> = {
  gaming: `section { background: #0a0c10; color: #f2f4f8; font-family: "Eurostile", "Trebuchet MS", sans-serif; padding: 48px; } h1 { color: #ff3b5c; }`,
  sketchbook: `section { background: #f6f1e7; color: #2a241c; font-family: "Iowan Old Style", Georgia, serif; padding: 48px; } h1 { color: #5b4636; }`,
  studio: `section { background: #f4f4f2; color: #161616; font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; padding: 48px; } h1 { letter-spacing: 0.04em; }`,
  export: `section { background: #ffffff; color: #111111; font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; padding: 48px; }`,
};

export function renderDeckHtml(deck: Deck): { html: string; css: string; slideCount: number } {
  const marpit = new Marpit();
  const theme = marpit.themeSet.add(`/* @theme ${deck.theme} */\n${THEME_CSS[deck.theme] ?? THEME_CSS.export}`);
  marpit.themeSet.default = theme;
  const markdown = deckToMarkdown(deck);
  const rendered = marpit.render(markdown);
  let body = rendered.html;
  const rawCount = (body.match(/<section\b/gi) ?? []).length;
  if (rawCount === deck.slides.length + 1) {
    body = body.replace(/<section\b[^>]*>\s*<\/section>/i, "");
  }
  const slideCount = deck.slides.length;
  const wrapped = `<!doctype html>
<html lang="${escapeAttr(deck.language)}" dir="${deck.direction === "rtl" ? "rtl" : "ltr"}">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${escapeAttr(deck.title)}</title>
<style>${rendered.css}\nsection { box-sizing: border-box; width: 1280px; height: 720px; }\n</style>
</head>
<body>
${body}
</body>
</html>`;
  return { html: wrapped, css: rendered.css, slideCount };
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
