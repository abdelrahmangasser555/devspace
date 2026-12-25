# DevSpace

DevSpace is a self-hosted devbox. Each user gets a remote box on our Linux PCs. T3 Code and OpenBot run in their own on-demand pods. AI traffic goes through `apps/ai-proxy`. Users have one identity in every region. Our tools are harnesses: each one is an MCP server connected to OpenBot and the coding CLIs.

Read the nested `AGENTS.md` in the area you are changing. Later dated notes in `docs/architecture.md` override earlier text.

## Keep this guide current

When a change alters architecture, structure, commands, contracts, or conventions, update the affected `AGENTS.md` files and `docs/decisions.md` in the same pull request.

When you notice a procedure that will be repeated, create or improve a skill under `.agents/skills/` and list it below. If a skill is wrong, correct it immediately.

Cursor, Claude Code, and Codex all read this file. Skills live only in `.agents/skills/`. Claude Code also needs the links in `.claude/skills/`. Do not copy skill text into a second tree.

## Map

<!-- repo-map -->
- `apps/api` — sign-in, users, permissions, tokens
- `apps/ai-proxy` — Go AI traffic, limits, usage
- `apps/admin-desktop` — Tauri 2 admin shell
- `apps/developer-web` — developer web shell
- `apps/mcp-gateway` — later tool gateway (README only)
- `apps/cloud` — later cloud app (README only)
- `packages/contracts` — shared types and platform version
- `packages/api-client` — typed API client for both dashboards
- `packages/ui` — shared shell UI
- `packages/db` — Postgres schema and migrations
- `packages/mcp-kit` — MCP auth, registry, generated client configs
- `harnesses` — registry, template, and harness servers
- `harnesses/registry.json` — the one place harnesses are registered
- `harnesses/_template` — generator source
- `harnesses/test-echo` — working example harness
- `crates/installer` — later cluster installer (README only)
- `deploy` — local mock now, cluster files later
- `scripts` — local start, checks, harness commands
- `docs` — roadmap, decisions, architecture
- `.agents/skills` — repo skills
<!-- /repo-map -->

T3 Code and OpenBot stay in their own fork repositories. This repo documents the contracts, versions, and environment variables. Do not vendor or fork them here.

## Where new code goes

- HTTP API, sessions, permissions: `apps/api`
- AI streaming and allowances: `apps/ai-proxy`
- Admin screens: `apps/admin-desktop`, after the owner approves the design
- Developer screens: `apps/developer-web`, after the owner approves the design
- Shared types: `packages/contracts`
- Dashboard HTTP: `packages/api-client`
- Shared React pieces: `packages/ui`
- SQL: `packages/db`
- A user-facing tool: a new folder under `harnesses/`, registered in `harnesses/registry.json`
- Cluster install logic: `crates/installer`
- If unsure, add a decision in `docs/decisions.md` rather than putting the code in an app that already has another job

## Dependency rules

- Apps never import from each other.
- Dashboards reach data only through `@devspace/api-client`.
- Only backend services touch the database. Harness token checks currently use `packages/mcp-kit` and Postgres; see `docs/decisions.md`.
- Adding or updating a harness must not require changing any app.
- `pnpm lint` enforces these rules.

## How the parts talk

- Dashboards sign in to `apps/api` with the existing email/password and 2FA flow. The API sets an HttpOnly session cookie.
- The developer web app sends that cookie from the browser.
- The admin desktop app keeps the cookie in Rust and the OS keychain. The webview never sees it. The API CORS list does not include the Tauri origin, so the desktop app must not call the API from the webview.
- CLIs, the AI proxy, and harnesses use a DevSpace bearer token. Only the hash is stored.
- `pnpm mcp:config` writes Claude Code, Codex, Cursor, and OpenBot configs from `harnesses/registry.json`.

## Security

- No real AI credentials in a user pod. Pods get a DevSpace token only.
- Tokens are stored only as hashes.
- Permissions are checked on the server. Hiding a button is not enough.
- Never commit secrets. `.env` stays local.
- The admin app must never talk to Postgres or hold pooled AI credentials.

## Commands

<!-- commands -->
- `pnpm dev` — start the local stack
- `pnpm lint` — types plus dependency and agent-doc checks
- `pnpm typecheck` — TypeScript, Go, Rust fmt and clippy
- `pnpm test` — unit tests
- `pnpm e2e` — end-to-end slice, needs the stack
- `pnpm harness:create` — create a harness from the template
- `pnpm harness:check` — harness release and tool checks
- `pnpm mcp:config` — generate agent MCP configs
- `pnpm harness:connect` — connect as the main agent would
- `bash scripts/start-harnesses.sh` — start every registered harness
- `pnpm admin:dev` — run the admin desktop app
- `pnpm developer:dev` — run the developer web app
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

T3 Code upstream: `pingdotgg/t3code`. OpenBot upstream: `openbot-hub/openbot`. Sync with `.agents/skills/sync-upstream-fork/SKILL.md`. Usage for T3 Code is `GET /v1/usage` on the AI proxy. MCP configs for both come from the harness registry.
