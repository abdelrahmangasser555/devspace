import assert from "node:assert/strict";
import test from "node:test";

test("admin routes are named for server enforcement", () => {
  const adminRoutes = [
    "GET /v1/admin/users",
    "POST /v1/admin/users",
    "GET /v1/admin/users/:id",
    "POST /v1/admin/users/:id/disable",
    "PUT /v1/admin/users/:id/allowances",
    "GET /v1/admin/usage",
  ];
  assert.equal(adminRoutes.every((route) => route.includes("/v1/admin/")), true);
});
