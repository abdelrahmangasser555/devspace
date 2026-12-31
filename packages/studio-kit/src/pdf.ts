import { promises as fs } from "node:fs";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import type { Deck } from "./deck.js";

const FONT_CANDIDATES = [
  process.env.DEVSPACE_STUDIO_FONT,
  "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
].filter(Boolean) as string[];

async function embedFont(pdf: PDFDocument): Promise<PDFFont> {
  for (const file of FONT_CANDIDATES) {
    try {
      const bytes = await fs.readFile(file);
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

export async function renderDeckPdf(deck: Deck): Promise<{ bytes: Uint8Array; pageCount: number }> {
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
