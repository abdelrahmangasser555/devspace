import assert from "node:assert/strict";
import test from "node:test";
import { parseDeck, sampleDeck } from "./deck.js";
import { renderDeckHtml } from "./html.js";
import { renderDeckPdf } from "./pdf.js";
import { findChromium } from "./chrome.js";
import { cellKey, evaluateSheet } from "./formula.js";

function deckWith(text: string) {
  return parseDeck({
    title: "Resource check",
    theme: "studio",
    slides: [{ id: "s1", title: "Check", layout: "bullets", notes: "", blocks: [{ type: "markdown", text }] }],
  });
}

test("deck HTML and PDF reject remote resources before rendering", async () => {
  const cases = [
    "![image](https://example.invalid/image.png)",
    "![bg](https://example.invalid/image.png)",
    "![image][ref]\n\n[ref]: https://example.invalid/image.png",
    "<!-- _backgroundImage: url(https://example.invalid/image.png) -->",
    "<!-- _backgroundImage: image-set(\"https://example.invalid/image.png\" 1x) -->",
    "<!-- style: section { background: url(https://example.invalid/image.png) } -->",
    "<!-- header: ![image](https://example.invalid/image.png) -->",
  ];
  for (const text of cases) {
    const deck = deckWith(text);
    assert.throws(() => renderDeckHtml(deck), /remote resources/, text);
    await assert.rejects(() => renderDeckPdf(deck), /remote resources/, text);
  }
});

test("deck exports use native emoji and allow ordinary links and embedded images", async () => {
  const deck = deckWith("Hello 😀\n\n[link](https://example.invalid)\n\n![image](data:image/png;base64,AAAA)\n\n<!-- _backgroundColor: red -->");
  const html = renderDeckHtml(deck).html;
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /Hello 😀/);
  assert.doesNotMatch(html, /cdn\.jsdelivr\.net/);
  assert.match(html, /<a href="https:\/\/example.invalid">link<\/a>/);
  const pdf = await renderDeckPdf(deck);
  assert.equal(pdf.pageCount, 1);
  assert.equal(pdf.engine, (await findChromium()) ? "marp-cli" : "pdf-lib");
  const sample = await renderDeckPdf(sampleDeck());
  assert.equal(sample.engine, (await findChromium()) ? "marp-cli" : "pdf-lib");
});

test("IronCalc preserves literal spreadsheet text", async () => {
  const result = await evaluateSheet(new Map([
    [cellKey(0, 0), { value: "=1+2" }],
    [cellKey(1, 0), { value: "#1 item" }],
    [cellKey(2, 0), { value: "001" }],
    [cellKey(3, 0), { value: 5 }],
    [cellKey(4, 0), { formula: "=D1*2" }],
  ]));
  assert.equal(result.get("A1"), "=1+2");
  assert.equal(result.get("B1"), "#1 item");
  assert.equal(result.get("C1"), "001");
  assert.equal(result.get("D1"), 5);
  assert.equal(result.get("E1"), 10);
});
