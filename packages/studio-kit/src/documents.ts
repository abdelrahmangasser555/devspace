import os from "node:os";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { Document, Packer, Paragraph, HeadingLevel, TextRun } from "docx";
import MarkdownIt from "markdown-it";
import { StudioError } from "./errors.js";
import { STUDIO_LIMITS } from "./limits.js";
import { inspectOfficeZip } from "./zip-guard.js";
import { commandAvailable, spawnArgv } from "./spawn.js";
import { writeAtomic } from "./paths.js";
import { promises as fs } from "node:fs";
import path from "node:path";

export type DocumentBlock =
  | { type: "heading"; text: string; level?: 1 | 2 | 3 }
  | { type: "paragraph"; text: string }
  | { type: "list"; items: string[] }
  | { type: "code"; text: string }
  | { type: "table"; rows: string[][] };

export type StudioDocumentBody = {
  title: string;
  blocks: DocumentBlock[];
};

const md = new MarkdownIt({ html: false, linkify: false, breaks: false });

export function parseDocumentBody(raw: unknown): StudioDocumentBody {
  if (!raw || typeof raw !== "object") throw new StudioError("invalid_document", "A document body is required.");
  const rec = raw as Record<string, unknown>;
  const title = typeof rec.title === "string" && rec.title.trim() ? rec.title.trim().slice(0, 200) : "Document";
  const blocksIn = Array.isArray(rec.blocks) ? rec.blocks : [];
  if (blocksIn.length > 500) throw new StudioError("invalid_document", "Too many blocks.", 413);
  const blocks: DocumentBlock[] = [];
  for (const item of blocksIn) {
    if (!item || typeof item !== "object") continue;
    const b = item as Record<string, unknown>;
    if (b.type === "heading" && typeof b.text === "string") {
      const level = b.level === 2 || b.level === 3 ? b.level : 1;
      blocks.push({ type: "heading", text: b.text.slice(0, 500), level });
    } else if (b.type === "paragraph" && typeof b.text === "string") {
      blocks.push({ type: "paragraph", text: b.text.slice(0, 20_000) });
    } else if (b.type === "list" && Array.isArray(b.items)) {
      blocks.push({ type: "list", items: b.items.filter((x): x is string => typeof x === "string").slice(0, 100) });
    } else if (b.type === "code" && typeof b.text === "string") {
      blocks.push({ type: "code", text: b.text.slice(0, 20_000) });
    } else if (b.type === "table" && Array.isArray(b.rows)) {
      const rows = b.rows
        .filter(Array.isArray)
        .slice(0, 100)
        .map((row) => (row as unknown[]).filter((c): c is string => typeof c === "string").slice(0, 20));
      blocks.push({ type: "table", rows });
    }
  }
  return { title, blocks };
}

