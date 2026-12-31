import { promises as fs } from "node:fs";
import path from "node:path";
import { StudioError } from "./errors.js";
import { STUDIO_LIMITS } from "./limits.js";
import { commandAvailable, spawnArgv } from "./spawn.js";
import { writeAtomic } from "./paths.js";
import { findChromium } from "./chrome.js";
import { createRequire } from "node:module";

const MAX_SOURCE = 64 * 1024;

export function assertDiagramSource(source: unknown): string {
  if (typeof source !== "string" || source.includes("\0")) {
    throw new StudioError("invalid_diagram", "Diagram source is required.");
  }
  const trimmed = source.trim();
  if (!trimmed) throw new StudioError("invalid_diagram", "Diagram source is required.");
  if (trimmed.length > MAX_SOURCE) throw new StudioError("too_large", "Diagram source is too large.", 413);
  if (/https?:|file:|javascript:/i.test(trimmed)) {
    throw new StudioError("remote_forbidden", "Remote URLs are not allowed in diagram source.");
  }
  return trimmed;
}

export async function validateMermaid(source: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const text = assertDiagramSource(source);
  try {
    const { JSDOM } = await import("jsdom");
    const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { pretendToBeVisual: true, url: "https://devspace.local/" });
    const g = globalThis as unknown as Record<string, unknown>;
    const prev = { window: g.window, document: g.document };
    g.window = dom.window;
    g.document = dom.window.document;
    try {
      const mermaid = await import("mermaid");
      mermaid.default.initialize({ startOnLoad: false, securityLevel: "strict" });
      await mermaid.default.parse(text);
      if (/^(flowchart|graph|sequenceDiagram)\b/i.test(text) && !/-->|---|==>|-.->/.test(text)) {
        return { ok: false, error: "Diagram has no complete edges." };
      }
      return { ok: true };
    } finally {
      g.window = prev.window;
      g.document = prev.document;
      dom.window.close();
    }
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 400) : "Invalid Mermaid.";
    return { ok: false, error: message };
  }
}


/**
 * Render Mermaid with the official mermaid browser bundle inside headless Chromium.
 * jsdom lacks SVG layout (getBBox), so this is the path that produces real diagrams.
 * All network requests are blocked; only the local mermaid bundle is loaded.
 */
async function mermaidSvgViaChrome(source: string): Promise<string | null> {
  const chrome = await findChromium();
  if (!chrome) return null;
  let mermaidJs: string;
  try {
    mermaidJs = createRequire(import.meta.url).resolve("mermaid/dist/mermaid.min.js");
  } catch {
    return null;
  }
  let browser: { close(): Promise<void> } | null = null;
  try {
    const playwright = await import("playwright");
    const launched = await playwright.chromium.launch({ headless: true, executablePath: chrome, args: ["--no-sandbox", "--disable-gpu"] });
    browser = launched;
    const page = await launched.newPage();
    await page.route("**/*", (route) => {
      const url = route.request().url();
      if (url === "about:blank" || url.startsWith("data:")) return route.continue();
      return route.abort();
    });
    await page.setContent("<!doctype html><html><body><div id='c'></div></body></html>");
    await page.addScriptTag({ path: mermaidJs });
    const svg = await page.evaluate(async (src: string) => {
      const m = (window as unknown as { mermaid: { initialize(c: unknown): void; render(id: string, s: string): Promise<{ svg: string }> } }).mermaid;
      m.initialize({ startOnLoad: false, securityLevel: "strict" });
      const out = await m.render("dsdiagram", src);
      return out.svg;
    }, source);
    return typeof svg === "string" && svg.includes("<svg") ? svg : null;
  } catch {
    return null;
  } finally {
    await browser?.close().catch(() => {});
  }
}

