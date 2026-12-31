import { Marp } from "@marp-team/marp-core";
import type { Deck } from "./deck.js";
import { deckToMarkdown } from "./deck.js";
import { marpThemeCss } from "./themes.js";

/** Official Marp Core (`html: false`) — no custom Marpit glue. */
export function renderDeckHtml(deck: Deck): { html: string; css: string; slideCount: number; engine: "marp-core" } {
  const marp = new Marp({
    html: false,
    script: false,
    minifyCSS: true,
  });
  const theme = marp.themeSet.add(marpThemeCss(deck.theme));
  marp.themeSet.default = theme;
  const markdown = deckToMarkdown(deck);
  const rendered = marp.render(markdown);
  let body = rendered.html;
  const rawCount = (body.match(/<section\b/gi) ?? []).length;
  if (rawCount === deck.slides.length + 1) {
    body = body.replace(/<section\b[^>]*>\s*<\/section>/i, "");
  }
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
  return { html: wrapped, css: rendered.css, slideCount: deck.slides.length, engine: "marp-core" };
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
