# Changelog

All notable changes to DevSpace are documented in this file.

The format is based on [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/), and DevSpace adheres to [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html). See [.agents/skills/versioning/SKILL.md](.agents/skills/versioning/SKILL.md) for the release process.

## [Unreleased]

### Performance

- Production Node services (API, MCP gateway, cloud, mock CLIProxy, harnesses, studio worker) run compiled esbuild output (`node dist/index.js`) with V8 heap caps. `pnpm dev` still uses tsx. Studio/launcher/admin-release routes and ExcelJS/Marp/IronCalc load off the idle graph. Target API idle RSS &lt; 120 MiB.
- Desktop backdrop: removed SVG `feGaussianBlur` filters from Gaming, Studio, and Sketchbook scenes; circuit pulses now use composited `offset-path` beads instead of animating `stroke-dashoffset`.
- Backdrop motion pauses only when the tab is hidden/minimized, the user pauses the backdrop, or reduced motion is preferred — not on window blur or built-in app overlays; dropped full-backdrop CSS blur when apps are open.
- Split Apache ECharts into a separate bundle (admin-only); dev-box production builds no longer ship ECharts. Added Vite `manualChunks` for Recharts and Motion.
- Chart widgets: disabled Recharts enter animations and SVG glow filters (CPU-heavy in software rendering).
- Admin Logs polling slows to 30s while the document is hidden.
- CI `desktop-perf` step: production bundle gzip budgets, forbidden ECharts chunk in dev-box, headless FPS/timing and blur-pause checks (`scripts/perf/`).
- Desktop gzip budgets updated to the current intensive-work measured sizes (skills + brain UI on the main entry). Studio harnesses are not in the desktop JS.

Current development version: **0.1.0**. No DevSpace version has been tagged or published as a release yet. Everything below is intended for the first release, **v0.1.0**. The existing `checkpoint/gaming-shell-v*` tags are development checkpoints, not releases.

### Added

- One-command K3s host (`pnpm deploy:k3s up`) with in-cluster Postgres or Neon, Traefik Ingress, a migrate Job that never seeds, GHCR images on `intensive-work`/`main`, and `pnpm dev:all` for local stack + UIs. See `docs/deploy/k3s.md`.
- Kubernetes launcher applicator: opening G3 Code or Devsist on K3s runs a per-user Deployment (0↔1) with the **real** fork images by default (`LAUNCHER_K8S_USE_FIXTURE=0` in every overlay; the unstyled fixture is CI-only). The API reverse-proxies HTTP and WebSocket to the per-user pod, inserts the SSO ticket before the pod starts (so G3 Code can consume it during boot), reconciles labelled Deployments on startup (adopt + resume idle, scale orphans to 0), and idle-stops by scaling to 0. Local process spawn stays the default outside the cluster.

