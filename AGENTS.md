# DevSpace

DevSpace is a self-hosted devbox. Each user gets a remote box on our Linux PCs. **G3 Code** (`t3code` fork, configurable via `DEVSPACE_CODE_APP_NAME`) and **Devsist** (`openbot` fork) run in their own on-demand Kata Container pods (or locally on personal subscriptions). AI traffic goes through `apps/ai-proxy`. Users have one identity in every region. Our tools are harnesses: each one is an MCP server connected to Devsist and the coding CLIs.

> **New agent starting here?** Read `docs/HANDOFF.md` first for the complete product naming, locked vs. open architecture decisions, active repos/PRs, exact run/test commands, current state, and ordered pending roadmap.

Read the nested `AGENTS.md` in the area you are changing. Later dated notes in `docs/architecture.md` override earlier text. Parallel work after this frame is described in `docs/parallel-work.md`.

DevSpace is open source. The license will be decided later by the owner; do not add a license file until then.

## Keep this guide current

When a change alters architecture, structure, commands, contracts, or conventions, update the affected `AGENTS.md` files and `docs/decisions.md` in the same pull request. Area work after the frame should prefer the area docs listed below, so this map rarely needs an edit.

When you notice a procedure that will be repeated, create or improve a skill under `.agents/skills/` and list it below. If a skill is wrong, correct it immediately.

Cursor, Claude Code, and Codex all read this file. Skills live only in `.agents/skills/`. Claude Code also needs the links in `.claude/skills/`. The `versioning` skill also has a link in `.cursor/skills/`. Do not copy skill text into a second tree.

## Map

<!-- repo-map -->
- `apps/api` — sign-in, users, roles, permissions, tokens, admin control, servers, analytics, connections, harness token checks
- `apps/ai-proxy` — Go AI traffic, limits, usage
- `apps/admin-desktop` — Tauri 2 admin shell
- `packages/admin-core` — UI-free admin control logic
- `crates/admin-core` — UI-free admin control crate for desktop and later mobile
- `apps/dev-box` — Tauri 2 dev-box shell
- `crates/dev-box-core` — UI-free dev-box API client, session, tokens, and usage
- `apps/mcp-gateway` — one MCP address for harnesses, the cloud app, marketplace connections, and G3 Code ↔ Devsist bridges
- `apps/cloud` — user files and default cloud MCP tools
- `packages/contracts` — shared types and platform version
- `packages/api-client` — typed API client with a pluggable transport
- `packages/dashboard-core` — UI-free sign-in, permissions, and session state
- `packages/ui` — shared shell UI
- `packages/db` — Postgres schema and migrations
- `packages/workspace` — canonical `/workspaces` layout, doctor, and simulated idle wake
- `packages/mcp-kit` — MCP auth through the API, registry, generated client configs, harness HTTP server
- `packages/mcp-marketplace` — shared MCP catalogue, PKCE, envelope encryption, stdio sandbox, app MCP configs
- `packages/skills-kit` — canonical skill format, conversion, zip safety, workspace adapters, curated catalogue
- `packages/brain-kit` — personal-brain layout, append-only daily logs, adapters, digest markdown, link checker
- `packages/studio-kit` — video timelines, presentation decks, finance models, zip guards, and the on-demand render worker CLI
- `packages/release` — platform release manifest schema, Ed25519 sign/verify, Tauri updater payload
- `harnesses` — registry, template, and harness servers
- `harnesses/registry.json` — the one place harnesses are registered
- `harnesses/_template` — generator source
- `harnesses/test-echo` — working example harness (port 3100)
- `harnesses/admin-control` — MCP tools for admin control APIs (port 3101)
- `harnesses/servers-ops` — MCP tools for server health, logs, and analytics (port 3102)
- `harnesses/skills` — MCP tools for the shared skills library and marketplace (port 3104)
- `harnesses/brain` — MCP tools for the per-user personal brain (port 3105)
- `harnesses/video` — MCP tools for FFmpeg timelines and on-demand video renders (port 3106)
- `harnesses/presentations` — MCP tools for Marp Core HTML, PDF, and PPTX decks (port 3107)
- `harnesses/finance` — MCP tools for cash-basis models, scenarios, and XLSX export (port 3108)
- `harnesses/documents` — MCP tools for Markdown/JSON to PDF/DOCX/HTML and PDF ops (port 3109)
- `harnesses/diagrams` — MCP tools for Mermaid diagrams (optional D2) (port 3110)
- `harnesses/data` — MCP tools for DuckDB queries over workspace CSV/XLSX/Parquet/JSON (port 3111)
- `harnesses/images` — MCP tools for sharp resize/crop/convert/watermark (port 3112)
- `harnesses/audio` — MCP tools for FFmpeg audio edit, waveform peaks, and optional whisper.cpp (port 3113)
- `crates/desktop-session` — shared desktop keychain, API address, and API calls
- `crates/node-agent` — Linux node agent for metrics, heartbeats, and logs
- `crates/installer` — SSH installer for K3s, Kata, and Longhorn
- `deploy` — local mock and cluster files
- `deploy/cluster` — K3s, Kata, Longhorn V1, kustomize overlays (`laptop`, `roushdy-cluster`, `vps`), and on-demand Devsist (openbot) and G3 Code (t3code) pods
- `deploy/k3s` — one-command K3s install, control-plane overlays, Postgres/PgBouncer, Ingress, migrate Job, GHCR image entry, API launcher ServiceAccount/Role
- `scripts` — local start, checks, harness commands (`scripts/dev.mjs` on every OS, `scripts/dev.sh` on Linux)
- `scripts/windows` — one-time Windows toolchain, WebView2, and local Postgres setup
- `docs` — handoff (`docs/HANDOFF.md`), roadmap, decisions, architecture, parallel work
- `docs/integrations/app-contract.md` — G3 Code and Devsist MCP/skills contract (forks consume this; this repo does not vendor them)
- `docs/intensive-work` — intensive-work phase criteria and measured results
- `docs/areas` — one docs and decisions folder per later area
- `docs/parallel-work.md` — four later branches, ownership, merge order
- `.agents/skills` — repo skills
<!-- /repo-map -->

