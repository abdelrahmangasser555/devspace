import { StudioError } from "./errors.js";
import { DECK_LAYOUTS, DECK_THEMES, STUDIO_LIMITS } from "./limits.js";
import { sanitiseTitle, slugify } from "./slug.js";

export type DeckTheme = (typeof DECK_THEMES)[number];
export type DeckLayout = (typeof DECK_LAYOUTS)[number];
export type DeckDirection = "ltr" | "rtl" | "auto";

export type DeckBlock =
  | { type: "markdown"; text: string }
  | { type: "image"; src: string; alt?: string }
  | { type: "code"; language: string; text: string }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "chart"; labels: string[]; values: number[] };

export type DeckSlide = {
  id: string;
  layout: DeckLayout;
  title: string;
  blocks: DeckBlock[];
  notes: string;
  direction?: DeckDirection;
};

export type Deck = {
  schemaVersion: 1;
  title: string;
  language: string;
  direction: DeckDirection;
  aspect: "16:9" | "4:3";
  theme: DeckTheme;
  slides: DeckSlide[];
};

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

function clean(text: string, max: number, label: string): string {
  const cleaned = text.replace(CONTROL, "").replace(/\r\n/g, "\n");
  if (Buffer.byteLength(cleaned, "utf8") > max) {
    throw new StudioError("too_large", `${label} is too large.`, 413);
  }
  return cleaned;
}

function isTheme(value: unknown): value is DeckTheme {
  return typeof value === "string" && (DECK_THEMES as readonly string[]).includes(value);
}

function isLayout(value: unknown): value is DeckLayout {
  return typeof value === "string" && (DECK_LAYOUTS as readonly string[]).includes(value);
}

function parseBlock(raw: unknown, index: number): DeckBlock {
  if (!raw || typeof raw !== "object") throw new StudioError("invalid_deck", `Block ${index} is invalid.`);
  const block = raw as Record<string, unknown>;
  const type = block.type;
  if (type === "image") {
    const src = String(block.src ?? "");
    if (!src || src.includes("://") || src.includes("\0")) {
      throw new StudioError("invalid_deck", "Image sources must be workspace paths.");
    }
    return { type: "image", src, alt: String(block.alt ?? "") };
  }
  if (type === "code") {
    return {
      type: "code",
      language: String(block.language ?? "text").slice(0, 32),
      text: clean(String(block.text ?? ""), 32_000, "code"),
    };
  }
  if (type === "table") {
    const headers = Array.isArray(block.headers) ? block.headers.map((h) => String(h).slice(0, 200)) : [];
    const rows = Array.isArray(block.rows)
      ? (block.rows as unknown[]).slice(0, 50).map((row) => (Array.isArray(row) ? row.map((c) => String(c).slice(0, 200)) : []))
      : [];
    return { type: "table", headers, rows };
  }
  if (type === "chart") {
    const labels = Array.isArray(block.labels) ? block.labels.map((l) => String(l).slice(0, 80)).slice(0, 24) : [];
    const values = Array.isArray(block.values)
      ? block.values.map((v) => Number(v)).filter((n) => Number.isFinite(n)).slice(0, 24)
      : [];
    return { type: "chart", labels, values };
  }
  return { type: "markdown", text: clean(String(block.text ?? ""), 16_000, "markdown") };
}

