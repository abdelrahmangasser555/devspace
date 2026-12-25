import assert from "node:assert/strict";
import test from "node:test";
import { PLATFORM_VERSION, isTwoFactorChallenge } from "./index.js";

test("platform version is a dotted number", () => {
  assert.match(PLATFORM_VERSION, /^\d+\.\d+\.\d+$/);
});

test("two-factor challenge is distinct from a finished sign-in", () => {
  assert.equal(
    isTwoFactorChallenge({ twoFactorRequired: true, challengeToken: "abc", methods: ["totp"] }),
    true,
  );
  assert.equal(isTwoFactorChallenge({ ok: true, user: { id: "usr_1" } }), false);
});
