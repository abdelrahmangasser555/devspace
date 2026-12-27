# DevSpace — Agent Handoff & Operations Guide

> **Last updated:** 2026-12-27  
> **Purpose:** Single turnkey reference for any coding agent picking up DevSpace. Covers product naming, locked vs. open architecture decisions, every repository and active branch/PR, exact run/test commands, what is already verified, and the ordered pending roadmap.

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

### Open decisions still to lock with the owner
- **Decision #3 — Central API + Postgres hosting:** Proposed v1 = run `apps/api` as a stateless k3s pod on the test laptop / Roushdy cluster first (with Neon for dev, swappable via `DATABASE_URL`), then move the exact same container to a small ~$5–10/mo VPS when scaling or adding a second region. Needs final owner lock.
- **Decision #4 — `opencode` fork:** Confirm skipping the `opencode` fork for v1 (G3 Code + Devsist cover v1).
- **Decision #5 — Staged AI subscription & pooling plan:** Starting small for 5–10 testers, then scaling pooled accounts.
- **Production DB choice & open-source license:** Still TBD by owner (do **not** add a `LICENSE` file until the owner chooses one).

---

## 2. All Repositories & Active Branches / PRs

| Repository | Default / Target Branch | Active Work Branch / PR | Status |
|---|---|---|---|
| `abdelrahmangasser555/devspace` | `main` (protected, required check: `lint-types-test`) | `feat/versioning-skill-and-handoff-refresh` | [PR #14](https://github.com/abdelrahmangasser555/devspace/pull/14) is **merged into `main`** (`e7f10f7`): Devsist rename, distinct theme-oriented widget UIs (Gaming/Sketchbook/Studio), Sketchbook avatar contrast fix, `AGENTS.md` + `docs/HANDOFF.md`. The versioning branch adds the `versioning` skill, changelog, release procedure, and this handoff refresh. |
| `abdelrahmangasser555/t3code` | `devspace` | [PR #1](https://github.com/abdelrahmangasser555/t3code/pull/1) (`feat/devspace-g3code-overlay`) | **Open into `devspace`.** Fork `main` and `devspace` are synced with upstream `pingdotgg/t3code:main` at `e161081`. Adds the minimal DevSpace overlay, configurable `DEVSPACE_CODE_APP_NAME` (default `G3 Code`), pooled/personal modes, G3 Code MCP harness, git worktree parallel threads, and the fork's `sync` and `versioning` skills. |
| `abdelrahmangasser555/openbot` | `devspace` | [PR #3](https://github.com/abdelrahmangasser555/openbot/pull/3) (`feat/devspace-sync-versioning-skills`) | [PR #2](https://github.com/abdelrahmangasser555/openbot/pull/2) is **merged into `devspace`** (`8729a15`), building on PR #1: **Devsist** branding, clean-stop status fix, dual remote/local mode, shared `/workspaces` editing, G3 Code MCP bridge, release manifest script. The new branch adds the fork's `sync` and `versioning` skills. |
| `abdelrahmangasser555/business` | `main` (private) | — | Business plan, pricing, cluster hardware rollout & architecture docs |
| Live Sketchbook site | — | `https://evoked-prana-y86f.here.now/` | Public architecture & product sketches |

This is a snapshot from 2026-12-27. Check GitHub for the current state of each pull request before starting work.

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
- **Optional demo data:** run `pnpm seed`, or set `DEVSPACE_SEED_DEMO=1` when starting the API, to seed demo users, telemetry, logs, and releases. Demo users use password `devspace-demo` unless `DEVSPACE_DEMO_PASSWORD` is set.

### Running the core stack (`devspace`)
```bash
pnpm install
pnpm migrate        # applies packages/db/migrations/*
pnpm create-admin   # creates initial owner from .env
pnpm dev            # starts API (3001), ai-proxy (8080), mock-cliproxy (8317),
                    # mcp-gateway (3200), cloud (3201), and all harnesses (3100-3102)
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
- **Go `ai-proxy` & MCP Gateway:** Working Go proxy with rate limits/usage tracking, custom MCP gateway (`apps/mcp-gateway`), and 3 registered harnesses (`test-echo`, `admin-control`, `servers-ops`).
- **Merged Work:** DevSpace PR #14 is on `main`, and OpenBot PR #2 is on `openbot` `devspace`. G3 Code is synced to upstream `e161081`, but its overlay remains in open t3code PR #1 until the owner merges it.
- **Versioning Process:** The `versioning` skill and `scripts/version.mjs` manage one synchronized platform version. Admin Releases accepts the forks' `<upstream>-devspace.<N>` versions. No platform or fork release has been published yet.
- **Both Forks Verified End-to-End:** Joint E2E test verified real **OS Dev Box + Devsist + G3 Code** sharing one workspace: Devsist edited `README.md` directly (immediately visible in Explorer) and dispatched 2 parallel coding threads to G3 Code in separate git worktrees, while G3 Code kept DevSpace pooled provider settings locked.

---

## 5. Ordered Pending Roadmap (Next Agent Steps)

Before starting the roadmap, finish merging the remaining pull requests in this order:

1. [G3 Code PR #1](https://github.com/abdelrahmangasser555/t3code/pull/1) into `t3code` `devspace`.
2. [OpenBot PR #3](https://github.com/abdelrahmangasser555/openbot/pull/3) into `openbot` `devspace`.
3. The DevSpace `feat/versioning-skill-and-handoff-refresh` pull request into `devspace` `main`.

Then lock architecture decisions #3, #4, and #5 with the owner and create the Final Arch sketch, updating the business docs and sketches with each decision.

Execute the following after those steps:

1. **Native External Dock Launcher & Release Manifest Integration (`apps/dev-box` + `crates/dev-box-core`):**
   - Wire OS Dev Box's dock & Quick Launch buttons (`g3-code`, `openbot`/Devsist) to spawn G3 Code and Devsist in separate managed native Tauri windows.
   - Implement automatic `localhost` port forwarding for remote Kata pods.
   - Integrate Admin Releases version pinning and rollback manifests (`scripts/devspace/release.ts` outputs) and `docs/releases/compatibility.json`.
   - Unify the `t3code` and `g3-code` release identifiers between `apps/api/src/routes/admin-releases.ts` and `apps/api/src/routes/desktop.ts`, and replace the development `:devspace` image tags with pinned digests.
   - Optionally automate GitHub Release creation with a tag-triggered workflow that runs `lint-types-test`. Pushing workflow files requires GitHub `workflow` permission; releases are currently created with the manual procedure in the `versioning` skill.
2. **Cluster Storage & Workspace Alignment (`deploy/cluster` + `apps/api` + `apps/dev-box`):**
   - Update pod templates and Longhorn manifests in `deploy/cluster/` to provision `ReadWriteMany` (`RWX`) `/workspaces` volumes shared between Devsist and G3 Code Kata VMs.
   - Standardize workspace root env variable naming across all three repos (`DEVSPACE_WORKSPACE_ROOT` vs `DEVSPACE_WORKSPACES_DIR`).
   - Add Explorer auto-refresh / file-watch so edits by Devsist or G3 Code appear without manual refresh.
3. **Real MCP Harnesses & Cloud Component (`apps/mcp-gateway`, `apps/cloud`, `harnesses/`):**
   - Implement remote wake-on-demand G3 Code MCP gateway endpoints (`/v1/devbox/apps/g3-code/mcp` and `/wake`).
   - Build real Google Drive and GitHub MCP harnesses with OAuth token storage via `/v1/connections`.
   - Complete the `apps/cloud` user files and default cloud MCP tools.
4. **Native Tauri Packaging, Profiling & Cross-Platform Discovery:**
   - Run full native Tauri builds on Linux/macOS/Windows and profile real CPU/RAM usage (especially live SVG backdrops and ECharts).
   - Add macOS and Windows process discovery in Devsist's local launcher.
5. **Hardware Cluster Rollout & Stress Testing:**
   - Deploy and stress-test full stack (K3s + Kata + Longhorn RWX + API + `ai-proxy` + user pods) on owner's spare Ubuntu laptop (16 GB RAM, 500 GB SSD).
   - Scale to 2-PC cluster (verify Longhorn replication & failover), then 5-PC Roushdy cluster for initial 5–10 testers.
