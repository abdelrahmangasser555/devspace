import assert from "node:assert/strict";
import test from "node:test";
import { testDatabaseName } from "./test-harness.js";

test("each API test file gets its own database name", () => {
  const identity = testDatabaseName(new URL("./identity.test.ts", import.meta.url).href);
  const servers = testDatabaseName(new URL("./servers.test.ts", import.meta.url).href);
  assert.equal(identity, "devspace_identity_test");
  assert.equal(servers, "devspace_servers_test");
  assert.notEqual(identity, servers);
});
