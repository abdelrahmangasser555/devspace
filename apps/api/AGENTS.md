# API

`apps/api` owns sign-in, users, roles, permissions, tokens, and admin history. It is the only authority for dashboard data.

Do not put AI streaming here. That belongs in `apps/ai-proxy`. Do not put dashboard screens here.

Another change may be in progress on this folder. Prefer not to edit it unless the task is an API change. Follow `.agents/skills/add-api-endpoint/SKILL.md` when adding a route. Devbox-control routes go in `src/routes/admin-*.ts`. Servers and connections stay in `src/routes/servers.ts` and `src/routes/connections.ts`. Those registrars are called from `app.ts`.

API tests run in parallel. A test file that needs Postgres or an HTTP listener must use `src/test-harness.ts`: `resetTestDatabase(import.meta.url)` for its own `devspace_<file>_test` database, and `reserveLocalPort()` plus `localBaseUrl(port)` before `buildApp`. Do not drop `devspace_test` or listen on a fixed port.

Permissions are checked on the server. Tokens are stored only as hashes. See `docs/api-permissions.md`.
