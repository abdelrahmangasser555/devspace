# Architecture

This is the technical map for people working in this repo. Dated notes later in this file override earlier text. Business prices and customer plans are out of scope here.

## Product

Each user has one identity, valid in every region. A region is its own cluster. One admin dashboard manages every region. The developer dashboard is for the person who uses the devbox.

T3 Code and OpenBot each run in their own on-demand pod per user. A user who opens only one app uses memory only for that app. The first version has no image-build service and no separate pods for users' containers.

AI calls go through `apps/ai-proxy` in front of CLIProxyAPI. The pod holds a DevSpace token, never a pooled account.

Harnesses are our tools. Each harness exposes MCP tools. A registered harness is connected to OpenBot, Claude Code, Codex, and Cursor from `harnesses/registry.json`. Later, `apps/mcp-gateway` becomes the one address for harnesses, the cloud app, Google Drive, and public MCP servers.

## Repositories

- This monorepo: API, AI proxy, dashboards, harnesses, deploy files
- T3 Code fork: separate repo
- OpenBot fork: separate repo

## Identity and dashboards

`apps/api` owns sessions, 2FA, roles, and permissions. The admin app and the dev-box app are both Tauri 2 desktop apps. They share `crates/desktop-session` and `@devspace/dashboard-core`. Dashboard screens wait for owner design approval. The shells in this repo only sign in and show an empty permission-driven frame. Mobile apps may come later and must reuse the same API and the same logic.

## Update 2026-12-25 — codebase frame

The layout in the root `AGENTS.md` is the working structure. Harness versions are recorded in the registry so a later admin rollback can name the previous version. Token checks for harnesses still go through Postgres via `packages/mcp-kit`.

## Update 2026-12-25 — parallel seams

`apps/developer-web` is now `apps/dev-box`. Area contracts, client methods, and API route files are split so later branches can add work without editing the shared indexes. Migration ranges and the four later branches are in `docs/parallel-work.md`. T3 Code and OpenBot stay in their own forks; nothing from them is copied here.
