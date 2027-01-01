import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { appendDailyLog } from "./append.js";
import { renderDigestMarkdown } from "./digest.js";
import { ensureJournalLink } from "./journal.js";
import { checkBrainLinks } from "./links.js";
import { absInside, digestFile } from "./paths.js";
import { scaffoldProjectBrain, scaffoldUserBrain } from "./scaffold.js";
import { mkdir, writeFile } from "node:fs/promises";

test("C9 generated markdown links all resolve", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "devspace-brain-"));
  await scaffoldUserBrain(root, { userId: "usr_1", name: "Ada" });
  await scaffoldProjectBrain(root, { slug: "devtok", name: "DevTok", origin: "manual" });
  await appendDailyLog(root, {
    projectSlug: "devtok",
    day: "2026-12-31",
    kind: "task",
    source: "user",
    body: "Shipped the brain kit.",
  });
  await ensureJournalLink(root, "2026-12-31", "devtok");
  const markdown = renderDigestMarkdown({
    ownerName: "Ada",
    day: "2026-12-31",
    weekday: "Thursday",
    projects: [
      {
        slug: "devtok",
        name: "DevTok",
        logs: [{ kind: "task", body: "Shipped the brain kit." }],
        money: [{ direction: "out", amountMinor: 199, currency: "USD", category: "subscription", note: "hosting" }],
        next: ["Write the UI later."],
      },
    ],
  });
  const digestRel = digestFile("2026-12-31");
  const digestAbs = absInside(root, digestRel);
  await mkdir(path.dirname(digestAbs), { recursive: true });
  await writeFile(digestAbs, markdown, "utf8");
  const broken = await checkBrainLinks(root);
  assert.deepEqual(broken, []);
});
