import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { sampleDeck } from "./deck.js";
import { renderDeckPptx } from "./pptx.js";
import { findSoffice } from "./soffice.js";
import { runWorkerJob } from "./worker.js";

test("LibreOffice worker rejects files that are not checked Office archives", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "studio-office-"));
  try {
    for (const name of ["invalid.pptx", "plain.html"]) {
      const file = path.join(dir, name);
      await writeFile(file, "<p>Not an Office archive</p>");
      await assert.rejects(runWorkerJob({
        kind: "slides_import_pptx",
        workDir: path.join(dir, "work"),
        outputDir: path.join(dir, "out"),
        payload: { file },
      }));
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("LibreOffice worker converts a valid PowerPoint deck", async (t) => {
  if (!(await findSoffice())) {
    t.skip("LibreOffice is not installed");
    return;
  }
  const dir = await mkdtemp(path.join(os.tmpdir(), "studio-office-"));
  try {
    const file = path.join(dir, "presentation.pptx");
    const pptx = await renderDeckPptx(sampleDeck());
    await writeFile(file, pptx.bytes);
    const result = await runWorkerJob({
      kind: "slides_import_pptx",
      workDir: path.join(dir, "work"),
      outputDir: path.join(dir, "out"),
      payload: { file },
    });
    assert.equal(path.basename(result.outputPath), "presentation.pdf");
    assert.equal((await readFile(result.outputPath)).subarray(0, 5).toString(), "%PDF-");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
