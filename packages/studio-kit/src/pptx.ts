import PptxGenJS from "pptxgenjs";
import { inspectOfficeZip } from "./zip-guard.js";
import type { Deck } from "./deck.js";

type PptxSlide = {
  addText: (text: string, opts: Record<string, unknown>) => void;
  addTable: (rows: Array<Array<{ text: string }>>, opts: Record<string, unknown>) => void;
  addChart: (type: unknown, data: unknown, opts: Record<string, unknown>) => void;
  addNotes: (notes: string) => void;
};

type PptxPres = {
  defineLayout: (layout: { name: string; width: number; height: number }) => void;
  layout: string;
  title: string;
  author: string;
  ChartType: { bar: unknown };
  addSlide: () => PptxSlide;
  write: (opts: { outputType: "nodebuffer" }) => Promise<Buffer | ArrayBuffer | Uint8Array | string>;
};

function createPptx(): PptxPres {
  const Ctor = PptxGenJS as unknown as new () => PptxPres;
  return new Ctor();
}

export async function renderDeckPptx(deck: Deck): Promise<{ bytes: Buffer; slideCount: number }> {
  const pptx = createPptx();
  pptx.defineLayout({ name: "WIDE", width: deck.aspect === "4:3" ? 10 : 13.333, height: deck.aspect === "4:3" ? 7.5 : 7.5 });
  pptx.layout = "WIDE";
  pptx.title = deck.title;
  pptx.author = "DevSpace";

  for (const slide of deck.slides) {
    const s = pptx.addSlide();
    const rtl = slide.direction === "rtl" || deck.direction === "rtl";
    s.addText(slide.title, {
      x: 0.5,
      y: 0.35,
      w: 12,
      h: 0.7,
      fontSize: 28,
      bold: true,
      align: rtl ? "right" : "left",
      fontFace: "Arial",
    });
    let y = 1.2;
    for (const block of slide.blocks) {
      if (block.type === "markdown") {
        s.addText(block.text.replace(/^#+\s*/gm, "").slice(0, 1200), {
          x: 0.5,
          y,
          w: 12,
          h: 2.4,
          fontSize: 16,
          align: rtl ? "right" : "left",
        });
        y += 2.5;
      } else if (block.type === "code") {
        s.addText(block.text.slice(0, 1200), {
          x: 0.5,
          y,
          w: 12,
          h: 2.2,
          fontSize: 12,
          fontFace: "Courier New",
        });
        y += 2.3;
      } else if (block.type === "table") {
        const rows = [block.headers, ...block.rows].filter((r) => r.length);
        if (rows.length) {
          s.addTable(
            rows.map((row) => row.map((cell) => ({ text: cell }))),
            { x: 0.5, y, w: 12, h: 2, fontSize: 12 },
          );
          y += 2.2;
        }
      } else if (block.type === "chart" && block.labels.length) {
        s.addChart(pptx.ChartType.bar, [
          {
            name: slide.title,
            labels: block.labels,
            values: block.values,
          },
        ], { x: 0.5, y, w: 12, h: 3.5 });
        y += 3.6;
      }
      if (y > 6.2) break;
    }
    if (slide.notes) s.addNotes(slide.notes);
  }

  const written = await pptx.write({ outputType: "nodebuffer" });
  const bytes = Buffer.isBuffer(written) ? written : Buffer.from(written as ArrayBuffer);
  return { bytes, slideCount: deck.slides.length };
}

export function countPptxSlides(bytes: Buffer): number {
  const zip = inspectOfficeZip(bytes, { kind: "pptx" });
  return zip.names.filter((name) => /ppt\/slides\/slide\d+\.xml$/i.test(name)).length;
}

export function pptxHasNotes(bytes: Buffer): boolean {
  const zip = inspectOfficeZip(bytes, { kind: "pptx" });
  return zip.names.some((name) => /ppt\/notesSlides\//i.test(name));
}
