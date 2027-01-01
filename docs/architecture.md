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

## Update 2026-12-27 — owner architecture decisions

This replaces the earlier notes that production hosting, the OpenCode fork, the pooled-subscription plan, the production database, and the licence were still open. Decisions #1 and #2 and the desktop UI rules stay as they were.

- **Central API:** run the stateless central API on the owner's laptop now, then on the Roushdy k3s cluster during testing, and move the same container to a 24/7 online VPS (about $5–10/month) when scaling.
- **OpenCode:** skip the OpenCode fork for v1. G3 Code and Devsist cover v1.
- **Pooled AI:** use pooled AI subscriptions, starting with Claude, Codex, and Grok Build for 10 testers. Keep the same subscriptions as long as possible and scale gradually based on measured usage. Antigravity may be added later. No API credits at the start. Later, DevSpace subscriptions include a separate API quota backed by OpenRouter or a similar provider. Each user gets one or more DevSpace API keys, mainly for the apps they build, and can still use OpenRouter directly. `apps/ai-proxy` forwards Claude, Codex, and Grok Build. OpenRouter stays off until `AI_PROXY_OPENROUTER=1`. See the 2026-12-31 cluster/proxy update below.
- **Database:** keep Neon for development. Start production with self-hosted Postgres on the owner's cluster to evaluate self-hosting and compare latency. The app should have caching. After the first few users, production may migrate to Neon and continue scaling there. Keep the code on standard Postgres, switched through `DATABASE_URL`. Redis caching is a proposal from earlier architecture plans, not a locked choice.
- **Licence:** decide later. Do not add a `LICENSE` file.

The next implementation step after packaging is cluster rollout. See `docs/HANDOFF.md`.

## Update 2026-12-31 — platform release manifests and packaging

A signed Ed25519 platform manifest lists Dev Box, Admin, container images, and G3 Code/Devsist pins (checksums, channels, min versions). Clients read `GET /v1/releases/latest`. Tauri updater JSON is `GET /v1/releases/tauri/:target/:arch/:current_version`. Private keys are CI secrets, never committed. Packaged Dev Box opens G3 Code and Devsist as **separate native OS windows** (`devspace://` deep links, single-instance). Browser preview still uses the overlay for Playwright. Dockerfiles live in `deploy/docker/`; laptop compose is `deploy/compose.yml`. The updater endpoint is `DEVSPACE_UPDATER_ENDPOINT` and must be HTTPS; HTTP disables the plugin instead of crashing. `exceljs` no longer pulls `buffers@0.1.1` (`unzipper` is overridden to 0.12.5). Criteria: `docs/intensive-work/phase6-packaging.md`.

## Update 2026-12-31 — compiled Node runtime (no tsx in production)

Production and cluster run the API, MCP gateway, cloud, mock CLIProxy, and harnesses as esbuild-bundled JS (`node dist/index.js`). `pnpm dev` still uses tsx. Studio/launcher/admin-release route modules are dynamically imported; ExcelJS, Marp, and IronCalc stay external and load only in the studio worker (or the first in-process XLSX parse). V8 flags (`--max-old-space-size`, `--max-semi-space-size`) are in `deploy/node-runtime.env`, package `start` scripts, Dockerfiles, `deploy/compose.yaml`, and `deploy/cluster/control-plane/`. Target API idle RSS **&lt; 120 MiB**. Numbers: `docs/intensive-work/phase7-cluster-proxy.md`.

## Update 2026-12-31 — cluster storage, Grok proxy, architecture

`@devspace/workspace` is the only `userId` → host root mapper. Host layout is `$DEVSPACE_WORKSPACE_ROOT/<safeUserId>/workspaces`; virtual paths are `/workspaces/<projects>` plus `/workspaces/.devspace/{skills,brain,studio,launcher}`. Kustomize overlays: laptop (`local-path`), Roushdy (Longhorn RWX, 2 replicas), VPS (Longhorn RWX, 1 replica). Idle sleep still deletes the on-demand pod; wake is measured in CI via `simulateWake` (&lt; 500 ms). `apps/ai-proxy` now forwards Grok Build at `/grok/` and a feature-flagged OpenRouter adapter at `/openrouter/` (`AI_PROXY_OPENROUTER=1`). Fair-share is an in-flight gate, not account pooling. Postgres pool default `max=10` with stats; hot reads use an in-process LRU (`REDIS_URL` optional). Criteria: `docs/intensive-work/phase7-cluster-proxy.md`.

## Update 2026-12-31 — studio harnesses (video, presentations, finance)

Three MCP harnesses (`video` 3106, `presentations` 3107, `finance` 3108) share one on-demand job runner. Cheap JSON edits run in the API. Heavy work (FFmpeg, PDF/PPTX, XLSX) is a `studio_jobs` row drained with `setImmediate` plus a cluster CronJob — no idle renderer process. `STUDIO_EXECUTOR=local` spawns `packages/studio-kit/dist/worker.js` when compiled (same CLI the Kata Job would run; tsx `src/worker.ts` only if dist is missing). `inline` is for tests. `k8s` is fail-closed in the API process; manifests live in `deploy/cluster/jobs/`. Players stream any workspace file through `POST /v1/studio/stream-ticket` and Range `GET /v1/studio/stream/:ticket` (Explorer previews stay capped at 8 MiB). Criteria: `docs/intensive-work/phase4-harnesses.md` and `docs/intensive-work/phase4c-oss-engines.md`. Remotion is not used.

