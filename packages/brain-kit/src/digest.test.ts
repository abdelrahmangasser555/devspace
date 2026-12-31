import assert from "node:assert/strict";
import test from "node:test";
import { buildDigestSummary, renderDigestMarkdown } from "./digest.js";

test("digest markdown links the journal and project dailies", () => {
  const input = {
    ownerName: "Ada",
    day: "2026-12-31",
    weekday: "Thursday",
    projects: [
      {
        slug: "devtok",
        name: "DevTok",
        logs: [
          { kind: "pr_merged", body: "Merged #2." },
          { kind: "task", body: "Wrote tests." },
        ],
        money: [{ direction: "in" as const, amountMinor: 5000, currency: "USD", category: "income", note: "invoice" }],
        next: ["Ship the UI."],
      },
    ],
  };
  const summary = buildDigestSummary(input);
  assert.equal(summary.prs, 1);
  assert.equal(summary.workItems, 1);
  assert.equal(summary.moneyInMinor, 5000);
  const md = renderDigestMarkdown(input, summary);
  assert.match(md, /\[journal\]\(\.\.\/journal\/2026-12-31\.md\)/);
  assert.match(md, /\[DevTok\]\(\.\.\/devtok\/daily\/2026-12-31\.md\)/);
  assert.match(md, /Merged #2/);
});