export function markdownToDocument(markdown: string, title = "Document"): StudioDocumentBody {
  if (markdown.length > STUDIO_LIMITS.maxMarkdownBytes) {
    throw new StudioError("too_large", "Markdown is too large.", 413);
  }
  const blocks: DocumentBlock[] = [];
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let para: string[] = [];
  const flush = () => {
    const text = para.join(" ").trim();
    if (text) blocks.push({ type: "paragraph", text });
    para = [];
  };
  for (const line of lines) {
    if (/^#{1,3}\s+/.test(line)) {
      flush();
      const level = (line.match(/^#+/)?.[0].length ?? 1) as 1 | 2 | 3;
      blocks.push({ type: "heading", text: line.replace(/^#{1,3}\s+/, "").trim(), level: level > 3 ? 3 : level });
    } else if (/^[-*]\s+/.test(line)) {
      flush();
      const last = blocks[blocks.length - 1];
      if (last?.type === "list") last.items.push(line.replace(/^[-*]\s+/, ""));
      else blocks.push({ type: "list", items: [line.replace(/^[-*]\s+/, "")] });
    } else if (!line.trim()) {
      flush();
    } else {
      para.push(line.trim());
    }
  }
  flush();
  return { title, blocks };
}

export function documentToMarkdown(doc: StudioDocumentBody): string {
  const lines: string[] = [`# ${doc.title}`, ""];
  for (const b of doc.blocks) {
    if (b.type === "heading") lines.push(`${"#".repeat(b.level ?? 1)} ${b.text}`, "");
    else if (b.type === "paragraph") lines.push(b.text, "");
    else if (b.type === "list") lines.push(...b.items.map((i) => `- ${i}`), "");
    else if (b.type === "code") lines.push("```", b.text, "```", "");
    else if (b.type === "table" && b.rows[0]) {
      lines.push(`| ${b.rows[0].join(" | ")} |`);
      lines.push(`| ${b.rows[0].map(() => "---").join(" | ")} |`);
      for (const row of b.rows.slice(1)) lines.push(`| ${row.join(" | ")} |`);
      lines.push("");
    }
  }
  return `${lines.join("\n")}\n`;
}

export function renderDocumentHtml(doc: StudioDocumentBody): { html: string; engine: "markdown-it" } {
  const markdown = documentToMarkdown(doc);
  const body = md.render(markdown);
  const html = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"/><title>${escapeHtml(doc.title)}</title></head><body>${body}</body></html>`;
  return { html, engine: "markdown-it" };
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export async function renderDocumentPdfLib(doc: StudioDocumentBody): Promise<{ bytes: Uint8Array; pageCount: number; engine: "pdf-lib" }> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pageSize: [number, number] = [595.28, 841.89];
  let page = pdf.addPage(pageSize);
  let y = 800;
  const draw = (text: string, size: number, useBold = false) => {
    const f = useBold ? bold : font;
    const wrapped = wrap(text, f, size, 500);
    for (const line of wrapped) {
      if (y < 48) {
        page = pdf.addPage(pageSize);
        y = 800;
      }
      page.drawText(line.slice(0, 500), { x: 48, y, size, font: f, color: rgb(0.1, 0.1, 0.12) });
      y -= size + 6;
    }
    y -= 8;
  };
  draw(doc.title, 18, true);
  for (const b of doc.blocks) {
    if (b.type === "heading") draw(b.text, b.level === 1 ? 16 : 13, true);
    else if (b.type === "paragraph") draw(b.text, 11);
    else if (b.type === "list") for (const item of b.items) draw(`• ${item}`, 11);
    else if (b.type === "code") draw(b.text, 9);
    else if (b.type === "table") for (const row of b.rows) draw(row.join("  |  "), 10);
  }
  const bytes = await pdf.save();
  return { bytes, pageCount: pdf.getPageCount(), engine: "pdf-lib" };
}

function wrap(text: string, font: { widthOfTextAtSize: (t: string, s: number) => number }, size: number, max: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const word of words) {
    const next = cur ? `${cur} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > max && cur) {
      lines.push(cur);
      cur = word;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [""];
}

export async function renderDocumentDocx(doc: StudioDocumentBody): Promise<{ bytes: Buffer; engine: "docx" }> {
  const children: Paragraph[] = [
    new Paragraph({ text: doc.title, heading: HeadingLevel.TITLE }),
  ];
  for (const b of doc.blocks) {
    if (b.type === "heading") {
      children.push(
        new Paragraph({
          text: b.text,
          heading: b.level === 1 ? HeadingLevel.HEADING_1 : b.level === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3,
        }),
      );
    } else if (b.type === "paragraph") {
      children.push(new Paragraph({ children: [new TextRun(b.text)] }));
    } else if (b.type === "list") {
      for (const item of b.items) children.push(new Paragraph({ text: item, bullet: { level: 0 } }));
    } else if (b.type === "code") {
      children.push(new Paragraph({ children: [new TextRun({ text: b.text, font: "Courier New" })] }));
    } else if (b.type === "table" && b.rows[0]) {
      for (const row of b.rows) children.push(new Paragraph({ text: row.join(" | ") }));
    }
  }
  const file = new Document({ sections: [{ children }] });
  const bytes = Buffer.from(await Packer.toBuffer(file));
  inspectOfficeZip(bytes, { kind: "any" });
  return { bytes, engine: "docx" };
}

export async function exportDocumentWithPandoc(options: {
  markdown: string;
  format: "html" | "pdf" | "docx";
  workDir: string;
  outputPath: string;
}): Promise<{ engine: "pandoc"; outputPath: string } | null> {
  if (!(await commandAvailable("pandoc"))) return null;
  const src = path.join(options.workDir, "source.md");
  await writeAtomic(src, options.markdown);
  const result = await spawnArgv(
    "pandoc",
    [src, "-o", options.outputPath, "--from", "markdown", "--to", options.format === "html" ? "html5" : options.format],
    { timeoutMs: 60_000, cwd: options.workDir },
  );
  if (result.timedOut) throw new StudioError("timeout", "Pandoc timed out.", 500);
  if (result.code !== 0) throw new StudioError("export_failed", "Pandoc failed to convert the document.", 400);
  return { engine: "pandoc", outputPath: options.outputPath };
}

export async function mergePdfs(files: Buffer[]): Promise<{ bytes: Uint8Array; pageCount: number }> {
  if (files.length < 1) throw new StudioError("invalid_document", "At least one PDF is required.");
  if (files.length > 50) throw new StudioError("too_large", "Too many PDFs.", 413);
  const out = await PDFDocument.create();
  for (const buf of files) {
    if (buf.length > STUDIO_LIMITS.maxDocumentBytes) throw new StudioError("too_large", "A PDF is too large.", 413);
    let src: PDFDocument;
    try {
      src = await PDFDocument.load(buf, { ignoreEncryption: false, updateMetadata: false });
    } catch {
      throw new StudioError("invalid_pdf", "The file is not a valid PDF.");
    }
    const pages = await out.copyPages(src, src.getPageIndices());
    for (const page of pages) out.addPage(page);
    if (out.getPageCount() > 500) throw new StudioError("too_large", "Too many pages.", 413);
  }
  const bytes = await out.save();
  return { bytes, pageCount: out.getPageCount() };
}

export async function extractPdfPages(buf: Buffer, pages: number[]): Promise<{ bytes: Uint8Array; pageCount: number }> {
  let src: PDFDocument;
  try {
    src = await PDFDocument.load(buf, { ignoreEncryption: false, updateMetadata: false });
  } catch {
    throw new StudioError("invalid_pdf", "The file is not a valid PDF.");
  }
  const count = src.getPageCount();
  const indices = pages.map((n) => n - 1);
  if (indices.some((i) => !Number.isInteger(i) || i < 0 || i >= count)) {
    throw new StudioError("invalid_pages", "Page numbers are out of range.");
  }
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, indices);
  for (const page of copied) out.addPage(page);
  const bytes = await out.save();
  return { bytes, pageCount: out.getPageCount() };
}

export async function splitPdf(buf: Buffer): Promise<Array<{ bytes: Uint8Array; page: number }>> {
  let src: PDFDocument;
  try {
    src = await PDFDocument.load(buf, { ignoreEncryption: false, updateMetadata: false });
  } catch {
    throw new StudioError("invalid_pdf", "The file is not a valid PDF.");
  }
  const count = src.getPageCount();
  if (count > 100) throw new StudioError("too_large", "Too many pages to split.", 413);
  const parts: Array<{ bytes: Uint8Array; page: number }> = [];
  for (let i = 0; i < count; i++) {
    const out = await PDFDocument.create();
    const [page] = await out.copyPages(src, [i]);
    out.addPage(page);
    parts.push({ bytes: await out.save(), page: i + 1 });
  }
  return parts;
}

export async function extractPdfText(buf: Buffer): Promise<{ pages: string[]; text: string; engine: "pdfjs" }> {
  if (buf.length < 5 || buf.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new StudioError("invalid_pdf", "The file is not a valid PDF.");
  }
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({
    data: new Uint8Array(buf),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: true,
    stopAtErrors: true,
  });
  const doc = await task.promise;
  if (doc.numPages > 200) {
    await doc.destroy();
    throw new StudioError("too_large", "Too many pages.", 413);
  }
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const text = content.items.map((item) => ("str" in item ? item.str : "")).join(" ");
    pages.push(text);
  }
  await doc.destroy();
  return { pages, text: pages.join("\n"), engine: "pdfjs" };
}

export async function renderPdfThumbnails(
  buf: Buffer,
  options: { width?: number; maxPages?: number } = {},
): Promise<Array<{ page: number; png: Buffer }>> {
  if (buf.length < 5 || buf.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new StudioError("invalid_pdf", "The file is not a valid PDF.");
  }
  const width = Math.min(Math.max(options.width ?? 256, 32), 256);
  const maxPages = Math.min(options.maxPages ?? 20, 20);
  if (await commandAvailable("pdftoppm")) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ds-thumbs-"));
    try {
      const input = path.join(dir, "in.pdf");
      await fs.writeFile(input, buf);
      const res = await spawnArgv("pdftoppm", ["-png", "-scale-to-x", String(width), "-scale-to-y", "-1", "-f", "1", "-l", String(maxPages), input, path.join(dir, "page")], { timeoutMs: 60_000, cwd: dir });
      if (res.code === 0 && !res.timedOut) {
        const files = (await fs.readdir(dir)).filter((f) => /^page-\d+\.png$/.test(f)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
        if (files.length) {
          const pages: Array<{ page: number; png: Buffer }> = [];
          for (const f of files) pages.push({ page: Number(f.match(/\d+/)![0]), png: await fs.readFile(path.join(dir, f)) });
          return pages;
        }
      }
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({
    data: new Uint8Array(buf),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: true,
    stopAtErrors: true,
  });
  const doc = await task.promise;
  const count = Math.min(doc.numPages, maxPages);
  const out: Array<{ page: number; png: Buffer }> = [];
  let canvasMod: typeof import("@napi-rs/canvas") | null = null;
  try {
    canvasMod = await import("@napi-rs/canvas");
  } catch {
    canvasMod = null;
  }
  const sharp = (await import("sharp")).default;
  for (let i = 1; i <= count; i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    const scale = width / vp.width;
    const viewport = page.getViewport({ scale });
    if (canvasMod) {
      const canvas = canvasMod.createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const ctx = canvas.getContext("2d");
      await page.render({ canvasContext: ctx as unknown as CanvasRenderingContext2D, viewport }).promise;
      out.push({ page: i, png: canvas.toBuffer("image/png") });
    } else {
      const svg = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${Math.max(32, Math.round(width * (vp.height / vp.width)))}"><rect width="100%" height="100%" fill="#f4f4f5"/><text x="50%" y="50%" text-anchor="middle" font-size="18" fill="#111">Page ${i}</text></svg>`,
      );
      out.push({ page: i, png: await sharp(svg).png().toBuffer() });
    }
  }
  await doc.destroy();
  return out;
}

export async function inspectDocxOrThrow(buf: Buffer): Promise<void> {
  inspectOfficeZip(buf, { kind: "any" });
}

export async function runTesseractOcr(imagePath: string, workDir: string, lang = "eng"): Promise<string> {
  if (!(await commandAvailable("tesseract"))) {
    throw new StudioError("unsupported_conversion", "OCR is not available (tesseract is not installed).", 400);
  }
  const outBase = path.join(workDir, "ocr");
  const result = await spawnArgv("tesseract", [imagePath, outBase, "-l", lang, "--psm", "3"], {
    timeoutMs: 60_000,
    cwd: workDir,
  });
  if (result.timedOut) throw new StudioError("timeout", "OCR timed out.", 500);
  if (result.code !== 0) throw new StudioError("ocr_failed", "Tesseract could not read the image.", 400);
  return fs.readFile(`${outBase}.txt`, "utf8");
}