export function parseDeck(input: unknown): Deck {
  if (!input || typeof input !== "object") throw new StudioError("invalid_deck", "deck.json is required.");
  const raw = input as Record<string, unknown>;
  const title = sanitiseTitle(String(raw.title ?? "Untitled deck"));
  const language = String(raw.language ?? "en").slice(0, 12);
  const direction: DeckDirection = raw.direction === "rtl" || raw.direction === "auto" ? raw.direction : "ltr";
  const aspect: "16:9" | "4:3" = raw.aspect === "4:3" ? "4:3" : "16:9";
  const theme: DeckTheme = isTheme(raw.theme) ? raw.theme : "export";
  const slidesRaw = Array.isArray(raw.slides) ? raw.slides : [];
  if (slidesRaw.length > STUDIO_LIMITS.maxSlides) throw new StudioError("too_many_slides", "A deck may have at most 100 slides.");
  const slides: DeckSlide[] = slidesRaw.map((item, index) => {
    const slide = item as Record<string, unknown>;
    const blocksRaw = Array.isArray(slide.blocks) ? slide.blocks : [];
    if (blocksRaw.length > STUDIO_LIMITS.maxBlocksPerSlide) {
      throw new StudioError("too_many_blocks", "A slide may have at most 30 blocks.");
    }
    return {
      id: String(slide.id ?? `s${index + 1}`).slice(0, 40),
      layout: isLayout(slide.layout) ? slide.layout : "bullets",
      title: sanitiseTitle(String(slide.title ?? `Slide ${index + 1}`)),
      blocks: blocksRaw.map((b, i) => parseBlock(b, i)),
      notes: clean(String(slide.notes ?? ""), 8000, "notes"),
      direction: slide.direction === "rtl" || slide.direction === "ltr" ? slide.direction : undefined,
    };
  });
  return { schemaVersion: 1, title, language, direction, aspect, theme, slides };
}

export function deckToMarkdown(deck: Deck): string {
  const body = deck.slides
    .map((slide) => {
      const parts = [`<!-- notes: ${slide.notes.replace(/-->/g, "")} -->`, `# ${slide.title}`];
      for (const block of slide.blocks) {
        if (block.type === "markdown") parts.push(block.text);
        else if (block.type === "code") parts.push("```" + block.language, block.text, "```");
        else if (block.type === "image") parts.push(`![${block.alt ?? ""}](${block.src})`);
        else if (block.type === "table") {
          if (block.headers.length) {
            parts.push(`| ${block.headers.join(" | ")} |`);
            parts.push(`| ${block.headers.map(() => "---").join(" | ")} |`);
            for (const row of block.rows) parts.push(`| ${row.join(" | ")} |`);
          }
        } else if (block.type === "chart") {
          parts.push(block.labels.map((label, i) => `- ${label}: ${block.values[i] ?? 0}`).join("\n"));
        }
      }
      return parts.join("\n\n");
    })
    .join("\n\n---\n\n");
  return `${body}\n`;
}

