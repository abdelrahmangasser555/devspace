import assert from "node:assert/strict";
import test from "node:test";
import { importMarkdown, parseDeck, sampleDeck } from "./deck.js";
import { renderDeckHtml } from "./html.js";
import { pdfPageCount, renderDeckPdf } from "./pdf.js";
import { countPptxSlides, pptxHasNotes, renderDeckPptx } from "./pptx.js";

test("C2 sample deck exports HTML, PDF and PPTX with 12 slides", async () => {
  const deck = sampleDeck();
  assert.equal(deck.slides.length, 12);
  const started = Date.now();
  const html = renderDeckHtml(deck);
  assert.equal(html.slideCount, 12);
  assert.equal(html.engine, "marp-core");
  assert.equal((html.html.match(/<section\b/gi) ?? []).length, 12);
  assert.doesNotMatch(html.html, /<script/i);

  const pdf = await renderDeckPdf(deck);
  assert.equal(pdf.pageCount, 12);
  assert.equal(await pdfPageCount(pdf.bytes), 12);

  const pptx = await renderDeckPptx(deck);
  assert.equal(pptx.slideCount, 12);
  assert.equal(countPptxSlides(pptx.bytes), 12);
  assert.equal(pptxHasNotes(pptx.bytes), true);
  console.log(`slides golden wallMs=${Date.now() - started} pdfEngine=${pdf.engine}`);
});

test("markdown import splits on --- and strips scripts", () => {
  const deck = importMarkdown("# One\n\nHello\n\n---\n\n# Two\n\nWorld");
  assert.equal(deck.slides.length, 2);
  assert.throws(() => importMarkdown("# X\n\n<script>alert(1)</script>"));
});

test("parseDeck rejects remote images and oversized slide counts", () => {
  assert.throws(() =>
    parseDeck({
      title: "Bad",
      slides: [{ id: "s1", title: "A", layout: "image", blocks: [{ type: "image", src: "https://evil.example/x.png" }], notes: "" }],
    }),
  );
  const slides = Array.from({ length: 101 }, (_, i) => ({ id: `s${i}`, title: "A", layout: "bullets", blocks: [], notes: "" }));
  assert.throws(() => parseDeck({ title: "Too many", slides }));
});
