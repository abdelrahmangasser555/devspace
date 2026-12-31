import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const here = dirname(fileURLToPath(import.meta.url));

test("app.ts does not statically import studio, launcher, or admin-releases", () => {
  const src = readFileSync(join(here, "app.ts"), "utf8");
  assert.doesNotMatch(src, /^import .*from ["']\.\/routes\/studio\.js["']/m);
  assert.doesNotMatch(src, /^import .*from ["']\.\/routes\/launcher\.js["']/m);
  assert.doesNotMatch(src, /^import .*from ["']\.\/routes\/admin-releases\.js["']/m);
  assert.match(src, /import\(["']\.\/routes\/studio\.js["']\)/);
  assert.match(src, /import\(["']\.\/routes\/launcher\.js["']\)/);
  assert.match(src, /import\(["']\.\/routes\/admin-releases\.js["']\)/);
});

test("studio-kit barrel does not statically import ExcelJS, Marp, or IronCalc", () => {
  const src = readFileSync(join(here, "../../../packages/studio-kit/src/index.ts"), "utf8");
  assert.doesNotMatch(src, /from ["']exceljs["']/);
  assert.doesNotMatch(src, /from ["']@marp-team\//);
  assert.doesNotMatch(src, /from ["']@ironcalc\/wasm["']/);
  assert.doesNotMatch(src, /from ["']pptxgenjs["']/);
  assert.doesNotMatch(src, /from ["']pdf-lib["']/);
  assert.match(src, /import\(["']\.\/xlsx\.js["']\)/);
});
