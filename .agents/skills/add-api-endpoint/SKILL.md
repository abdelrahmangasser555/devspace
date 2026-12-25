---
name: add-api-endpoint
description: Add an API route with a contract, permission, region check, history entry, tests, and typed client method. Use when the API needs a new endpoint.
---

# Add an API endpoint

`apps/api` is owned carefully. If another change is in progress there, stop and describe the needed route instead of editing it.

## Steps

1. Add request and response types to `packages/contracts`.
2. Add the route in `apps/api`. Check the session on the server. For admin routes, check the permission and the region.
3. If the route changes admin state, write a history entry.
4. Add API tests for success, missing session (`401`), missing permission (`403`), and wrong region (`404` where that is the existing rule).
5. Add a method on `packages/api-client`. Dashboards must call that method, not `fetch`.
6. Update `docs/api-permissions.md` and the API `AGENTS.md` if the contract changed.
7. Run `pnpm --filter @devspace/api test` and `pnpm lint`.

## Done when

The route is enforced on the server, covered by tests, and reachable from the typed client.
