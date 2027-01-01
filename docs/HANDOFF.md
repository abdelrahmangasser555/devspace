# DevSpace — Agent Handoff & Operations Guide

> **Last updated:** 2027-01-01  
> **Purpose:** Single turnkey reference for any coding agent picking up DevSpace. Covers product naming, locked architecture decisions, remaining open items, every repository and current pull-request state, exact run/test commands, what is already verified, and the ordered pending roadmap.

---

## 1. Product Naming & Locked Architecture Decisions

### Product names
| Product | Repo / Path | Notes |
|---|---|---|
| **OS Dev Box** | `abdelrahmangasser555/devspace` → `apps/dev-box` | Developer desktop OS shell (Tauri 2 + shared `@devspace/ui`) |
| **Admin Desktop** | `abdelrahmangasser555/devspace` → `apps/admin-desktop` | Admin control plane OS shell (Tauri 2 + shared `@devspace/ui`) |
| **G3 Code** | `abdelrahmangasser555/t3code` (`devspace` branch) | Coding IDE/agent fork; user-facing brand is configurable via one central variable (`DEVSPACE_CODE_APP_NAME`, default `"G3 Code"`) |
| **Devsist** | `abdelrahmangasser555/openbot` (`devspace` branch) | Personal AI assistant fork (renamed from OpenBot; internal IDs like `openbot` remain backwards-compatible in DB/API/manifests) |

### Locked decisions (do not re-litigate)
- **Decision #1 — Boot & Execution Target (locked 2026-12-26):**
  - OS Dev Box launches **G3 Code** and **Devsist** as **separate managed native windows** via Tauri, with version pinning and rollback managed from **Admin → Releases**.
  - **Pooled DevSpace subscription mode:** runs on a remote **Kata Containers** pod per user, with automatic `localhost` port forwarding back to the user's machine. Provider credentials stay server-side in `apps/ai-proxy` (never exposed to the client; provider settings are locked/read-only).
  - **Personal subscription mode:** runs locally on the user's own device via a bundled local sidecar, with project and `.env` sync back to DevSpace.
