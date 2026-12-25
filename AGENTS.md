# DevSpace

DevSpace is a self-hosted devbox. Each user gets a remote box on our Linux PCs. T3 Code and OpenBot run in their own on-demand pods. AI traffic goes through `apps/ai-proxy`. Users have one identity in every region. Our tools are harnesses: each one is an MCP server connected to OpenBot and the coding CLIs.

Read the nested `AGENTS.md` in the area you are changing. Later dated notes in `docs/architecture.md` override earlier text. Parallel work after this frame is described in `docs/parallel-work.md`.

## Keep this guide current

When a change alters architecture, structure, commands, contracts, or conventions, update the affected `AGENTS.md` files and `docs/decisions.md` in the same pull request. Area work after the frame should prefer the area docs listed below, so this map rarely needs an edit.

When you notice a procedure that will be repeated, create or improve a skill under `.agents/skills/` and list it below. If a skill is wrong, correct it immediately.

Cursor, Claude Code, and Codex all read this file. Skills live only in `.agents/skills/`. Claude Code also needs the links in `.claude/skills/`. Do not copy skill text into a second tree.

## Map

<!-- repo-map -->
- `apps/api` — sign-in, users, permissions, tokens
- `apps/ai-proxy` — Go AI traffic, limits, usage
- `apps/admin-desktop` — Tauri 2 admin shell
- `packages/admin-core` — UI-free admin control logic
- `crates/admin-core` — UI-free admin control crate for desktop and later mobile
- `apps/dev-box` — Tauri 2 dev-box shell
- `crates/dev-box-core` — UI-free dev-box API client, session, tokens, and usage
- `apps/mcp-gateway` — later tool gateway
- `apps/cloud` — later cloud app
- `packages/contracts` — shared types and platform version
- `packages/api-client` — typed API client with a pluggable transport
- `packages/dashboard-core` — UI-free sign-in, permissions, and session state
- `packages/ui` — shared shell UI
- `packages/db` — Postgres schema and migrations
- `packages/mcp-kit` — MCP auth, registry, generated client configs
- `harnesses` — registry, template, and harness servers
- `harnesses/registry.json` — the one place harnesses are registered
- `harnesses/_template` — generator source
- `harnesses/test-echo` — working example harness
- `harnesses/admin-control` — MCP tools for admin control APIs
- `harnesses/servers-ops` — MCP tools for server health, logs, and analytics
- `crates/desktop-session` — shared desktop keychain, API address, and API calls
- `crates/node-agent` — Linux node agent for metrics, heartbeats, and logs
- `crates/installer` — SSH installer for K3s, Kata, and Longhorn
- `deploy` — local mock and cluster files
- `deploy/cluster` — K3s, Kata, Longhorn V1, and on-demand OpenBot and T3 Code pods
- `scripts` — local start, checks, harness commands
- `docs` — roadmap, decisions, architecture, parallel work
- `docs/areas` — one docs and decisions folder per later area
- `docs/parallel-work.md` — four later branches, ownership, merge order
- `.agents/skills` — repo skills
<!-- /repo-map -->

T3 Code and OpenBot stay in their own fork repositories with their own history. This repo documents the contracts, versions, and environment variables. Do not vendor, copy, or fork them here. The forks are public: no secrets or private DevSpace details go into them. In each fork, `main` is an exact mirror of the original project and only fast-forwards to it. DevSpace changes live on `devspace`.

## Where new code goes

- HTTP API, sessions, permissions: `apps/api`, in the area route file named by `docs/parallel-work.md`. Devbox-control routes are `apps/api/src/routes/admin-*.ts`. Servers work also uses `src/routes/servers-*.ts` and `src/routes/analytics-*.ts`, registered from `src/routes/servers.ts`.
- AI streaming and allowances: `apps/ai-proxy`
- Admin screens: `apps/admin-desktop`, after the owner approves the design
- Dev-box screens: `apps/dev-box`, after the owner approves the design
- Shared types: the area file under `packages/contracts`
- Dashboard HTTP: the area file under `packages/api-client`
- Dashboard logic with no UI: `packages/dashboard-core`
- Admin control logic with no UI: `packages/admin-core` and `crates/admin-core`
- Shared React pieces: `packages/ui`
- SQL: a new file in the area migration range under `packages/db/migrations`
- A user-facing tool: a new folder under `harnesses/`, registered in `harnesses/registry.json`
- Desktop session and API calls: `crates/desktop-session`
- Dev-box API client, auth session, tokens, and usage: `crates/dev-box-core`
- Cluster install logic: `crates/installer`
- If unsure, add a decision in the area decisions file rather than putting the code in an app that already has another job

## Dependency rules