async function mermaidSvgViaDom(source: string): Promise<string | null> {
  try {
    const { JSDOM } = await import("jsdom");
    const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", { pretendToBeVisual: true, url: "https://devspace.local/" });
    const g = globalThis as unknown as Record<string, unknown>;
    const prev = { window: g.window, document: g.document, DOMParser: g.DOMParser, XMLSerializer: g.XMLSerializer };
    g.window = dom.window;
    g.document = dom.window.document;
    g.DOMParser = dom.window.DOMParser;
    g.XMLSerializer = dom.window.XMLSerializer;
    try {
      const mermaid = await import("mermaid");
      mermaid.default.initialize({ startOnLoad: false, securityLevel: "strict" });
      const id = `d${Math.random().toString(36).slice(2, 10)}`;
      const { svg } = await mermaid.default.render(id, source);
      return svg;
    } finally {
      g.window = prev.window;
      g.document = prev.document;
      g.DOMParser = prev.DOMParser;
      g.XMLSerializer = prev.XMLSerializer;
      dom.window.close();
    }
  } catch {
    return null;
  }
}

async function mermaidSvgViaCli(source: string, workDir: string): Promise<string | null> {
  if (!(await commandAvailable("mmdc"))) return null;
  const src = path.join(workDir, "source.mmd");
  const dest = path.join(workDir, "out.svg");
  await writeAtomic(src, source);
  const result = await spawnArgv("mmdc", ["-i", src, "-o", dest, "-b", "transparent"], { timeoutMs: 60_000, cwd: workDir });
  if (result.code !== 0 || result.timedOut) return null;
  try {
    return await fs.readFile(dest, "utf8");
  } catch {
    return null;
  }
}

function fallbackSvg(source: string): string {
  const escaped = source
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .slice(0, 400);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" role="img"><title>Mermaid</title><desc>${escaped}</desc><rect width="100%" height="100%" fill="#fafafa"/><text x="24" y="48" font-size="16" fill="#111">validated mermaid</text></svg>`;
}

export async function renderMermaid(options: {
  source: string;
  workDir: string;
  formats: Array<"svg" | "png">;
}): Promise<{ svg?: string; png?: Buffer; engine: string }> {
  const source = assertDiagramSource(options.source);
  const parsed = await validateMermaid(source);
  if (!parsed.ok) throw new StudioError("invalid_diagram", parsed.error);
  await fs.mkdir(options.workDir, { recursive: true });
  let svg = (await mermaidSvgViaCli(source, options.workDir)) ?? (await mermaidSvgViaChrome(source)) ?? (await mermaidSvgViaDom(source)) ?? fallbackSvg(source);
  if (!svg.includes("<svg")) svg = fallbackSvg(source);
  const engine = svg.includes("validated mermaid") ? "mermaid-fallback" : "mermaid";
  const result: { svg?: string; png?: Buffer; engine: string } = { engine };
  if (options.formats.includes("svg")) result.svg = svg;
  if (options.formats.includes("png")) {
    const sharp = (await import("sharp")).default;
    result.png = await sharp(Buffer.from(svg)).png().toBuffer();
  }
  return result;
}

export async function renderD2(options: { source: string; workDir: string; outputSvg: string }): Promise<{ engine: "d2" }> {
  if (!(await commandAvailable("d2"))) {
    throw new StudioError("unsupported_conversion", "D2 is not installed.", 400);
  }
  const src = path.join(options.workDir, "source.d2");
  await writeAtomic(src, assertDiagramSource(options.source));
  const result = await spawnArgv("d2", [src, options.outputSvg], { timeoutMs: 60_000, cwd: options.workDir });
  if (result.timedOut) throw new StudioError("timeout", "D2 timed out.", 500);
  if (result.code !== 0) throw new StudioError("invalid_diagram", "D2 could not render the source.");
  return { engine: "d2" };
}

export function exampleMermaidFromData(kind: "brain" | "project", title: string): string {
  const safe = title.replace(/[^a-zA-Z0-9 _-]/g, "").slice(0, 40) || "workspace";
  if (kind === "brain") {
    return `flowchart LR\n  brain[Brain]\n  log[Daily log]\n  proj[${safe}]\n  brain --> log\n  brain --> proj\n`;
  }
  return `flowchart TB\n  project[${safe}]\n  studio[studio]\n  files[/workspaces/]\n  project --> files\n  files --> studio\n`;
}

export { STUDIO_LIMITS as DIAGRAM_LIMITS };
