import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));

test("desktop user list does not query per row", () => {
  const src = readFileSync(join(root, "routes/desktop.ts"), "utf8");
  const marker = "const ids = users.rows.map((row) => row.id as string);";
  assert.ok(src.includes(marker), "list users should batch by id");
  assert.ok(src.includes("WHERE user_id = ANY($1)"));
  const loop = src.slice(src.indexOf("const ids = users.rows.map"));
  assert.doesNotMatch(loop.slice(0, 800), /await describeRole\(pool, row\)/);
  assert.doesNotMatch(loop.slice(0, 800), /await loadEffectiveAccess\(pool, row\.id\)/);
});

test("session load uses a single user+session query", () => {
  const src = readFileSync(join(root, "session.ts"), "utf8");
  assert.match(src, /LEFT JOIN session s ON s.id = \$2/);
});
