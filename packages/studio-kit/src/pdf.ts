import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import type { Deck } from "./deck.js";
import { deckToMarkdown } from "./deck.js";
import { Marp } from "@marp-team/marp-core";
import { asDeckResourceError, OFFLINE_EMOJI, restrictDeckResources } from "./deck-resources.js";
import { findChromium, pdfEnginePreference } from "./chrome.js";
import { marpThemeCss } from "./themes.js";

const FONT_CANDIDATES = [
  process.env.DEVSPACE_STUDIO_FONT,
  "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
].filter(Boolean) as string[];

async function embedFont(pdf: PDFDocument): Promise<PDFFont> {
  for (const file of FONT_CANDIDATES) {
    try {
      const bytes = await readFile(file);
      return await pdf.embedFont(bytes, { subset: true });
    } catch {
      // try next
    }
  }
  return pdf.embedFont(StandardFonts.Helvetica);
}

function safeText(font: PDFFont, text: string): string {
  let out = "";
  for (const ch of text) {
    try {
      font.widthOfTextAtSize(ch, 12);
      out += ch;
    } catch {
      out += "?";
    }
  }
  return out;
}

export type PdfEngine = "marp-cli" | "pdf-lib";

export async function renderDeckPdf(deck: Deck): Promise<{ bytes: Uint8Array; pageCount: number; engine: PdfEngine }> {
  // Validate even when Chromium is absent, and never fall back around this check.
  try {
    const validator = new Marp({ html: false, script: false, emoji: OFFLINE_EMOJI });
    validator.use(restrictDeckResources);
    validator.render(deckToMarkdown(deck));
  } catch (error) {
    throw asDeckResourceError(error);
  }
  const pref = pdfEnginePreference();
  if (pref !== "pdflib") {
    const chrome = await findChromium();
    if (chrome) {
      try {
        return await renderDeckPdfMarpCli(deck, chrome);
      } catch {
        if (pref === "marp-cli") throw new Error("marp-cli PDF failed and pdf-lib fallback is disabled.");
      }
    } else if (pref === "marp-cli") {
      throw new Error("Chromium is not installed; set DEVSPACE_STUDIO_PDF_ENGINE=pdflib to use the fallback.");
    }
  }
  const fallback = await renderDeckPdfLib(deck);
  return { ...fallback, engine: "pdf-lib" };
}

async function renderDeckPdfMarpCli(deck: Deck, chrome: string): Promise<{ bytes: Uint8Array; pageCount: number; engine: "marp-cli" }> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "studio-marp-"));
  try {
    const mdPath = path.join(dir, "deck.md");
    const pdfPath = path.join(dir, "deck.pdf");
    const cssPath = path.join(dir, `${deck.theme}.css`);
    await writeFile(cssPath, marpThemeCss(deck.theme), "utf8");
    const markdown = `---
marp: true
theme: ${deck.theme}
html: false
---

${deckToMarkdown(deck)}
`;
    await writeFile(mdPath, markdown, "utf8");
    const enginePath = path.join(dir, "offline-engine.mjs");
    // Marp CLI loads this engine outside the tsx loader. A .ts import fails there
    // ("The specified engine has not resolved"), and the PDF then falls back to pdf-lib.
    const resourcesPath = path.join(dir, "deck-resources.mjs");
    const { build } = await import("esbuild");
    await build({
      entryPoints: [fileURLToPath(new URL("./deck-resources" + (import.meta.url.endsWith(".ts") ? ".ts" : ".js"), import.meta.url))],
      bundle: true,
      format: "esm",
      platform: "node",
      outfile: resourcesPath,
      logLevel: "silent",
    });
    await writeFile(enginePath,
      [
        "import { restrictDeckResources } from " + JSON.stringify(pathToFileURL(resourcesPath).href) + ";",
        "export default ({ marp }) => {",
        "  marp.use(restrictDeckResources);",
        "  marp.use((md) => {",
        "    const nativeEmoji = (tokens, index) => md.utils.escapeHtml(tokens[index].content);",
        "    md.renderer.rules.marp_emoji = nativeEmoji;",
        "    md.renderer.rules.marp_unicode_emoji = nativeEmoji;",
        "  });",
        "  return marp;",
        "};",
      ].join("\n"), "utf8");
    const { marpCli } = await import("@marp-team/marp-cli");
    // GitHub Ubuntu runners disable unprivileged user namespaces, so Chrome
    // exits with "No usable sandbox" unless Marp passes --no-sandbox.
    // Marp CLI does that when CHROME_NO_SANDBOX is set.
    const previousNoSandbox = process.env.CHROME_NO_SANDBOX;
    if (!previousNoSandbox) process.env.CHROME_NO_SANDBOX = "1";
    let code: number;
    try {
      code = await marpCli([
      mdPath,
      "--pdf",
      "--no-stdin",
      "--no-html",
      "--engine",
      enginePath,
      "--theme-set",
      cssPath,
      "--browser-path",
      chrome,
      "-o",
      pdfPath,
    ]);
    } finally {
      if (previousNoSandbox === undefined) delete process.env.CHROME_NO_SANDBOX;
      else process.env.CHROME_NO_SANDBOX = previousNoSandbox;
    }
    if (code !== 0) throw new Error(`marp-cli exited ${code}`);
    const bytes = await readFile(pdfPath);
    return { bytes, pageCount: await pdfPageCount(bytes), engine: "marp-cli" };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** pdf-lib fallback: one page per slide from deck.json. Used when Chromium is missing. */
export async function renderDeckPdfLib(deck: Deck): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const landscape = deck.aspect !== "4:3";
  const width = landscape ? 842 : 595;
  const height = landscape ? 595 : 842;
  const pdf = await PDFDocument.create();
  const font = await embedFont(pdf);
  const bold = font;

  for (const slide of deck.slides) {
    const page = pdf.addPage([width, height]);
    const rtl = slide.direction === "rtl" || deck.direction === "rtl";
    const title = safeText(font, slide.title.slice(0, 80));
    const titleSize = 22;
    const titleWidth = bold.widthOfTextAtSize(title, titleSize);
    const titleX = rtl ? width - 48 - titleWidth : 48;
    page.drawText(title, {
      x: Math.max(24, titleX),
      y: height - 72,
      size: titleSize,
      font: bold,
      color: rgb(0.1, 0.1, 0.12),
    });
    let y = height - 110;
    const body = slide.blocks
      .map((block) => {
        if (block.type === "markdown" || block.type === "code") return block.text;
        if (block.type === "table") return [block.headers.join(" | "), ...block.rows.map((r) => r.join(" | "))].join("\n");
        if (block.type === "chart") return block.labels.map((l, i) => `${l}: ${block.values[i] ?? 0}`).join("\n");
        return block.alt ?? "";
      })
      .join("\n")
      .split("\n");
    for (const line of body.slice(0, 24)) {
      const text = safeText(font, line.replace(/[#*`>-]/g, "").slice(0, 110));
      if (!text) continue;
      page.drawText(text, { x: 48, y, size: 12, font, color: rgb(0.15, 0.15, 0.18) });
      y -= 18;
      if (y < 64) break;
    }
    if (slide.notes) {
      page.drawText(safeText(font, `Notes: ${slide.notes.slice(0, 90)}`), {
        x: 48,
        y: 36,
        size: 9,
        font,
        color: rgb(0.4, 0.4, 0.42),
      });
    }
  }
  const bytes = await pdf.save();
  return { bytes, pageCount: pdf.getPageCount() };
}

export async function pdfPageCount(bytes: Uint8Array): Promise<number> {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  return pdf.getPageCount();
}
