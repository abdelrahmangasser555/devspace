import assert from "node:assert/strict";
import test from "node:test";
import type { ApiClient } from "@devspace/api-client";
import { createDashboardSession } from "./session.js";

function jsonClient(handlers: Partial<ApiClient>): ApiClient {
  return handlers as ApiClient;
}

test("password sign-in loads the user and permissions", async () => {
  const session = createDashboardSession({
    kind: "admin",
    client: jsonClient({
      async me() {
        return {
          user: {
            id: "usr_1",
            email: "admin@devspace.local",
            name: "Admin",
            disabled: false,
            companyId: null,
            regionId: "local",
            isOwner: true,
            twoFactorEnforced: false,
            twoFactorEnabled: false,
            twoFactorSetupRequired: false,
            devboxEnabled: true,
          },
        };
      },
      async permissions() {
        return {
          isOwner: true,
          admin: true,
          devboxEnabled: true,
          regionId: "local",
          permissions: [{ permission: "users.view", regionId: null }],
        };
      },
      async signIn() {
        return { ok: true, user: { id: "usr_1" } };
      },
    }),
  });

  await session.signIn("admin@devspace.local", "secret");
  const state = session.getState();
  assert.equal(state.status, "signed-in");
  assert.equal(state.user?.email, "admin@devspace.local");
  assert.equal(state.nav.some((item) => item.id === "users"), true);
});

test("two-factor challenge stays in the logic package", async () => {
  const session = createDashboardSession({
    kind: "dev-box",
    client: jsonClient({
      async signIn() {
        return { twoFactorRequired: true, challengeToken: "chal_1", methods: ["totp"] };
      },
    }),
  });
  await session.signIn("user@devspace.local", "secret");
  assert.equal(session.getState().status, "two-factor");
  assert.equal(session.getState().challengeToken, "chal_1");
});
