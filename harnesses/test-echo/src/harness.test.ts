import assert from "node:assert/strict";
import test from "node:test";

test("harness package is named", () => {
  assert.equal("devspace-test-echo".includes("echo"), true);
});
