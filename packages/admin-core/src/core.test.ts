import assert from "node:assert/strict";
import test from "node:test";
import type { ApiClient } from "@devspace/api-client";
import type { PermissionsResponse } from "@devspace/contracts";
import { createAdminCore } from "./core.js";
import { holdsAllRegions, holdsPermission, visibleAdminSections } from "./permissions.js";

test("admin core lists features through the API client", async () => {
  const client = {
    async listFeatureSwitches() {
      return { features: [{ id: "t3code", name: "T3 Code", enabled: true, updatedAt: "now" }] };
    },
  } as unknown as ApiClient;
  const core = createAdminCore(client);
  const listed = await core.listFeatures();
  assert.equal(listed.features[0]?.id, "t3code");
});

test("Roushdy admin cannot manage global features", () => {
  const scoped: PermissionsResponse = {
    isOwner: false,
    admin: true,
    devboxEnabled: true,
    regionId: "roushdy",
    permissions: [
      { permission: "devbox.view", regionId: "roushdy" },
      { permission: "features.view", regionId: "roushdy" },
      { permission: "features.manage", regionId: "roushdy" },
    ],
  };
  assert.equal(holdsPermission(scoped, "devbox.view", "roushdy"), true);
  assert.equal(holdsPermission(scoped, "devbox.view", "cairo"), false);
  assert.equal(holdsAllRegions(scoped, "features.manage"), false);
  assert.equal(
    visibleAdminSections(scoped).some((item) => item.id === "features"),
    true,
  );
});

test("owner holds every admin-control section", () => {
  const owner: PermissionsResponse = {
    isOwner: true,
    admin: true,
    devboxEnabled: true,
    regionId: "roushdy",
    permissions: [],
  };
  assert.equal(holdsAllRegions(owner, "releases.manage"), true);
  assert.equal(
    visibleAdminSections(owner).some((item) => item.id === "releases"),
    true,
  );
});
