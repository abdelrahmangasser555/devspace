---
name: add-api-endpoint
description: Add an API route with a contract, permission, region check, history entry, tests, and typed client method. Use when the API needs a new endpoint.
---

# Add an API endpoint

`apps/api` is owned carefully. If another change is in progress there, stop and describe the needed route instead of editing it.

## Steps

1. Add request and response types to the area file in `packages/contracts/src/` (`devbox.ts`, `servers.ts`, or `connections.ts`). Do not edit `index.ts`; it already re-exports those files.
2. Add the route in the matching file under `apps/api/src/routes/`. Devbox-control routes go in `admin-*.ts`. Those registrars are already called from `app.ts`. Servers endpoints may live in `servers-*.ts` or `analytics-*.ts` and must be registered from `servers.ts`. Connections work goes in `connections-crud.ts`, `connections-internal.ts`, or `harness-token.ts`, which are also registered from `app.ts`. Check the session on the server. Admin control routes also accept a DevSpace bearer token so MCP can call them. For admin routes, check the permission and the region. Global switches and releases need an all-region grant. Token-check routes used by harnesses take a DevSpace bearer token, not a dashboard cookie.
3. If the route changes admin state, write a history entry.
4. Add API tests in `apps/api/src/<area>.test.ts` for success, missing session (`401`), missing permission (`403`), and wrong region (`404` where that is the existing rule). Each test file that opens Postgres or listens for HTTP must call `resetTestDatabase(import.meta.url)` and `reserveLocalPort()` from `apps/api/src/test-harness.ts`, then `localBaseUrl(port)` before `buildApp`. That helper creates `devspace_<file>_test` from `TEST_DATABASE_URL` or `DATABASE_URL` and binds a free port. Do not reuse `devspace_test` or a fixed port such as `3011`.
5. Add a method on the matching file in `packages/api-client/src/`. `createApiClient` already spreads those methods. Dashboards must call that method, not `fetch`.
6. Update the area docs. Update `docs/api-permissions.md` only when the public dashboard contract changed.
7. Run `pnpm --filter @devspace/api test` and `pnpm lint`.

## Done when

The route is enforced on the server, covered by tests, and reachable from the typed client.
