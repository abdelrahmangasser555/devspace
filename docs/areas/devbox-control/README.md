# Area (a) — devbox control

Owns devbox access, feature switches, app versions and rollback, default setup, and region move requests.

Use migrations 010-019. Add types in `packages/contracts/src/devbox.ts` and client methods in `packages/api-client/src/devbox.ts`.

Routes live in dedicated files so parallel branches do not collide:

- `apps/api/src/routes/admin-access.ts` — per-user apps, channels, region assignment, quotas
- `apps/api/src/routes/admin-features.ts` — global feature switches
- `apps/api/src/routes/admin-releases.ts` — app releases and rollback
- `apps/api/src/routes/admin-defaults.ts` — default devbox setup
- `apps/api/src/routes/admin-region.ts` — region migration

`apps/api/src/routes/devbox.ts` stays as the original registrar. Tests are in `apps/api/src/devbox.test.ts`.

Admin MCP tools live in `harnesses/admin-control` and call these APIs with a DevSpace token. That harness does not require the caller's own `devboxEnabled` flag.