export function importMarkdown(markdown: string, title?: string): Deck {
  const cleaned = markdown.replace(CONTROL, "");
  if (Buffer.byteLength(cleaned, "utf8") > STUDIO_LIMITS.maxMarkdownBytes) {
    throw new StudioError("too_large", "Markdown is too large.", 413);
  }
  if (/<script|javascript:|onerror=|onload=/i.test(cleaned)) {
    throw new StudioError("unsafe_html", "Embedded scripts are not allowed in imported Markdown.");
  }
  const stripped = cleaned.replace(/^---[\s\S]*?---\s*/, "");
  const chunks = stripped.split(/^\s*---\s*$/m).map((c) => c.trim()).filter(Boolean);
  const slides: DeckSlide[] = (chunks.length ? chunks : [stripped]).slice(0, STUDIO_LIMITS.maxSlides).map((chunk, index) => {
    const notesMatch = chunk.match(/<!--\s*notes:\s*([\s\S]*?)-->/i);
    const notes = notesMatch ? notesMatch[1].trim() : "";
    const withoutNotes = chunk.replace(/<!--[\s\S]*?-->/g, "").trim();
    const heading = withoutNotes.match(/^#\s+(.+)$/m);
    const slideTitle = heading ? heading[1].trim() : `Slide ${index + 1}`;
    const rest = heading ? withoutNotes.replace(/^#\s+.+$/m, "").trim() : withoutNotes;
    return {
      id: `s${index + 1}`,
      layout: index === 0 ? "title" : "bullets",
      title: sanitiseTitle(slideTitle),
      blocks: rest ? [{ type: "markdown", text: rest.slice(0, 16_000) }] : [],
      notes: notes.slice(0, 8000),
    };
  });
  return parseDeck({
    schemaVersion: 1,
    title: title ?? slides[0]?.title ?? "Imported deck",
    language: "en",
    direction: "ltr",
    aspect: "16:9",
    theme: "export",
    slides,
  });
}

export type SlideOp =
  | { op: "add"; afterId?: string; slide: Partial<DeckSlide> }
  | { op: "update"; id: string; slide: Partial<DeckSlide> }
  | { op: "delete"; id: string }
  | { op: "duplicate"; id: string }
  | { op: "reorder"; ids: string[] };

export function applySlideOps(deck: Deck, ops: SlideOp[]): Deck {
  if (ops.length > 50) throw new StudioError("too_many_ops", "At most 50 slide operations per request.");
  let slides = [...deck.slides];
  for (const op of ops) {
    if (op.op === "add") {
      const slide = parseDeck({ ...deck, slides: [{ id: op.slide.id ?? `s${Date.now()}`, layout: "bullets", title: op.slide.title ?? "Slide", blocks: op.slide.blocks ?? [], notes: op.slide.notes ?? "" }] }).slides[0];
      const idx = op.afterId ? slides.findIndex((s) => s.id === op.afterId) : slides.length - 1;
      slides.splice(idx + 1, 0, slide);
    } else if (op.op === "update") {
      slides = slides.map((s) => (s.id === op.id ? { ...s, ...op.slide, id: s.id } : s));
    } else if (op.op === "delete") {
      slides = slides.filter((s) => s.id !== op.id);
    } else if (op.op === "duplicate") {
      const src = slides.find((s) => s.id === op.id);
      if (!src) throw new StudioError("not_found", "Slide not found.", 404);
      slides.push({ ...src, id: `${src.id}-copy` });
    } else if (op.op === "reorder") {
      const map = new Map(slides.map((s) => [s.id, s]));
      const ordered: DeckSlide[] = [];
      for (const id of op.ids) {
        const s = map.get(id);
        if (!s) throw new StudioError("not_found", "Slide not found.", 404);
        ordered.push(s);
        map.delete(id);
      }
      slides = [...ordered, ...map.values()];
    }
  }
  return parseDeck({ ...deck, slides });
}

export function sampleDeck(): Deck {
  const arabic = "مرحبا بالعالم";
  const slides: Array<Partial<DeckSlide> & { title: string; layout: DeckLayout }> = [
    { id: "s1", layout: "title", title: "DevSpace studio", notes: "Opening.", blocks: [{ type: "markdown", text: "Video, decks, and finance on one volume." }] },
    { id: "s2", layout: "section", title: "Product", notes: "", blocks: [{ type: "markdown", text: "One workspace per user." }] },
    { id: "s3", layout: "bullets", title: "Capabilities", notes: "Keep it short.", blocks: [{ type: "markdown", text: "- Video timelines\n- Decks\n- Finance models" }] },
    { id: "s4", layout: "code", title: "Code", notes: "Typed client.", blocks: [{ type: "code", language: "ts", text: "client.renderVideo({ id })" }] },
    { id: "s5", layout: "table", title: "Limits", notes: "", blocks: [{ type: "table", headers: ["Job", "Timeout"], rows: [["probe", "15s"], ["slides", "90s"]] }] },
    { id: "s6", layout: "chart", title: "Runway", notes: "", blocks: [{ type: "chart", labels: ["M1", "M2", "M3"], values: [12, 9, 7] }] },
    { id: "s7", layout: "quote", title: "Quote", notes: "", blocks: [{ type: "markdown", text: "> Cash-basis, labelled clearly." }] },
    { id: "s8", layout: "two-column", title: "Split", notes: "", blocks: [{ type: "markdown", text: "Left column.\n\nRight column." }] },
    { id: "s9", layout: "image", title: "Poster", notes: "", blocks: [{ type: "markdown", text: "External images stay in the workspace." }] },
    { id: "s10", layout: "bullets", title: arabic, notes: "RTL slide.", direction: "rtl", blocks: [{ type: "markdown", text: "هذه شريحة من اليمين لليسار." }] },
    { id: "s11", layout: "section", title: "Next", notes: "", blocks: [{ type: "markdown", text: "Players come later." }] },
    { id: "s12", layout: "closing", title: "Thank you", notes: "End.", blocks: [{ type: "markdown", text: "Questions." }] },
  ];
  return parseDeck({
    schemaVersion: 1,
    title: "Studio sample",
    language: "en",
    direction: "ltr",
    aspect: "16:9",
    theme: "studio",
    slides: slides.map((s) => ({ ...s, notes: s.notes ?? "", blocks: s.blocks ?? [] })),
  });
}

export function deckSlug(title: string): string {
  return slugify(title);
}
