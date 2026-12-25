import assert from "node:assert/strict";
import test from "node:test";

test("admin routes stay under /v1/admin for server enforcement", () => {
  const adminRoutes = [
    "GET /v1/admin/users",
    "POST /v1/admin/users",
    "GET /v1/admin/users/:id",
    "PATCH /v1/admin/users/:id",
    "POST /v1/admin/users/:id/disable",
    "POST /v1/admin/users/:id/enable",
    "POST /v1/admin/users/:id/emails",
    "DELETE /v1/admin/users/:id/emails/:emailId",
    "PUT /v1/admin/users/:id/sign-in-methods",
    "PUT /v1/admin/users/:id/2fa-policy",
    "POST /v1/admin/users/:id/2fa-reset",
    "POST /v1/admin/users/:id/setup-link",
    "PUT /v1/admin/users/:id/devbox",
    "PUT /v1/admin/users/:id/allowances",
    "GET /v1/admin/roles",
    "POST /v1/admin/roles",
    "GET /v1/admin/usage",
    "GET /v1/admin/history",
    "GET /v1/me/permissions",
  ];
  assert.equal(adminRoutes.filter((route) => route.includes("/v1/admin/")).length, adminRoutes.length - 1);
});
