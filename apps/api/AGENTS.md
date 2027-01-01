# API

`apps/api` owns sign-in, users, roles, permissions, tokens, admin history, servers, analytics, and the skills library. It is the only authority for dashboard data.

Do not put AI streaming here. That belongs in `apps/ai-proxy`. Do not put dashboard screens here.

Another change may be in progress on this folder. Prefer not to edit it unless the task is an API change. Follow `.agents/skills/add-api-endpoint/SKILL.md` when adding a route. New area routes go in `src/routes/devbox.ts`, `src/routes/servers.ts`, or the connections files `src/routes/connections.ts`, `src/routes/connections-crud.ts`, `src/routes/connections-internal.ts`, and `src/routes/harness-token.ts`. Devbox-control routes go in `src/routes/admin-*.ts`. Skills routes live in `src/routes/skills.ts`. G3 Code / Devsist lifecycle is `src/routes/launcher.ts` plus `src/launcher/` (HTTP+WebSocket reverse proxy, Kubernetes applicator, startup reconcile). Signed platform manifests are `src/routes/platform-release.ts`. Those registrars are already called from `app.ts`. Servers and analytics endpoints live in `src/routes/servers-*.ts` and `src/routes/analytics-*.ts` and are registered from `src/routes/servers.ts`. Node agents post heartbeats and logs to `/v1/nodes/:id/*` with the per-server node token. Admin server routes accept a session cookie or a DevSpace bearer token. Skills user routes also accept a bearer token. Harnesses check tokens through `POST /internal/harness/token`.

API tests run in parallel. A test file that needs Postgres or an HTTP listener must use `src/test-harness.ts`: `resetTestDatabase(import.meta.url)` for its own `devspace_<file>_test` database, and `reserveLocalPort()` plus `localBaseUrl(port)` before `buildApp`. Do not drop `devspace_test` or listen on a fixed port.

Permissions are checked on the server. Tokens are stored only as hashes. See `docs/api-permissions.md`.

## Desktop OS v4 systems

- Themes: `packages/ui/src/theme/` registers `gaming`, `sketchbook`, and `studio`. Gaming has accent sub-palettes (`accentId`: crimson, cyan, lime, amber, violet) stored per theme in `accentByTheme`. Scenes are filtered by theme. App logos pick a theme variant automatically.
- Sound haptics: `packages/ui/src/sound/` is a procedural Web Audio engine. Preferences: `soundEnabled`, `soundVolume`, `soundProfile` (`auto` | `mechanical` | `paper` | `glass`).
- Widgets: `packages/ui/src/widgets/`. The top-bar Widgets button opens the library drawer. Widgets drag, resize, and remove on the home desktop and persist in `prefs.widgets` (`null` = starter layout, `[]` = none).
- Settings: `packages/ui/src/shell/DesktopSettings.tsx` is shared by both desktop apps.
- API: desktop routes live in `apps/api/src/routes/desktop.ts`; RBAC capability mapping in `apps/api/src/rbac.ts`. Demo data seeds only when `DEVSPACE_SEED_DEMO=1`.
- Rollback tags: `checkpoint/gaming-shell-v1`, `checkpoint/gaming-shell-v2`, `checkpoint/gaming-shell-v3`.
