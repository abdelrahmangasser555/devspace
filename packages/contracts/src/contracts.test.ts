import assert from "node:assert/strict";
import test from "node:test";
import { PLATFORM_VERSION, PLATFORM_CHANNELS, isTwoFactorChallenge, normalizeLauncherAppId, launcherAppName } from "./index.js";

test("platform version is a stable version or release candidate", () => {
  assert.match(PLATFORM_VERSION, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-rc\.[1-9]\d*)?$/);
});

test("launcher app ids normalise aliases used by admin and the dock", () => {
  assert.equal(normalizeLauncherAppId("t3code"), "g3-code");
  assert.equal(normalizeLauncherAppId("devsist"), "openbot");
  assert.equal(launcherAppName("openbot"), "Devsist");
});

test("platform release channels are stable and beta", () => {
  assert.deepEqual([...PLATFORM_CHANNELS], ["stable", "beta"]);
});

test("two-factor challenge is distinct from a finished sign-in", () => {
  assert.equal(
    isTwoFactorChallenge({ twoFactorRequired: true, challengeToken: "abc", methods: ["totp"] }),
    true,
  );
  assert.equal(isTwoFactorChallenge({ ok: true, user: { id: "usr_1" } }), false);
});
