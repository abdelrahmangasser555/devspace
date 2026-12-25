import assert from "node:assert/strict";
import test from "node:test";
import { hashToken, mintDevspaceToken } from "./ids.js";

test("minted tokens are hashed and prefixed", () => {
  const minted = mintDevspaceToken();
  assert.match(minted.token, /^dsp_/);
  assert.equal(minted.hash, hashToken(minted.token));
  assert.equal(minted.prefix, minted.token.slice(0, 12));
  assert.notEqual(minted.hash, minted.token);
});
