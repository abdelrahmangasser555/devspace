# Architecture

This is the technical map for people working in this repo. Dated notes later in this file override earlier text. Business prices and customer plans are out of scope here.

## Product

Each user has one identity, valid in every region. A region is its own cluster. One admin dashboard manages every region. The developer dashboard is for the person who uses the devbox.

T3 Code and OpenBot each run in their own on-demand pod per user. A user who opens only one app uses memory only for that app. The first version has no image-build service and no separate pods for users' containers.

AI calls go through `apps/ai-proxy` in front of CLIProxyAPI. The pod holds a DevSpace token, never a pooled account.

Harnesses are our tools. Each harness exposes MCP tools. A registered harness is connected to OpenBot, Claude Code, Codex, and Cursor from `harnesses/registry.json`. `apps/mcp-gateway` is the one address for harnesses, the cloud app, Google Drive, and public MCP servers.

## Repositories

- This monorepo: API, AI proxy, dashboards, harnesses, deploy files
- T3 Code fork: `abdelrahmangasser555/t3code`
- OpenBot fork: `abdelrahmangasser555/openbot`

In both forks, `main` is an exact mirror of the original project and only fast-forwards to it. DevSpace changes live on `devspace`. Pull requests in the forks target `devspace`. The forks are public, so they hold no secrets and no private DevSpace details. Update them with `.agents/skills/sync-upstream-fork/SKILL.md`.

## Identity and dashboards

`apps/api` owns sessions, 2FA, roles, and permissions. The admin app and the dev-box app are both Tauri 2 desktop apps. They share `crates/desktop-session` and `@devspace/dashboard-core`. Dashboard screens wait for owner design approval. The shells in this repo only sign in and show an empty permission-driven frame. Mobile apps may come later and must reuse the same API and the same logic.

## Update 2026-12-25 — codebase frame

The layout in the root `AGENTS.md` is the working structure. Harness versions are recorded in the registry so a later admin rollback can name the previous version. Token checks for harnesses still go through Postgres via `packages/mcp-kit`. The connections update later in this file moves those checks behind the API.

## Update 2026-12-25 — parallel seams

`apps/developer-web` is now `apps/dev-box`. Area contracts, client methods, and API route files are split so later branches can add work without editing the shared indexes. Migration ranges and the four later branches are in `docs/parallel-work.md`. T3 Code and OpenBot stay in their own forks; nothing from them is copied here.

## Update 2026-12-25 — fork sync

This replaces any earlier note that DevSpace changes live on a fork's `main`. To update a fork: fast-forward `main` to upstream, merge `main` into a new branch taken from `devspace`, fix conflicts there, run the fork's tests, and open a pull request into `devspace`. Never rebase or force-push `devspace`. A token without GitHub's workflow permission cannot push upstream changes to workflow files; in that case the owner presses Sync fork on GitHub.

## Update 2026-12-25 — servers, installer, and cluster

Each region is a group of Linux PCs. An admin registers a PC in a region; the node agent on that PC reports CPU, RAM, disk, GPU, network, heartbeats, and logs. The API stores those reports and serves live health, historical logs, and usage analytics, scoped by region. The SSH installer installs K3s, Kata Containers, and Longhorn V1. User work is two on-demand pods, OpenBot and T3 Code, pinned together on one PC. Image builds and separate user-container pods stay deferred.

## Update 2026-12-25 — admin control

Admin control APIs cover per-user apps and release channels, global feature switches, app releases with rollback, default devbox setup, provider quota scaffolding, and region migration. Routes live in `apps/api/src/routes/admin-*`. UI-free admin logic lives in `packages/admin-core` and `crates/admin-core`. The admin desktop still waits for design approval and only shows stubs. The `admin-control` harness exposes those APIs as MCP tools. That harness authenticates a DevSpace token without requiring the caller's own `devboxEnabled` flag.

## Update 2026-12-25 — connections, gateway, and cloud

`apps/mcp-gateway` is the one MCP address for T3 Code, OpenBot, and the coding CLIs. It aggregates registered harnesses, the cloud app, and each user's stored connections. DevSpace tokens are checked through `apps/api`. Third-party HTTP MCP servers receive only the credential stored on that connection. `apps/cloud` exposes default MCP file tools. Harnesses no longer open Postgres; they call `POST /internal/harness/token`.

## Update 2026-12-25 — development database

Development can use local Postgres or a remote Postgres such as Neon. Production is not chosen yet, so the code stays standard Postgres. Apps keep `DATABASE_URL`, which is the pooled address on a remote host that offers a pooler. Migrations and create-admin use `DATABASE_URL_DIRECT` when it is set. The pooled address is PgBouncer in transaction mode, so session advisory locks, session `SET`, temp tables, and `LISTEN`/`NOTIFY` are not used there. Unit tests in CI stay on local Postgres.
