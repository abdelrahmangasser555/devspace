import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("cluster folder is reserved for later manifests", () => {
  const readme = readFileSync(new URL("./README.md", import.meta.url), "utf8");
  assert.match(readme, /k3s/);
});