T3 Code and OpenBot stay in their own fork repositories with their own history. This repo documents the contracts, versions, and environment variables. Do not vendor, copy, or fork them here. The forks are public: no secrets or private DevSpace details go into them. In each fork, `main` is an exact mirror of the original project and only fast-forwards to it. DevSpace changes live on `devspace`.

## Current state (2026-12-25)

Everything below is on `main` or in the single combined pull request that lands it on `main`:

| Part | Came from | What it adds |
|---|---|---|
| Codebase frame | PR #4 / #9 | Monorepo layout, harness registry, dashboard shells |
| Identity and permissions | PR #2 | Sign-in, 2FA, roles, region-scoped permissions, tokens |
| Dev-box desktop | PR #8 | `apps/dev-box` shell and UI-free `crates/dev-box-core` |
| Admin control | PR #7 | `apps/api/src/routes/admin-*`, `packages/admin-core`, `crates/admin-core`, `harnesses/admin-control` |
| Servers, node agent, installer, cluster | PR #6 | Servers APIs, analytics, `crates/node-agent`, `crates/installer`, `deploy/cluster`, `harnesses/servers-ops` |
| Connections, MCP gateway, cloud | PR #5 | `/v1/connections`, `apps/mcp-gateway`, `apps/cloud`, API token checks for harnesses |

Current state (2026-12-27): Shared OS desktop shell (`packages/ui`), 3 curated themes (Gaming, Sketchbook, Studio) with distinct theme-oriented widget UIs, real API-backed Explorer, RBAC & User Management, Device X-Ray, Go `ai-proxy`, and both forks (G3 Code + Devsist) are built and jointly E2E verified. See `docs/HANDOFF.md` for the full status and ordered pending roadmap.