- Shared MCP and skills marketplace backend: versioned catalogue (`packages/mcp-marketplace`), multi-account connections with envelope-encrypted secrets and OAuth PKCE, namespaced gateway tools, per-app MCP config for G3 Code and Devsist, org-wide skill publish, and the fork contract in `docs/integrations/app-contract.md`. See `docs/intensive-work/phase15-marketplace.md`.
- Extra studio harnesses (documents, diagrams, data, images, audio): Pandoc/pdf-lib/docx, Mermaid, DuckDB, sharp, FFmpeg audio + optional whisper.cpp, MCP tools on ports 3109–3113, shared `studio_jobs` worker. No styled UI. See `docs/intensive-work/phase9-extra-harnesses.md`.
- Signed platform release manifests (Ed25519), `GET /v1/releases/latest`, Tauri updater endpoint, Windows/Linux packaging, `devspace://` deep links, single-instance, and container images for laptop compose. G3 Code and Devsist open as separate native windows outside OS Dev Box. See `docs/intensive-work/phase6-packaging.md`.
- Tauri updater endpoint is configurable (`DEVSPACE_UPDATER_ENDPOINT`) and must be HTTPS; an `http://` value disables the updater with a log instead of crashing. `unzipper` is overridden to 0.12.5 so `buffers@0.1.1` (UNKNOWN licence) is no longer in the tree.
- Shared `@devspace/workspace` path module, `pnpm workspace:doctor`, kustomize overlays (`laptop` / `roushdy-cluster` / `vps`) with per-user PVC quotas, snapshot CronJobs, restore runbook, and simulated idle wake. See `docs/intensive-work/phase7-cluster-proxy.md`.
- AI proxy routes for Grok Build (`/grok/v1/chat/completions`, `/grok/v1/responses`) with per-user metering, `X-DevSpace-Client` labels, fair-share 429s, and a feature-flagged OpenRouter adapter (off by default).
- `GET /v1/usage` per-provider detail, `GET /v1/workspace`, internal/admin workspace doctor, `/ready` and Prometheus `/metrics` on API, proxy, gateway, cloud, mock CLIProxy, and harnesses, plus a Grafana dashboard JSON under `deploy/observability/`.
- Native G3 Code and Devsist launcher API: per-user start/stop/status/health/logs/SSE, idle stop, crash backoff, short-lived SSO handoff tickets, RWX `/workspaces` pod mounts, and a typed client. See `docs/intensive-work/phase5-launcher.md`.
- Studio harnesses (video, presentations, finance): FFmpeg timelines, Marp Core/CLI decks, cash-basis finance models, ExcelJS + IronCalc workbooks, a shared on-demand render job runner, Range streaming, MCP tools on ports 3106–3108, and Kata Job manifests. Players in OS Dev Box. See `docs/intensive-work/phase4-harnesses.md` and `docs/intensive-work/phase4c-oss-engines.md`.
- Per-user personal brain: markdown knowledge base under `/workspaces/.devspace/brain`, rebuildable Postgres index, append-only daily logs, MCP tools (`harnesses/brain` on port 3105), and one cluster-level daily digest job.
- Shared skills library and marketplace backend: canonical per-user `/workspaces/.devspace/skills` folder, format conversion in `@devspace/skills-kit`, catalogue/install/upload/admin-approval APIs, and a `skills` MCP harness on port 3104.
- Explorer image and video previews, a projects-and-recents rail, and an opaque Explorer surface.
- Admin user expansion with identity first and tabbed observability for sessions, quotas, apps, servers, audit, tokens, mail, and roles.
- Usage activity rhythm chart for day-by-hour intensity.
- Windows setup (`pnpm setup:windows`) and a cross-platform `pnpm dev` launcher so the local stack and desktop apps can run without Bash or WSL. `pnpm open` serves a working Dev Box at `http://127.0.0.1:1421` with browser sign-in against the local API.
- Husky pre-commit hook that runs `pnpm lint` before each commit.
- `pnpm seed` command that loads demo users, servers, logs, quotas, and releases for local desktop testing.
- Versioning skill, synchronized version check and bump script, fork compatibility matrix, and a CI-gated GitHub Release procedure.
- Shared OS desktop shell for OS Dev Box and Admin Desktop, with live animated SVG backgrounds, a top status bar, a bottom dock, and Gaming, Sketchbook, and Studio themes ([#13](https://github.com/abdelrahmangasser555/devspace/pull/13)).
- Distinct widget UIs for each of the three themes, including matching previews in the Widgets drawer ([#14](https://github.com/abdelrahmangasser555/devspace/pull/14)).
- API-backed Explorer for navigating, editing, and previewing workspace files ([#13](https://github.com/abdelrahmangasser555/devspace/pull/13)).
- Locked desktop UI rules ([#12](https://github.com/abdelrahmangasser555/devspace/pull/12)).
- OS Dev Box and Admin Desktop Tauri apps, admin control, servers, node agent, K3s/Kata/Longhorn installer and cluster deployment, connections, MCP gateway, cloud app, and AI proxy ([#11](https://github.com/abdelrahmangasser555/devspace/pull/11)).
- Monorepo frame, harness registry with independent harness releases, and dashboard shells ([#4](https://github.com/abdelrahmangasser555/devspace/pull/4), [#9](https://github.com/abdelrahmangasser555/devspace/pull/9)).
- Identity, sign-in, two-factor authentication, roles, tokens, and region-scoped permissions ([#2](https://github.com/abdelrahmangasser555/devspace/pull/2)).
- Initial backend API ([#1](https://github.com/abdelrahmangasser555/devspace/pull/1)).
- Agent handoff guide in `docs/HANDOFF.md` ([#14](https://github.com/abdelrahmangasser555/devspace/pull/14)).

### Fixed

- Engine boot intro eases in without a first-paint flash, and app chrome no longer jumps in from the dock.
- Opening a built-in app stays in place and no longer flashes a horizontal scrollbar.
- Gaming tabs, switches, and leftover rounded controls now follow the chamfered carbon look.
- Devsist dock icon is the blobatar silhouette without a surrounding tile.
- Sign-in uses dark surfaces and readable text on both desktop apps.
- `pnpm create-admin` keeps an existing admin password and reports whether the account was created.
- Sign-in API address is saved only after a complete valid URL is committed.
- Demo seed fills a missing `abdelrahman@devspace.local` owner without rotating existing demo passwords.
- Connections reports G3 Code and Devsist as unavailable until the native launcher exists.

### Changed

- Studio engines now use proven libraries on the worker/API side only: Marp Core and marp-cli for decks (`pdf-lib` fallback), ExcelJS for XLSX, IronCalc for formulas, and `financial` for NPV/IRR/PMT. The FFmpeg argv compiler stays. See `docs/intensive-work/phase4c-oss-engines.md`.
- Redesigned sign-in as a Gaming-only full-screen backdrop with a Devsist `blobatar` (accent-colored, interval mad expression, pointer gaze) and chamfered HUD buttons; turbo fans in the background scene are spaced apart.
- Added gitignored `.dev/local.json`, regenerated on `pnpm migrate`, `pnpm create-admin`, and `pnpm seed`, with local users, roles, permissions, and plaintext dev passwords.
- Polished the shared desktop shell UI: unified scrollbars, consistent button and popover motion, smoother spatial expand switching, and more accurate radial and telemetry charts.
- Recorded the owner's 2026-12-27 architecture decisions for central API hosting, skipping the OpenCode fork, pooled AI subscriptions, the production database start, and the deferred licence. The next implementation step is the native dock launcher and release manifests.
- Renamed the user-facing assistant from OpenBot to **Devsist**. Internal `openbot` identifiers remain for compatibility ([#14](https://github.com/abdelrahmangasser555/devspace/pull/14)).
- The root `package.json` now declares the platform version, `0.1.0`, as the source for all synchronized platform versions.
- Admin Releases accepts upstream-anchored fork versions such as `0.1.18-devspace.1` and `0.96.5-devspace.2`, in addition to existing plain numeric versions.

### Deprecated

- None.

### Removed

- None.

### Fixed

- Dependency lint (`scripts/check-deps.mjs`) on Windows: normalize repo paths and allow browser-preview `fetch` in desktop session helpers.
- Improved avatar contrast in the Sketchbook theme ([#14](https://github.com/abdelrahmangasser555/devspace/pull/14)).
- Fixed gateway and cloud crashes and aligned harness authentication ([#11](https://github.com/abdelrahmangasser555/devspace/pull/11)).

### Security

- Blocked server-side request forgery in connections and enforced API token checks ([#11](https://github.com/abdelrahmangasser555/devspace/pull/11)).

### Upgrade / Rollback Notes

- This is the initial, unpublished development version. There is no previous published DevSpace release.
- Apply database migrations with `pnpm migrate` and back up Postgres and user workspaces before upgrading.
- The compatibility matrix in `docs/releases/compatibility.json` records development snapshots of G3 Code and Devsist. Neither fork has been published as a pinned release yet.
- Native dock launching and automatic release pinning and rollback for G3 Code and Devsist are still pending. See `docs/HANDOFF.md`.