- **Decision #2 — Devsist ↔ G3 Code File Sharing & Dispatch (locked 2026-12-26):**
  - Each user gets one persistent `/workspaces` volume backed by **Longhorn `ReadWriteMany` (`RWX`)** (via Longhorn's built-in NFS share-manager pod, ~50–80 MB RAM while active). `ReadWriteOnce` is unsafe with Kata Containers because each Kata pod is a separate micro-VM and two VMs cannot safely mount one raw block disk simultaneously.
  - **Devsist** mounts `/workspaces` directly so it can read/edit files even while G3 Code is asleep.
  - **Devsist** connects to the **DevSpace G3 Code MCP harness** (`create_thread`, `send_prompt`, `get_thread_status`, `list_threads`). When Devsist dispatches coding work (single or multiple parallel threads), the MCP harness auto-wakes the user's G3 Code pod on demand and runs parallel threads in separate **git worktrees** so they never clobber each other's files.
- **Desktop UI rules (locked 2026-12-26):** Preserved verbatim in root `AGENTS.md` (OS shell, no sidebars, no generic card grids, EvilCharts only, bespoke theme-unified app logos, 3 curated themes: Gaming, Sketchbook, Studio, with distinct theme-oriented widget UIs).
- **Decision #3 — Central API hosting (locked 2026-12-27):**
  - Run the stateless central API (`apps/api`) on the owner's laptop now.
  - Then run the same service on the Roushdy k3s cluster during testing.
  - When scaling, move the same container to a 24/7 online VPS (about $5–10/month).
- **Decision #4 — OpenCode fork (locked 2026-12-27):** Skip the OpenCode fork for v1. G3 Code and Devsist cover v1.
- **Decision #5 — Pooled AI subscriptions (locked 2026-12-27):**
  - Use pooled AI subscriptions, starting with Claude, Codex, and Grok Build for 10 testers.
  - Keep the same subscriptions as long as possible and scale gradually based on measured usage.
  - Antigravity may be added later.
  - No API credits at the start.
  - Later, DevSpace subscriptions will include a separate API quota backed by OpenRouter or a similar provider. Each user gets one or more DevSpace API keys, mainly for the apps they build, and can still use OpenRouter directly if they want.
  - **Current G3 Code state (verified 2026-12-27 against [`t3code` `devspace` `docs/devspace/README.md`](https://github.com/abdelrahmangasser555/t3code/blob/devspace/docs/devspace/README.md)):** pooled mode currently documents Claude and Codex (`DEVSPACE_DEFAULT_PROVIDER` is `claude` or `codex`; Claude uses `/anthropic/v1/messages` and Codex uses `/codex/v1/responses`). This monorepo's `apps/ai-proxy` also forwards Grok Build at `/grok/v1/chat/completions` and `/grok/v1/responses`. OpenRouter stays off unless `AI_PROXY_OPENROUTER=1`. Criteria: `docs/intensive-work/phase7-cluster-proxy.md`.
- **Database (locked 2026-12-27):**
  - Keep Neon for development.
  - Start production with self-hosted Postgres on the owner's cluster, to evaluate self-hosting and compare latency.
  - The app should have caching.
  - After the first few users, the owner may migrate production to Neon and continue scaling there.
  - Keep the code on standard Postgres, switched through `DATABASE_URL`.
  - Redis caching was suggested by an assistant and already appears in earlier architecture plans. If Redis is mentioned, treat it as a **proposal**, not a locked choice.
- **Licence (locked 2026-12-27):** The owner chose to decide later. Do **not** add a `LICENSE` file.

Final architecture sketch (being created by a separate process): [DevSpace Final Arch](https://evoked-prana-y86f.here.now/#sketch=devspace-final-arch).

### Remaining open items
- Open-source licence: decide later. Do not add a `LICENSE` file until the owner chooses one.
- Caching store: caching is required; Redis remains a proposal, not a locked choice.
- Grok Build in G3 Code pooled mode, and in `apps/ai-proxy`: still pending.

---

## 2. All Repositories & Active Branches / PRs

| Repository | Default / Target Branch | Current PR / branch | Status |
|---|---|---|---|
| `abdelrahmangasser555/devspace` | `main` (protected, required check: `lint-types-test`) | [PR #16](https://github.com/abdelrahmangasser555/devspace/pull/16) (`cursor/architecture-decisions-handoff-8dbc`) | [PR #14](https://github.com/abdelrahmangasser555/devspace/pull/14) is **merged into `main`** (`e7f10f7`): Devsist rename, distinct theme-oriented widget UIs (Gaming/Sketchbook/Studio), Sketchbook avatar contrast fix, `AGENTS.md` + `docs/HANDOFF.md`. [PR #15](https://github.com/abdelrahmangasser555/devspace/pull/15) is **merged into `main`** (`9dcf1a9`): `versioning` skill, changelog, release procedure, and the previous handoff refresh. [PR #16](https://github.com/abdelrahmangasser555/devspace/pull/16) records the 2026-12-27 architecture decisions. Do not merge it from this work. |
| `abdelrahmangasser555/t3code` | `devspace` | none open | [PR #1](https://github.com/abdelrahmangasser555/t3code/pull/1) is **merged into `devspace`** (`27e0f24`). Fork `main` stays synced with upstream `pingdotgg/t3code:main` at `e161081`. The overlay adds configurable `DEVSPACE_CODE_APP_NAME` (default `G3 Code`), pooled/personal modes, G3 Code MCP harness, git worktree parallel threads, and the fork's `sync` and `versioning` skills. Verified 2026-12-27: no open pull requests. |
| `abdelrahmangasser555/openbot` | `devspace` | none open | [PR #2](https://github.com/abdelrahmangasser555/openbot/pull/2) is **merged into `devspace`** (`8729a15`): **Devsist** branding, clean-stop status fix, dual remote/local mode, shared `/workspaces` editing, G3 Code MCP bridge, release manifest script. [PR #3](https://github.com/abdelrahmangasser555/openbot/pull/3) is **merged into `devspace`** (`ac0c2bf`): the fork's `sync` and `versioning` skills. Verified 2026-12-27: no open pull requests. |
| `abdelrahmangasser555/business` | `main` (private) | — | Business plan, pricing, cluster hardware rollout & architecture docs. A separate process is updating this private repo; do not edit it from this public repository. |
| Live Sketchbook site | — | `https://evoked-prana-y86f.here.now/` | Public architecture & product sketches. Final Arch sketch: [https://evoked-prana-y86f.here.now/#sketch=devspace-final-arch](https://evoked-prana-y86f.here.now/#sketch=devspace-final-arch) |

This is a snapshot from 2026-12-27, after verifying GitHub. Check GitHub again before starting work.

### Sync and versioning skills

| Repository | Skills |
|---|---|
| `abdelrahmangasser555/devspace` | [`versioning`](../.agents/skills/versioning/SKILL.md): platform SemVer, `CHANGELOG.md`, compatibility matrix, tags, and GitHub Releases. The existing [`sync-upstream-fork`](../.agents/skills/sync-upstream-fork/SKILL.md) skill describes the same sync from this repo's point of view. |
| `abdelrahmangasser555/t3code` (G3 Code) | [`sync`](https://github.com/abdelrahmangasser555/t3code/blob/devspace/.cursor/skills/sync/SKILL.md), [`versioning`](https://github.com/abdelrahmangasser555/t3code/blob/devspace/.cursor/skills/versioning/SKILL.md) |
| `abdelrahmangasser555/openbot` (Devsist) | [`sync`](https://github.com/abdelrahmangasser555/openbot/blob/devspace/.cursor/skills/sync/SKILL.md), [`versioning`](https://github.com/abdelrahmangasser555/openbot/blob/devspace/.cursor/skills/versioning/SKILL.md) |

DevSpace uses one platform version, currently **`0.1.0` (unpublished)**. The forks use upstream-anchored versions, currently **`0.1.18-devspace.1`** for G3 Code and **`0.96.5-devspace.2`** for Devsist. See [`CHANGELOG.md`](../CHANGELOG.md) and [`docs/releases/compatibility.json`](releases/compatibility.json).

---

## 3. Exact How-to-Run & Test Guide

### Prerequisites
- **Node 22**, **pnpm 10.15.0** (`corepack enable`; if `COREPACK_HOME` is read-only or shared, set `export COREPACK_HOME=/tmp/corepack`)
- **Go 1.22+** (for `apps/ai-proxy`)
- **Rust stable** (`rustc >= 1.92`) with `rustfmt` and `clippy`
- **PostgreSQL 16** (local or remote Neon)
- **Linux desktop libs** (for Tauri builds): `libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev pkg-config`
- **Windows:** run `pnpm setup:windows` once. `pnpm dev` then starts the stack without Bash or WSL. Desktop apps need the MSVC Build Tools and WebView2.

### Environment setup (`.env`)
```bash
cp .env.example .env
# Generate BETTER_AUTH_SECRET:
# openssl rand -base64 32
```
- **Local Postgres default:** `DATABASE_URL=postgres://devspace:devspace@127.0.0.1:5432/devspace`
- **Neon / remote Postgres:** put pooled URL in `DATABASE_URL` and direct URL in `DATABASE_URL_DIRECT` (use `sslmode=verify-full`).
- **Default local owner account:** `admin@devspace.local` / `change-me-admin` (`ADMIN_EMAIL` / `ADMIN_PASSWORD` in `.env`).
- **Optional demo data:** run `pnpm seed` to wipe users and reseed. Each run generates a new password per user (2FA off). Logins are printed and written to `.dev/local.json`. Starting the API with `DEVSPACE_SEED_DEMO=1` fills missing demo rows without wiping.

### Running the core stack (`devspace`)
```bash
pnpm install
pnpm migrate        # applies packages/db/migrations/*
pnpm create-admin   # creates initial owner from .env
pnpm dev            # tsx: API (3001), ai-proxy (8080), mock-cliproxy (8317),
                    # mcp-gateway (3200), cloud (3201), and all harnesses (3100-3108)
pnpm node:build     # esbuild dist/ for production start (`node dist/index.js`)
```

### Running OS Dev Box & Admin Desktop
- **Native Tauri dev mode (requires API running on 3001):**
  ```bash
  pnpm admin:dev      # Admin Desktop (Vite 1420 + Tauri shell)
  pnpm dev-box:dev    # OS Dev Box (Vite 1421 + Tauri shell)
  ```
- **Browser preview (working sign-in, no Tauri):**
  ```bash
  pnpm open            # stack + Dev Box http://127.0.0.1:1421 + Admin http://127.0.0.1:1420
  pnpm dev-box:web
  pnpm admin:web
  ```
  Sign in as `admin@devspace.local` / `change-me-admin`. The browser uses cookie `fetch` against the API. Native Tauri still keeps the session in Rust.

### Running G3 Code & Devsist in DevSpace mode
- **G3 Code (`abdelrahmangasser555/t3code`):**
  - Activate DevSpace overlay with `T3CODE_DEVSPACE=1` (or `G3CODE_DEVSPACE=1`).
  - Customize brand name anytime with `DEVSPACE_CODE_APP_NAME="G3 Code"`.
  - Supports pooled mode (proxied through `apps/ai-proxy`, locked provider settings) and personal local mode.
- **Devsist (`abdelrahmangasser555/openbot`):**
  - Activate DevSpace overlay with `OPENBOT_DEVSPACE=1`.
  - Connects to the G3 Code MCP server for single & parallel thread dispatch and mounts the shared `/workspaces` directory directly.

### Full CI verification (`lint-types-test`)
Before opening or updating any PR targeting `main`, run every check that `.github/workflows/ci.yml` runs:
```bash
pnpm lint                                      # workspace lint + check-deps + check-agent-docs + version check
pnpm typecheck                                 # TS typecheck + Go test + cargo fmt --check + cargo clippy
bash scripts/ci-areas.sh                       # all workspace & crate unit tests
HARNESS_CHECK_SKIP_LIVE=1 pnpm harness:check   # structural harness check
bash scripts/e2e.sh                            # end-to-end slice (requires stack running)
pnpm --filter @devspace/admin-desktop build && pnpm --filter @devspace/dev-box build
```

---

## 4. Current State (What Is Complete & Verified)

Roughly **50%+ of the v1 foundation** is built and verified:
- **Shared OS Desktop Shell (`packages/ui`):** Live animated inline-SVG backdrops, top status bar with telemetry popovers, bottom dock with separated **Devsist** companion pod, frameless full-desktop overlays, spatial spring expand/collapse (`motion/react`), procedural Web Audio haptics, and EvilCharts + ECharts telemetry.
- **3 Curated Themes + Distinct Theme-Oriented Widgets:**
  - **Gaming:** Sharp chamfered HUD frames, dark carbon grid, glowing corner ticks, tactical bezel headers with live pulse LEDs, 10-segment slanted power-cell bars, oscilloscope sparkline, armored launch pads, 5 accent palettes.
  - **Sketchbook:** Architectural notebook / index-card aesthetic — graph paper, ruled yellow sticky note, sage clipping, washi tape, handwritten Caveat/Patrick Hand typography, hatched ink bars, tilted stamp cards, high-contrast StatusRing avatars.
  - **Studio:** Swiss architectural minimalism — frosted matte dark glass, 1px hairline dividers, light-weight tabular numerals, 2px progress tracks, horizontal launcher tiles, crosshair stat grid.
  - Both desktop canvas widgets AND live scaled Widgets drawer previews render the active theme's distinct UI, with snap-to-grid drag, resize, and animated trash-can removal.
- **Real OS Explorer:** Backed by real API filesystem routes (`apps/api/src/routes/desktop.ts`), supporting navigation, editing, and preview.
- **RBAC, Identity & Admin Control:** Email/password + 2FA, region-scoped roles, User Management pods with live PowerBarMeter quota sliders, Device X-Ray telemetry, Logs, and Releases screens.
- **Go `ai-proxy` & MCP Gateway:** Working Go proxy with rate limits/usage tracking, Grok Build (`/grok/`), fair-share, custom MCP gateway (`apps/mcp-gateway`), and registered harnesses (`test-echo`, `admin-control`, `servers-ops`, `skills` on 3104, `brain` on 3105, `video` on 3106, `presentations` on 3107, `finance` on 3108, `documents` 3109, `diagrams` 3110, `data` 3111, `images` 3112, `audio` 3113).
- **Cluster storage (branch `intensive-work-07-cluster-proxy`):** One `@devspace/workspace` layout, kustomize overlays (laptop / Roushdy / VPS), doctor, simulated idle wake, `/ready`+`/metrics`, in-process LRU, usage-by-client indexes, and compiled Node production runtime (`node dist/index.js`, no tsx). Criteria: `docs/intensive-work/phase7-cluster-proxy.md`.
- **One-command K3s host (branch `intensive-work-14-k3s`, real apps on `intensive-work-14b-k3s-real`):** `pnpm deploy:k3s up` installs/uses K3s, applies the overlay, migrates (never seeds), and prints Ingress URLs. In-cluster Postgres or Neon. `pnpm dev:all` for local stack + UIs. Per-user G3 Code / Devsist use real fork images, HTTP+WebSocket proxy, and startup reconcile. Criteria: `docs/intensive-work/phase14-k3s.md`, `docs/intensive-work/phase14b-k3s-real.md`. Runbook: `docs/deploy/k3s.md`.
- **Shared skills library (backend only, branch `intensive-work-02-skills`):** Canonical per-user `/workspaces/.devspace/skills`, format conversion, catalogue/install/upload/admin-approval APIs, no marketplace UI. Criteria: `docs/intensive-work/phase2-skills.md`.
- **Shared MCP + skills marketplace backend (branch `intensive-work-15-marketplace`):** Catalogue, multi-account connections, OAuth PKCE, per-app MCP config, org skill publish, G3 Code ↔ Devsist gateway bridge. No UI, no fork changes. Criteria: `docs/intensive-work/phase15-marketplace.md`. Contract: `docs/integrations/app-contract.md`.
- **Personal brain (backend only, branch `intensive-work-03-brain`):** Per-user markdown knowledge base at `/workspaces/.devspace/brain`, rebuildable Postgres index (`060_brain.sql`), append-only daily logs, MCP tools, and one cluster-level digest CronJob. No styled UI. Criteria: `docs/intensive-work/phase3-brain.md`.
- **Studio harnesses (backend only, branch `intensive-work-04-harnesses`):** Video (FFmpeg JSON timeline), presentations (Marpit/pdf-lib/PptxGenJS), finance (cash-basis model + XLSX), shared on-demand jobs, Range streaming, Kata Job + deny-egress NetworkPolicy. Styled players on `intensive-work-04b-players`. OSS engines on `intensive-work-04c-oss-engines` (Marp Core/CLI, ExcelJS, IronCalc). Criteria: `docs/intensive-work/phase4-harnesses.md`, `phase4-players.md`, `phase4c-oss-engines.md`.
- **Merged Work (verified 2026-12-27):** DevSpace PR #14 and PR #15 are on `main` (`9dcf1a9`). G3 Code PR #1 is on `t3code` `devspace` (`27e0f24`). OpenBot PR #2 and PR #3 are on `openbot` `devspace` (`ac0c2bf`). t3code and openbot had no open pull requests at verification. DevSpace PR #16 records these architecture decisions and is not merged.
- **Versioning Process:** The `versioning` skill and `scripts/version.mjs` manage one synchronized platform version. Admin Releases accepts the forks' `<upstream>-devspace.<N>` versions. No platform or fork release has been published yet.
- **Both Forks Verified End-to-End:** Joint E2E test verified real **OS Dev Box + Devsist + G3 Code** sharing one workspace: Devsist edited `README.md` directly (immediately visible in Explorer) and dispatched 2 parallel coding threads to G3 Code in separate git worktrees, while G3 Code kept DevSpace pooled provider settings locked.

---

## 5. Ordered Pending Roadmap (Next Agent Steps)

Architecture decisions #3, #4, and #5, the production database start, and the licence deferral were locked on 2026-12-27. The remaining pull requests listed in earlier handoff snapshots are merged: [G3 Code PR #1](https://github.com/abdelrahmangasser555/t3code/pull/1), [OpenBot PR #3](https://github.com/abdelrahmangasser555/openbot/pull/3), and [DevSpace PR #15](https://github.com/abdelrahmangasser555/devspace/pull/15). A separate process is creating the [Final Arch sketch](https://evoked-prana-y86f.here.now/#sketch=devspace-final-arch) and updating the private business repo. Do not edit the business repo, the forks, or the sketchbook from this work.

Skills marketplace UI, brain UI, and studio players live on `intensive-work`. Studio OSS engines (Marp Core/CLI, ExcelJS, IronCalc) are on `intensive-work-04c-oss-engines`. Native G3 Code / Devsist **launcher API** (start/stop/status/handoff, idle stop, crash backoff, RWX `/workspaces` pod mounts) lives on `intensive-work-05-launcher`. Criteria: `docs/intensive-work/phase5-launcher.md`. Styled dock windows and Tauri `WebviewWindow` chrome are still pending:

1. **Native External Dock Launcher UI & Release Manifest Integration (`apps/dev-box` + `crates/dev-box-core`):**
   - Consume `listLauncherApps` / `startLauncherApp` / `subscribeLauncherApp` from `@devspace/api-client` so dock and Quick Launch (`g3-code`, `openbot`/Devsist) open managed native Tauri windows once `state = ready` (handoff ticket in `Authorization`, never in the URL).
   - Implement automatic `localhost` port forwarding for remote Kata pods.
   - Integrate Admin Releases version pinning and rollback manifests (`scripts/devspace/release.ts` outputs) and `docs/releases/compatibility.json`.
   - Unify the `t3code` and `g3-code` release identifiers between `apps/api/src/routes/admin-releases.ts` and `apps/api/src/routes/desktop.ts`, and replace the development `:devspace` image tags with pinned digests.
   - Optionally automate GitHub Release creation with a tag-triggered workflow that runs `lint-types-test`. Pushing workflow files requires GitHub `workflow` permission; releases are currently created with the manual procedure in the `versioning` skill.
2. **Cluster Storage & Workspace Alignment (`deploy/cluster` + `apps/api` + `apps/dev-box`):**
   - Canonical layout, doctor, kustomize overlays, PVC quotas, snapshot CronJobs, and simulated wake are on `intensive-work-07-cluster-proxy`. Remaining: apply overlays on the owner's cluster, pin image digests, and add Explorer auto-refresh / file-watch so edits by Devsist or G3 Code appear without manual refresh.
   - Standardize remaining workspace root env naming across the two forks (`DEVSPACE_WORKSPACE_ROOT` vs `DEVSPACE_WORKSPACES_DIR`) — listed in the phase 5 fork-change list. Dev Box usage/quota screens still need to call `GET /v1/usage` and `GET /v1/workspace` (no UI in this branch).
3. **Real MCP Harnesses & Cloud Component (`apps/mcp-gateway`, `apps/cloud`, `harnesses/`):**
   - Implement remote wake-on-demand G3 Code MCP gateway endpoints (`/v1/devbox/apps/g3-code/mcp` and `/wake`).
   - Build real Google Drive and GitHub MCP harnesses with OAuth token storage via `/v1/connections`.
   - Complete the `apps/cloud` user files and default cloud MCP tools.
4. **Native Tauri Packaging, Profiling & Cross-Platform Discovery:**
   - Platform manifests, Windows/Linux bundles, updater, `devspace://`, and container images are on `intensive-work-06-packaging`. See `docs/intensive-work/phase6-packaging.md`.
   - Remaining: profile packaged idle RSS on a machine with a display; macOS notarisation; replace development signing public keys with production CI secrets; add macOS and Windows process discovery in Devsist's local launcher.
5. **Hardware Cluster Rollout & Stress Testing:**
   - One-command K3s path is on `intensive-work`: `sudo bash deploy/k3s/install-k3s.sh` then `pnpm deploy:k3s up`. Runbook: `docs/deploy/k3s.md`. Criteria: `docs/intensive-work/phase14-k3s.md` and `phase14b-k3s-real.md`. In-cluster G3 Code / Devsist launch uses real fork images (per-user Deployment 0↔1), WebSocket proxy, and API restart reconcile. Remaining on owner hardware: Kata + Longhorn on Roushdy, and a real CLIProxyAPI.
   - Deploy and stress-test full stack (K3s + Kata + Longhorn RWX + API + `ai-proxy` + user pods) on owner's spare Ubuntu laptop (16 GB RAM, 500 GB SSD).
   - Scale to 2-PC cluster (verify Longhorn replication & failover), then 5-PC Roushdy cluster for the initial 10 testers.
   - Host the stateless central API on the owner's laptop first, then on the Roushdy k3s cluster during testing, then move the same container to a 24/7 VPS when scaling.
   - Start production Postgres self-hosted on the owner's cluster, with caching. Keep Neon for development. After the first few users, production may move to Neon. Redis is a proposed cache, not a locked choice.
