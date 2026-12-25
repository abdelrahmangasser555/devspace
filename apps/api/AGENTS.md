# API

`apps/api` owns sign-in, users, roles, permissions, tokens, admin history, servers, and analytics. It is the only authority for dashboard data.

Do not put AI streaming here. That belongs in `apps/ai-proxy`. Do not put dashboard screens here.

Another change may be in progress on this folder. Prefer not to edit it unless the task is an API change. Follow `.agents/skills/add-api-endpoint/SKILL.md` when adding a route. New area routes go in `src/routes/devbox.ts`, `src/routes/servers.ts`, or the connections files `src/routes/connections.ts`, `src/routes/connections-crud.ts`, `src/routes/connections-internal.ts`, and `src/routes/harness-token.ts`. Devbox-control routes go in `src/routes/admin-*.ts`. Those registrars are already called from `app.ts`. Servers and analytics endpoints live in `src/routes/servers-*.ts` and `src/routes/analytics-*.ts` and are registered from `src/routes/servers.ts`. Node agents post heartbeats and logs to `/v1/nodes/:id/*` with the per-server node token. Admin server routes accept a session cookie or a DevSpace bearer token. Harnesses check tokens through `POST /internal/harness/token`.

API tests run in parallel. A test file that needs Postgres or an HTTP listener must use `src/test-harness.ts`: `resetTestDatabase(import.meta.url)` for its own `devspace_<file>_test` database, and `reserveLocalPort()` plus `localBaseUrl(port)` before `buildApp`. Do not drop `devspace_test` or listen on a fixed port.

Permissions are checked on the server. Tokens are stored only as hashes. See `docs/api-permissions.md`.