- Apps never import from each other.
- Dashboards reach data only through `@devspace/api-client`, except the dev-box shell, which renders `crates/dev-box-core`.
- Dashboard UI renders state from `@devspace/dashboard-core`. That package has no DOM, React DOM, or Tauri imports. The dev-box shell renders the snapshot from `crates/dev-box-core`.
- The API client takes a pluggable transport. Desktop apps pass the Tauri transport. A later mobile app can pass its own.
- Only backend services touch the database. Harnesses check tokens through `apps/api` and do not hold `DATABASE_URL`.
- Adding or updating a harness must not require changing any app.
- `pnpm lint` enforces these rules.

## How the parts talk

- Dashboards sign in to `apps/api` with the existing email/password and 2FA flow. The API sets an HttpOnly session cookie.
- Both desktop apps keep the cookie in Rust and the OS keychain through `crates/desktop-session`. Admin uses service `devspace-admin`. Dev-box uses service `devspace-dev-box`. The webview never sees the cookie.
- Dev-box sign-in, 2FA, tokens, and usage meters run in `crates/dev-box-core`. The React shell only renders that snapshot.
- Changing the API address clears the stored session, and a cookie is sent only to the address that issued it.
- The API CORS list does not include the Tauri origin, so the desktop apps must not call the API from the webview.
- CLIs, the AI proxy, harnesses, the gateway, and the cloud app use a DevSpace bearer token. Only the hash is stored.
- Harnesses, the gateway, and the cloud app check that token through `POST /internal/harness/token` or the gateway session route on `apps/api`.
- `pnpm mcp:config` writes Claude Code, Codex, Cursor, and OpenBot configs that point at the MCP gateway. The gateway reads `harnesses/registry.json`.

## Security

- No real AI credentials in a user pod. Pods get a DevSpace token only.
- Tokens are stored only as hashes.
- Permissions are checked on the server. Hiding a button is not enough.
- Never commit secrets or a real database connection string. `.env` stays local.
- Desktop apps must never talk to Postgres or hold pooled AI credentials.

## Database

Development uses local Postgres or a remote Postgres such as Neon. Production is not chosen yet, so stay on standard Postgres.

- `DATABASE_URL` is the address for the API, the AI proxy, and other apps. On a pooled remote host this is the pooled address.
- `DATABASE_URL_DIRECT` is the direct address. `pnpm migrate` and `pnpm create-admin` use it when it is set, and fall back to `DATABASE_URL`.
- Remote connection examples use `sslmode=verify-full`.
- The pooled address is PgBouncer in transaction mode. Do not use session advisory locks, session `SET`, temp tables, or `LISTEN`/`NOTIFY`. Use transaction-scoped locks.
- `pnpm dev` checks local Postgres only when `DATABASE_URL` points at this machine.
- Unit tests in CI stay on local Postgres. API tests create a database owned by the connecting role.

## Commands

<!-- commands -->
- `pnpm dev` — start the local stack
- `pnpm lint` — types plus dependency and agent-doc checks
- `pnpm typecheck` — TypeScript, Go, Rust fmt and clippy
- `pnpm test` — unit tests for every workspace package and crate. API tests that need Postgres use `apps/api/src/test-harness.ts` so each file gets its own database and a free port.
- `pnpm e2e` — end-to-end slice, needs the stack
- `pnpm harness:create` — create a harness from the template
- `pnpm harness:check` — harness release and tool checks
- `pnpm mcp:config` — generate agent MCP configs
- `pnpm harness:connect` — connect as the main agent would
- `bash scripts/start-harnesses.sh` — start every registered harness
- `bash scripts/ci-areas.sh` — discover and run every area test
- `pnpm admin:dev` — run the admin desktop app
- `pnpm dev-box:dev` — run the dev-box desktop app
<!-- /commands -->

## Skills

<!-- skills -->
- `create-harness`
- `update-harness`
- `add-api-endpoint`
- `add-database-migration`
- `add-admin-screen`
- `sync-upstream-fork`
- `review-pull-request`
- `update-architecture`
- `create-skill`
<!-- /skills -->

## Forks

T3 Code upstream: `pingdotgg/t3code`. OpenBot upstream: `openbot-hub/openbot`. Forks: `abdelrahmangasser555/t3code` and `abdelrahmangasser555/openbot`. Sync with `.agents/skills/sync-upstream-fork/SKILL.md`: fast-forward `main` to upstream, merge `main` into a new branch from `devspace`, and open a pull request into `devspace`. Never rebase or force-push `devspace`. Usage for T3 Code is `GET /v1/usage` on the AI proxy. MCP configs for both come from the harness registry. Nothing from those forks is copied into this repo.
