# Decisions — devbox control

- Routes are in `apps/api/src/routes/admin-*` rather than only `devbox.ts`, so this branch does not fight parallel edits. `app.ts` gained a small additive registration.
- Admin control routes accept the dashboard session cookie or a DevSpace bearer token. MCP harnesses use the token. The API still checks admin permissions.
- Global feature switches, app releases, and the global default setup require an all-region grant. A Roushdy-only admin can view those lists when they hold the view permission, and can edit Roushdy defaults, but cannot flip a global switch or publish a release.
- A region-scoped admin who asks for a user outside their regions gets `404`, matching the existing user routes.
- Disabling a feature marks every `reserved` row for that feature as `released`. Reservation create and feature disable both lock the feature row with `SELECT ... FOR UPDATE` in the same transaction, so a concurrent disable cannot leave a `reserved` row on a disabled feature.
- The `admin-control` harness authenticates a DevSpace token without requiring `devboxEnabled`. A region admin can use MCP even when their own personal devbox is off. Revoked tokens, disabled users, and pending mandatory 2FA still fail. User-facing harnesses still require `devboxEnabled`.
- Registering a release moves the current version to `previous_release_id`. Rollback swaps current and previous.
- Default setup includes a default OpenBot instance. A region row overrides the global default.
- Provider quotas are scaffolding only. The AI proxy still enforces the existing allowance meters.
- Region migration updates `user.regionId` and writes `region_migrations` plus `admin_actions` in one transaction. Pod movement is later cluster work.
- New permissions: `features.view`, `features.manage`, `releases.view`, `releases.manage`, `defaults.view`, `defaults.manage`, `quotas.view`, `quotas.manage`. Per-user apps and region moves reuse `devbox.view` and `devbox.manage`.