## Update 2026-12-31 — extra studio harnesses

Five more MCP harnesses share the same `studio_jobs` runner (zero idle cost): `documents` 3109, `diagrams` 3110, `data` 3111, `images` 3112, `audio` 3113. Engines load in the worker: Pandoc (optional) + markdown-it/pdf-lib/docx, pdfjs-dist, mermaid, `@duckdb/duckdb-wasm` (external access locked after register), sharp (32 MP cap), FFmpeg audio. Tesseract, whisper.cpp, rembg, and D2 are flag- or PATH-gated. Graphviz is not used (EPL). Criteria: `docs/intensive-work/phase9-extra-harnesses.md`.

## Update 2026-12-31 — studio OSS engines

`@devspace/studio-kit` uses proven libraries on the worker/API side only (nothing new in `apps/dev-box`): Marp Core for HTML, marp-cli + Chromium for PDF when a browser exists (`pdf-lib` fallback), PptxGenJS for editable PPTX, ExcelJS for XLSX after `inspectOfficeZip`, IronCalc WASM for formulas (default, lazy-loaded), and `financial` for NPV/IRR/PMT. The FFmpeg argv compiler stays; FilmCraft remains behind `DEVSPACE_STUDIO_VIDEO_ENGINE`. LibreOffice Impress is documented on the studio-worker image for PPTX→PDF.

## Update 2026-12-31 — personal brain

Each user has a markdown brain at `/workspaces/.devspace/brain/` (same `.devspace` tree as skills). Project folders, append-only daily logs, and a top-level journal live on the volume. Postgres (`060_brain.sql`) is a rebuildable index. Agents use `harnesses/brain` on port 3105. One cluster CronJob hits `POST /internal/brain/digest/run`; there is no per-user poller. Criteria: `docs/intensive-work/phase3-brain.md`.

## Update 2026-12-31 — native G3 Code / Devsist launcher

`apps/api` owns per-user start/stop/status for G3 Code and Devsist (`/v1/launcher/apps/:appId/*`). Local/dev spawns a child (real binary or the unstyled fixture) with an allocated loopback port, idle `setTimeout`, crash backoff, and a one-time `dsh_` handoff ticket (hash stored, never in a URL). Cluster templates in `deploy/cluster/pods` stay on-demand Kata pods, now with RWX `/workspaces`, `/health` probes, and skills/brain/MCP env. `LAUNCHER_EXECUTOR=k8s` is fail-closed unless an applicator is injected. Criteria: `docs/intensive-work/phase5-launcher.md`. Styled dock windows are a later pass.

## Update 2027-01-01 — real G3 Code / Devsist on K3s

On-demand user pods run the **real** fork images (`ghcr.io/abdelrahmangasser555/t3code:devspace`, `openbot:devspace`) built from pinned git refs. Multi-stage images keep only the packed/bundled server plus prebuilt client assets (`apps/web/dist`, `out/renderer`); the UI runs in the user's browser or Tauri. `LAUNCHER_K8S_USE_FIXTURE` defaults to `0` in every overlay. The API reverse-proxies HTTP and WebSocket to the per-user ClusterIP. On API startup, labelled launcher Deployments are adopted (idle timers resume) and unlabelled/unknown-user orphans scale to 0. Criteria: `docs/intensive-work/phase14b-k3s-real.md`.

## Update 2027-01-01 — one-command K3s host

`deploy/k3s` is the operator path for Decision #3 (laptop → Roushdy → VPS). `pnpm deploy:k3s up` builds or pulls images, creates secrets from `.env.k3s`, applies the overlay, runs a migrate Job (schema + create-admin, never seed), and prints Ingress URLs. `DATABASE_MODE=in-cluster` starts Postgres 16 + PgBouncer; `external` uses Neon. TLS is Traefik HTTP by default and cert-manager when `TLS_MODE=cert-manager`. G3 Code and Devsist stay in their forks; this repo only builds images from a pinned git ref. Local development without a cluster is `pnpm dev:all`. Criteria: `docs/intensive-work/phase14-k3s.md`. Runbook: `docs/deploy/k3s.md`.
## Update 2027-01-01 — shared MCP and skills marketplace

One catalogue (`packages/mcp-marketplace/catalogue/registry.json` + `mcp_catalogue_entries`) and one multi-account connection store (`mcp_marketplace_connections`) feed the MCP gateway. G3 Code and Devsist load `GET /v1/apps/:appId/mcp-config` and point at `POST /mcp` with a per-app `dsp_` token. Tools are `{slug}__{tool}`. OAuth is PKCE on the API. Stdio MCP is sandboxed in the gateway. The gateway caches `POST /internal/gateway/session` for 2 s per instance and reads the JSON-RPC body in parallel with that lookup. Org skills auto-install per company. Forks are unchanged; see `docs/integrations/app-contract.md`. Criteria: `docs/intensive-work/phase15-marketplace.md`.

## Update 2026-12-31 — shared skills library

Each user has one canonical skills folder on their `/workspaces` volume: `.devspace/skills/<slug>/SKILL.md`. G3 Code and Devsist see that folder through install-time relative symlinks (plus a generated Cursor `.mdc`). There is no per-user watcher. Uploads are normalised by `@devspace/skills-kit`. A curated catalogue lives in git and Postgres (`050_skills.sql`). Public marketplace rows need `skills.moderate` approval. MCP tools are `harnesses/skills` on port 3104. Criteria and measured results: `docs/intensive-work/phase2-skills.md`.
