import assert from "node:assert/strict";
import test from "node:test";

test("mock secret is a placeholder, not a live credential", () => {
  assert.match(process.env.MOCK_UPSTREAM_SECRET ?? "mock-pooled-oauth-token-do-not-leak", /mock|do-not-leak/);
});