- DevSpace [PR #14](https://github.com/abdelrahmangasser555/devspace/pull/14) (Devsist rename, theme-oriented widgets, agent handoff) is merged into `main` (`e7f10f7`).
- DevSpace [PR #15](https://github.com/abdelrahmangasser555/devspace/pull/15) (versioning skill, changelog, release procedure) is merged into `main` (`9dcf1a9`).
- OpenBot [PR #2](https://github.com/abdelrahmangasser555/openbot/pull/2) is merged into `openbot` `devspace` (`8729a15`). [OpenBot PR #3](https://github.com/abdelrahmangasser555/openbot/pull/3) (sync and versioning skills) is merged into `openbot` `devspace` (`ac0c2bf`).
- The G3 Code fork is synced with upstream `pingdotgg/t3code:main` at `e161081`. [G3 Code PR #1](https://github.com/abdelrahmangasser555/t3code/pull/1) is merged into `t3code` `devspace` (`27e0f24`).
- DevSpace is at development version `0.1.0`; no platform release has been published.
- Architecture decisions #3, #4, and #5, the production database start, and the licence deferral were locked on 2026-12-27. See `docs/HANDOFF.md`. Release manifests and packaging are on `intensive-work-06-packaging`.

`main` is protected: a branch must be up to date with `main` and pass the `lint-types-test` check before it can merge, and force pushes and deletion are blocked.

## Run it locally

Requirements: Node 22, pnpm 10 (`corepack enable`), Go 1.22+, a current stable Rust toolchain with `rustfmt` and `clippy` (Tauri dependencies need rustc 1.92 or newer), and Postgres 16. On Linux the desktop apps also need `libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev pkg-config`. On Windows run `pnpm setup:windows` once; it installs Go, Rust, Visual Studio C++ Build Tools, WebView2, and a local Postgres under `%LOCALAPPDATA%\DevSpace`. `pnpm dev` uses Node and does not need Bash or WSL.

1. Environment:

   ```bash
   cp .env.example .env
   # set BETTER_AUTH_SECRET to: openssl rand -base64 32
   ```

   Local Postgres defaults are in `.env.example` (`postgres://devspace:devspace@127.0.0.1:5432/devspace`). For Neon or another remote Postgres, put the pooled address in `DATABASE_URL` and the direct address in `DATABASE_URL_DIRECT`.

2. Install, migrate, and create the first admin (the first admin becomes the owner):

   ```bash
   pnpm install
   pnpm migrate        # applies 001-005, 010-016, 020-024, 030-031, 040, 050, 060, 070
   pnpm create-admin   # uses ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME from .env
   pnpm seed           # optional demo users, servers, logs, quotas, releases, and curated skills
   ```

3. Start the whole local stack with `pnpm dev`. On Windows this uses `scripts/dev.mjs` and does not need Bash. It writes `.env` if missing, checks local Postgres, migrates, creates the admin, generates MCP configs, and starts:

   `pnpm dev` uses tsx. Production `start` is compiled JS (`node dist/index.js` with V8 heap caps); run `pnpm node:build` first.

   | Service | Address | Start alone |
   |---|---|---|
   | API | http://127.0.0.1:3001 | `pnpm --filter @devspace/api start` |
   | AI proxy | http://127.0.0.1:8080 | `cd apps/ai-proxy && go run ./cmd/ai-proxy` |
   | Mock CLIProxyAPI | http://127.0.0.1:8317 | `pnpm --filter @devspace/mock-cliproxy start` |
   | MCP gateway | http://127.0.0.1:3200/mcp | `pnpm --filter @devspace/mcp-gateway start` |
   | Cloud app MCP | http://127.0.0.1:3201/mcp | `pnpm --filter @devspace/cloud start` |
   | test-echo harness | http://127.0.0.1:3100/mcp | `pnpm --filter @devspace/harness-test-echo start` |
   | admin-control harness | http://127.0.0.1:3101/mcp | `pnpm --filter @devspace/harness-admin-control start` |
   | servers-ops harness | http://127.0.0.1:3102/mcp | `pnpm --filter @devspace/harness-servers-ops start` |
   | skills harness | http://127.0.0.1:3104/mcp | `pnpm --filter @devspace/harness-skills start` |
   | brain harness | http://127.0.0.1:3105/mcp | `pnpm --filter @devspace/harness-brain start` |
   | video harness | http://127.0.0.1:3106/mcp | `pnpm --filter @devspace/harness-video start` |
   | presentations harness | http://127.0.0.1:3107/mcp | `pnpm --filter @devspace/harness-presentations start` |
   | finance harness | http://127.0.0.1:3108/mcp | `pnpm --filter @devspace/harness-finance start` |
   | documents harness | http://127.0.0.1:3109/mcp | `pnpm --filter @devspace/harness-documents start` |
   | diagrams harness | http://127.0.0.1:3110/mcp | `pnpm --filter @devspace/harness-diagrams start` |
   | data harness | http://127.0.0.1:3111/mcp | `pnpm --filter @devspace/harness-data start` |
   | images harness | http://127.0.0.1:3112/mcp | `pnpm --filter @devspace/harness-images start` |
   | audio harness | http://127.0.0.1:3113/mcp | `pnpm --filter @devspace/harness-audio start` |

   `pnpm dev` also starts every registered harness. Logs go to `tmp/logs/`. `bash scripts/start-harnesses.sh` starts only the harnesses.

4. Desktop apps (need the API running):

   ```bash
   pnpm open           # API stack + browser Dev Box on 1421 and Admin on 1420
   pnpm admin:web      # Admin in the browser, Vite on 1420
   pnpm dev-box:web    # Dev Box in the browser, Vite on 1421
   pnpm admin:dev      # native Admin Tauri
   pnpm dev-box:dev    # native Dev Box Tauri
   ```

   Sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD` from `.env` (defaults `admin@devspace.local` / `change-me-admin`). Open **http://127.0.0.1:1421** for a working OS desktop without Tauri. The native apps still keep the session cookie in Rust.

5. Try the MCP side. Create a DevSpace token for a signed-in user with `POST /v1/tokens`, export it as `DEVSPACE_TOKEN`, then:

   ```bash
   pnpm mcp:config       # writes tmp/mcp-config/{claude-code.json,codex.toml,cursor.json,openbot.json} pointing at the gateway
   pnpm harness:connect  # connects the way the main agent would
   curl -s http://127.0.0.1:3200/mcp -H "Authorization: Bearer $DEVSPACE_TOKEN" \
     -H 'content-type: application/json' \
     -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
   ```

   Users store MCP connections once with `POST /v1/connections` (session cookie). The gateway then shows them to every client. See `docs/cli-mcp.md`.

6. Check everything the way CI does:

   ```bash
   pnpm lint
   pnpm typecheck
   pnpm test
   HARNESS_CHECK_SKIP_LIVE=1 pnpm harness:check
   node scripts/check-deps.mjs
   ```

   The dev-box live Rust test (`crates/dev-box-core/tests/live.rs`) runs only when something answers on `127.0.0.1:3001`; if an unrelated API is on that port it can fail locally.

### Ports

API 3001, AI proxy 8080, mock CLIProxyAPI 8317, test-echo 3100, admin-control 3101, servers-ops 3102, skills 3104, brain 3105, video 3106, presentations 3107, finance 3108, documents 3109, diagrams 3110, data 3111, images 3112, audio 3113, MCP gateway 3200, cloud 3201, admin desktop Vite 1420, dev-box Vite 1421.

### Secrets and environment

- `CONNECTIONS_ENCRYPTION_KEY` encrypts stored connection secrets. `GATEWAY_INTERNAL_SECRET` lets only the gateway load them. In development they fall back to local defaults; when `NODE_ENV=production` the API and the gateway refuse to start without them.
- `ALLOW_PRIVATE_MCP_URLS=true` lets connection URLs point at loopback or private addresses. It exists only for local unit tests. Never set it in production.
- Harnesses need `API_URL` (default `http://127.0.0.1:3001`) and never `DATABASE_URL`.
- `DEVSPACE_UPDATER_ENDPOINT` is the Tauri updater URL. It **must be HTTPS** (GitHub Releases, or a self-signed cert from the local CA on a Roushdy LAN). An `http://` value disables the updater with a log line; the app does not crash.

## Where new code goes

- HTTP API, sessions, permissions: `apps/api`, in the area route file named by `docs/parallel-work.md`. Devbox-control routes are `apps/api/src/routes/admin-*.ts`. Servers work also uses `src/routes/servers-*.ts` and `src/routes/analytics-*.ts`, registered from `src/routes/servers.ts`. Connections routes are `src/routes/connections-crud.ts`, `src/routes/connections-internal.ts`, and `src/routes/harness-token.ts`. G3 Code / Devsist launcher routes are `src/routes/launcher.ts`.
- AI streaming and allowances: `apps/ai-proxy`
- Admin screens: `apps/admin-desktop`, after the owner approves the design
- Dev-box screens: `apps/dev-box`, after the owner approves the design
- MCP aggregation: `apps/mcp-gateway`. User files and cloud tools: `apps/cloud`.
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
- Canonical workspace paths: `packages/workspace`
- If unsure, add a decision in the area decisions file rather than putting the code in an app that already has another job

## Migrations

| Range | Area | Files now |
|---|---|---|
| 001-005 | Base: init, identity, 2FA, usage, rate limits | 001-005 |
| 010-016 | Admin / devbox control | 010-016 |
| 020-024 | Servers, node agent, analytics | 020-024 |
| 030-031 | Connections and cloud files | 030-031 |
| 040-049 | Desktop OS | 040 |
| 050-059 | Skills library and marketplace | 050 |
| 060-069 | Personal brain | 060 |
| 070-079 | Studio (video, presentations, finance) | 070 |
| 080-089 | Native G3 Code / Devsist launcher | 080 |
| 090-099 | Platform release manifests; cluster workspace volumes, usage client labels, hot-path indexes | 090-091 |
| 100-109 | Shared MCP / skills marketplace | 100-101 |

Never edit an applied migration. Add a new file in your area's range. See `packages/db/migrations/README.md`.

## Dependency rules

- Apps never import from each other.
- Dashboards reach data only through `@devspace/api-client`, except the dev-box shell, which renders `crates/dev-box-core`.
- Dashboard UI renders state from `@devspace/dashboard-core`. That package has no DOM, React DOM, or Tauri imports. The dev-box shell renders the snapshot from `crates/dev-box-core`.
- The API client takes a pluggable transport. Desktop apps pass the Tauri transport. A later mobile app can pass its own.
- Only backend services touch the database: `apps/api`, `apps/cloud`, and `packages/db`. Harnesses check tokens through `apps/api` and do not hold `DATABASE_URL`.
- Adding or updating a harness must not require changing any app.
- `pnpm lint` enforces these rules.

## How the parts talk

- Dashboards sign in to `apps/api` with the existing email/password and 2FA flow. The API sets an HttpOnly session cookie.
- Both desktop apps keep the cookie in Rust and the OS keychain through `crates/desktop-session`. Admin uses service `devspace-admin`. Dev-box uses service `devspace-dev-box`. The webview never sees the cookie.
- Dev-box sign-in, 2FA, tokens, and usage meters run in `crates/dev-box-core`. The React shell only renders that snapshot.
- Changing the API address clears the stored session, and a cookie is sent only to the address that issued it.
- The API CORS list does not include the Tauri origin, so the desktop apps must not call the API from the webview.
- CLIs, the AI proxy, harnesses, the gateway, and the cloud app use a DevSpace bearer token. Only the hash is stored.
- Harnesses, the gateway, and the cloud app check that token through `POST /internal/harness/token` or the gateway session route (`POST /internal/gateway/session`) on `apps/api`.
- `POST /internal/harness/token` accepts an optional JSON body `{ "requireDevbox": false }`. The default is `true`, so user-facing harnesses require the caller's `devboxEnabled`. `harnesses/admin-control` passes `requireDevbox: false` through `requireDevspaceAuth(req, res, { requireDevbox: false })`, so admins whose own devbox is off can still use it; the API still checks admin permissions on every admin route.
- `pnpm mcp:config` writes Claude Code, Codex, Cursor, and OpenBot configs that point at the MCP gateway. The gateway reads `harnesses/registry.json`, adds the cloud app, and adds the connections stored for that user. Tool names are prefixed (`harness:<id>:`, `cloud:cloud:`, `conn:<id>:`).
- Internal harnesses and the cloud app receive the caller's DevSpace token. Third-party MCP servers receive only the credential stored on that connection.
- Node agents post heartbeats, metrics, and logs to `/v1/nodes/:id/*` with the per-server node token.

## Harness releases

Every harness change is a release. Bump the version in the harness `manifest.json` and `package.json`, add `releases/<version>.md`, and record the version in `harnesses/registry.json`. The previous version stays in git and in `releases/` so the admin rollback screen can restore it. `pnpm harness:check` verifies this. See `.agents/skills/update-harness/SKILL.md`.

## Platform versions and releases

Use `.agents/skills/versioning/SKILL.md` for platform versions and releases. Add notable changes to `[Unreleased]` in `CHANGELOG.md` in the same pull request. Bump all platform files together with `pnpm version:bump` only when preparing a release; `pnpm version:check` verifies consistency and runs as part of `pnpm lint`. Record compatible G3 Code and Devsist releases in `docs/releases/compatibility.json`.

## Desktop UI rules (owner, locked 2026-12-26)

These rules apply to both desktop apps: the dev-box (`apps/dev-box`) and the admin desktop (`apps/admin-desktop`). They are locked by the owner. Follow them in every UI change. If a request conflicts with them, ask the owner before building.

**Process**
- **Mockups first.** Before building any new dashboard UI, generate images of the proposed design and get the owner's approval. Iterate on the mockups until the owner approves. Until then, keep the current functional shells and stubs.
- **Architecture first.** Pass the graphics and animation architecture (rendering approach, libraries, performance plan) by the owner before implementing it.
- **Shared shell.** Build the desktop shell once in `packages/ui` and share it between both apps: background engine, themes, top status bar, bottom dock, and window/spatial transitions. Each app registers its own dock apps and status-bar indicators.

**1. An operating system, not a sidebar dashboard**
- No sidebars and no sidebar-style dashboard layouts.
- Both apps must feel like booting into a new operating system: a desktop with a persistent live animated background, a top status bar, and a bottom dock.
- The background stays visible and alive underneath everything. Built-in apps and drill-downs render over it, never on an opaque page that hides it.
- Everything is customizable and configurable by the user (background scene, theme, layout preferences, widgets).

**2. Live animated SVG backgrounds**
- The background is a moving graphic built from vector art, not a static or moving picture/wallpaper.
- Build 2–3 launch scenes only. Owner's example: a clean matte black field with small stray red break-lines and two modern turbo fans spinning in the center.
- Use pure inline SVG with GPU-composited CSS/WAAPI animations (`transform`, `opacity`). An animation library is allowed only if needed and approved in the architecture step.
- No heavy WebGL or canvas engines unless the owner explicitly approves them.
- Lightweight and performant: animate only composited properties, avoid layout/paint thrash, and pause animations when the window is hidden, minimized, or unfocused, and when the user prefers reduced motion.
- Scenes are theme-reactive: their colors and accents come from the active theme's CSS variables.
- Look: cool, luxurious, clean, and never AI slop.

**3. No card-oriented layouts**
- Never build generic grids of cards that pair an icon with some text. The owner considers this AI-generated slop.
- Use clean OS surfaces, crisp tabular or HUD-style panes, strong typographic hierarchy, and real whitespace.

**4. Charts: EvilCharts only**
- All charts use [EvilCharts](https://evilcharts.com/): shadcn/ui + Recharts for lightweight dev-box widgets, and Apache ECharts for dense live admin telemetry.

**5. Icons and app logos**
- Do not scatter generic Lucide or other stock icons everywhere. Use an icon only where it is needed and meaningful.
- Dock apps get bespoke app logos, not generic icons. Craft them one by one as SVG logos with the owner.
- Action buttons that need an icon use [Animate UI](https://animate-ui.com) icons (or an equivalent library) that animate on hover, with clean Discord-like micro-motion.

**6. Curated theming (4–5 themes total)**
- Ship 4–5 deeply crafted themes, never dozens or thousands.
- Themes are `data-theme` token sets. Switching a theme cohesively updates colors, surface material, font pairing, the SVG background graphics, and sometimes the icon look.
- Layout and structure stay consistent across themes; palette, material, and fonts are the user's choice within the curated set.

**7. Experience first, zero over-explanation**
- The experience is the top goal. Never write walls of helper text, redundant subtitles, or explanations nobody reads.
- Make every control self-evident. Put extra detail behind a quiet `i` info trigger.

**8. Top status bar and bottom dock**
- **Top status bar:** a thin bar like an OS menu bar. It shows compact live telemetry icons and micro-meters for system/cluster health, network/gateway/internet status, and the user's own consumption and usage (for example allowance remaining). Each indicator is clickable and opens a clean popover with detail.
- **Bottom dock:** the main apps.
  - External apps (**G3 Code**, **Devsist**, the AI assistant) launch their own native app outside the desktop through Tauri.
  - Built-in OS apps (**Explorer**, **Settings**, **Connections**, **Cluster**, **Logs**, **Users**, **Releases**, and similar) open directly on the desktop as frameless full-desktop overlays over the gently blurred live background, with no outer window box or tab frame.

**9. Continuous spatial motion**
- Every built-in app and drill-down stays on the same live desktop background and moves continuously.
- Use smooth in-place expand/collapse with shared-element spring transitions (`motion/react` `layoutId`).
- Example: in the admin desktop, clicking a user expands that user in place while the surrounding items recede; closing glides everything back to where it was.
- No hard page cuts, no route swaps that replace the whole screen, no opaque full-page views.

## Security

- No real AI credentials in a user pod. Pods get a DevSpace token only.
- Tokens are stored only as hashes.
- Permissions are checked on the server. Hiding a button is not enough.
- Never commit secrets or a real database connection string. `.env` stays local.
- Desktop apps must never talk to Postgres or hold pooled AI credentials.
- Connection URLs are checked when a connection is created and again before every outbound gateway call to that connection: only `http`/`https`, and the host must resolve only to public addresses (no loopback, RFC1918, link-local or cloud metadata, unique-local, unspecified, or multicast, including IPv4-mapped IPv6). The gateway does not follow redirects for connections, uses a 15 second timeout, and never returns upstream response bodies in errors.
- MCP endpoints answer malformed JSON with HTTP 400 and JSON-RPC `-32700`, and `null`, array, or primitive bodies with HTTP 400 and `-32600`. The gateway and cloud app answer 503 when the API cannot be reached instead of crashing.

## Database

Development uses local Postgres or Neon. Production starts with self-hosted Postgres on the owner's cluster, and may later move to Neon. Stay on standard Postgres and switch hosts through `DATABASE_URL`. The app should have caching. Redis is a proposed cache, not a locked choice.

- `DATABASE_URL` is the address for the API, the AI proxy, and other apps. On a pooled remote host this is the pooled address.
- `DATABASE_URL_DIRECT` is the direct address. `pnpm migrate` and `pnpm create-admin` use it when it is set, and fall back to `DATABASE_URL`.
- Remote connection examples use `sslmode=verify-full`.
- The pooled address is PgBouncer in transaction mode. Do not use session advisory locks, session `SET`, temp tables, or `LISTEN`/`NOTIFY`. Use transaction-scoped locks.
- `pnpm dev` checks local Postgres only when `DATABASE_URL` points at this machine.
- Unit tests in CI stay on local Postgres. API tests create a database owned by the connecting role.

## Commands

<!-- commands -->
- `pnpm dev` — start the local stack
- `pnpm dev:all` — local stack plus browser Admin (`:1420`) and Dev Box (`:1421`); same as `pnpm open`
- `pnpm deploy:k3s` — K3s one-command host (`up` / `down` / `status` / `logs` / `upgrade`)
- `pnpm setup:windows` — install and prepare a Windows machine for local DevSpace
- `pnpm migrate` — apply database migrations
- `pnpm create-admin` — create the first admin (owner)
- `pnpm seed` — insert demo users, servers, logs, quotas, and releases for local testing
- `pnpm lint` — types plus dependency and agent-doc checks
- `pnpm precommit` — same check as the Husky pre-commit hook (`pnpm lint`)
- `pnpm typecheck` — TypeScript, Go, Rust fmt and clippy
- `pnpm test` — unit tests for every workspace package and crate. API tests that need Postgres use `apps/api/src/test-harness.ts` so each file gets its own database and a free port.
- `pnpm e2e` — end-to-end slice, needs the stack
- `pnpm perf:check` — production bundle budgets + headless desktop FPS/timing checks (`scripts/perf/README.md`)
- `pnpm harness:create` — create a harness from the template
- `pnpm harness:check` — harness release and tool checks
- `pnpm mcp:config` — generate agent MCP configs
- `pnpm harness:connect` — connect as the main agent would
- `pnpm workspace:doctor` — check or repair a user's `/workspaces` layout (`-- --user <id> [--repair]`)
- `pnpm node:build` — esbuild-compile API, MCP gateway, cloud, mock CLIProxy, studio worker, and harnesses to `dist/`
- `bash scripts/start-harnesses.sh` — start every registered harness
- `bash scripts/ci-areas.sh` — discover and run every area test
- `pnpm open` — start the stack plus browser Dev Box (`http://127.0.0.1:1421`) and Admin (`http://127.0.0.1:1420`)
- `pnpm admin:web` — Admin Vite preview
- `pnpm dev-box:web` — Dev Box Vite preview
- `pnpm admin:dev` — run the admin desktop app
- `pnpm dev-box:dev` — run the native Dev Box app
- `pnpm release:manifest` — write a versioned platform release manifest (signs when `DEVSPACE_RELEASE_PRIVATE_KEY` is set)
- `pnpm release:verify` — verify a signed platform manifest
- `pnpm release:licenses` — licence report; `--strict` fails on unknown licences
- `pnpm release:sbom` — CycloneDX SBOM (placeholder if cdxgen is missing)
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
- `versioning`
<!-- /skills -->

## Where to read more

- `docs/architecture.md` — architecture and dated updates
- `docs/decisions.md` — decisions, including the custom MCP gateway choice
- `docs/HANDOFF.md` — full agent handoff, locked decisions, runbook, and ordered pending roadmap
- `CHANGELOG.md` — unreleased changes and release history
- `docs/releases/compatibility.json` — compatible G3 Code and Devsist versions for this DevSpace version
- `docs/intensive-work/phase6-packaging.md` — release manifests, Tauri bundles, container images
- `docs/intensive-work/phase14-k3s.md` — one-command K3s host pass criteria
- `docs/deploy/k3s.md` — laptop, Roushdy, and VPS K3s runbook
- `docs/install/linux.md`, `docs/install/windows.md` — laptop and later Roushdy install
- `docs/cli-mcp.md` — connecting Claude Code, Codex, Cursor, and Devsist (openbot)
- `docs/integrations/app-contract.md` — what G3 Code and Devsist must do to consume the shared MCP/skills marketplace
- `docs/intensive-work/phase15-marketplace.md` — marketplace backend pass criteria and measured results
- `docs/cli-connect.md`, `docs/cursor-proxy-test.md` — CLI and proxy checks
- `docs/api-permissions.md` — API and permission contract
- `docs/regions-identity.md` — regions and identity
- `docs/roadmap.md`, `docs/parallel-work.md`
- `docs/areas/devbox-control`, `docs/areas/servers`, `docs/areas/connections`, `docs/areas/admin-desktop`, `docs/areas/dev-box`, `docs/areas/installer`, `docs/areas/cluster`, `docs/areas/skills` — area notes and decisions
- `apps/mcp-gateway/README.md`, `apps/cloud/README.md`, `deploy/README.md`, `deploy/cluster/README.md`, `deploy/k3s/README.md`, `docs/deploy/k3s.md`, `crates/installer/README.md`
- Business architecture: https://github.com/abdelrahmangasser555/business/blob/main/devspace/architecture.md
- Interactive sketchbook: https://evoked-prana-y86f.here.now/
- Final Arch sketch: https://evoked-prana-y86f.here.now/#sketch=devspace-final-arch

## Forks

T3 Code upstream: `pingdotgg/t3code`. OpenBot upstream: `openbot-hub/openbot`. Forks: `abdelrahmangasser555/t3code` and `abdelrahmangasser555/openbot`. Sync with `.agents/skills/sync-upstream-fork/SKILL.md`: fast-forward `main` to upstream, merge `main` into a new branch from `devspace`, and open a pull request into `devspace`. Never rebase or force-push `devspace`. Usage for T3 Code is `GET /v1/usage` on the AI proxy. MCP configs for both come from the harness registry. Nothing from those forks is copied into this repo.

Both forks have their own `sync` and `versioning` skills:

- G3 Code: [sync](https://github.com/abdelrahmangasser555/t3code/blob/devspace/.cursor/skills/sync/SKILL.md) and [versioning](https://github.com/abdelrahmangasser555/t3code/blob/devspace/.cursor/skills/versioning/SKILL.md).
- Devsist: [sync](https://github.com/abdelrahmangasser555/openbot/blob/devspace/.cursor/skills/sync/SKILL.md) and [versioning](https://github.com/abdelrahmangasser555/openbot/blob/devspace/.cursor/skills/versioning/SKILL.md).

Prefer the fork's own `sync` skill when working inside that fork. Preserve DevSpace changes and branding when resolving upstream conflicts, and add release notes for major upstream updates. Forks use `<upstream>-devspace.<N>` versions; this monorepo uses `vMAJOR.MINOR.PATCH`.

**Frameless app overlay (v2).** A built-in app opens directly on the desktop, not inside a window box or tab frame. The live backdrop stays full-bleed and blurs slightly (blur 8px) under a light dark scrim, so the turbo fans remain visible. The app fills the space from just under the top status bar to just above the floating dock. Its only chrome is a minimal floating header: app name, a quiet i info button, and close. Esc or the active dock icon closes it. HUD sections float on that canvas with translucent surfaces (rgba(10, 12, 16, 0.55)) and 1px hairlines.

**PowerBarMeter.** Reusable segmented quota control in packages/ui/src/shell/PowerBarMeter.tsx. Slanted glowing segments, click or drag, + / - fine steps, and a live readout. MiniPowerBars is the compact read-only version used on admin user pods.

## Desktop OS v4 systems

- Themes: `packages/ui/src/theme/` registers `gaming`, `sketchbook`, and `studio`. Gaming has accent sub-palettes (`accentId`: crimson, cyan, lime, amber, violet) stored per theme in `accentByTheme`. Scenes are filtered by theme. App logos pick a theme variant automatically.
- Sound haptics: `packages/ui/src/sound/` is a procedural Web Audio engine. Preferences: `soundEnabled`, `soundVolume`, `soundProfile` (`auto` | `mechanical` | `paper` | `glass`).
- Widgets: `packages/ui/src/widgets/`. The top-bar Widgets button opens the library drawer. Widgets drag, resize, and remove on the home desktop and persist in `prefs.widgets` (`null` = starter layout, `[]` = none).
- Settings: `packages/ui/src/shell/DesktopSettings.tsx` is shared by both desktop apps.
- API: desktop routes live in `apps/api/src/routes/desktop.ts`; RBAC capability mapping in `apps/api/src/rbac.ts`. Demo data seeds only when `DEVSPACE_SEED_DEMO=1`.
- Rollback tags: `checkpoint/gaming-shell-v1`, `checkpoint/gaming-shell-v2`, `checkpoint/gaming-shell-v3`.

## Desktop OS v6 systems (2026-12-26)

- **Devsist branding:** User-facing assistant labels across OS Dev Box, Admin Desktop, Widgets, and API desktop bridges use **Devsist** (`DevsistLogo`, with `OpenBotLogo` and internal `openbot` IDs preserved for backwards compatibility).
- **Theme-oriented widget UIs:** Desktop widgets (`packages/ui/src/widgets/registry.tsx`, `packages/ui/src/desktop.css`) and live scaled Widgets drawer previews render distinct theme-specific structures for **Gaming** (chamfered HUD modules, pulsing LEDs, 10-segment bars), **Sketchbook** (taped index cards, graph paper, yellow ruled sticky notes, handwritten typography), and **Studio** (Swiss architectural minimalism, frosted glass, hairline dividers, 2px tracks).
