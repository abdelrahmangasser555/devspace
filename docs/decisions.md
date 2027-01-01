# Decisions

Where the task and the architecture notes differed, the task won. These are the choices made without stopping to ask.

## Dashboards held for design approval

The owner asked to approve dashboard design before any UI is built. This frame adds sign-in shells only: `apps/admin-desktop` and `apps/dev-box`. Started Next.js placeholders live on branch `cursor/dashboards-hold-4a91` and were not reused. The API is the contract those dashboards will use.

## Languages and libraries

- **API:** TypeScript + Fastify. Sign-in and dashboards can change without restarting the AI proxy.
- **AI proxy:** Go, as proposed. Streaming SSE is straightforward with `net/http` reverse proxy and `FlushInterval = -1`.
- **Auth:** Better Auth still stores sessions and password hashes. DevSpace owns sign-in policy: several emails, per-user password/GitHub switches, and 2FA after every method. Public sign-up is off. Admins create users and receive a one-time setup link. `pnpm create-admin` creates the first owner.
- **Database access:** SQL migrations in `packages/db`, `pg` in Node, `pgx` in Go. Application queries must work through a transaction-mode pooler such as PgBouncer. Do not use session advisory locks, session `SET`, temporary tables, or `LISTEN`/`NOTIFY`. A transaction may hold a pooled connection only for the statements inside that transaction.

## Tokens

- Format `dsp_` plus random bytes.
- Only SHA-256 hashes are stored. The secret is returned once at issue time.
- List shows a prefix. Revocation is immediate.

## Allowances and concurrency

- A user has one visible account per provider and one or more meters (`session`, `weekly`, `monthly`, `other`).
- Units are input tokens plus output tokens from the upstream usage fields.
- Before forwarding, the proxy estimates input tokens as `ceil(request bytes / 3)` and refuses the request when that estimate does not fit in the remaining allowance. Claude Messages accepts `max_tokens`; when the client sends it, the proxy lowers it to the units left after the input estimate and reserves that total. Codex CLI does not send `max_output_tokens`, and the ChatGPT Codex backend rejects that field, so the proxy does not add it. When the client does send `max_output_tokens`, the proxy lowers it the same way, except the public Responses API minimum is 16, so a smaller remainder is counted while the reply streams. When the client omits an output limit, the proxy reserves the input estimate, counts generated text as the reply streams, and ends the reply with `allowance_exhausted` when the allowance is reached. Once the provider reports usage, that reported total is the count. Several requests for the same user and provider run in parallel while the remaining units cover those reservations. After the stream, the reservation is replaced with actual usage.
- Charged usage stays within the allowance. When a reply reports more tokens than the reservation, the proxy grows that reservation if the remaining units cover the extra, and otherwise ends the reply with `allowance_exhausted` and charges no more than the units already reserved. A measured example: two parallel Claude requests each reserved 49 units against a limit of 103, and each reply reported 63 input tokens where the body estimate was 33. Charged usage was 98, inside the limit. If the provider reports no usage, input is charged as `ceil(request bytes / 3)` and output as `ceil(received bytes / 4)`. That estimate can be lower than the provider's own token count; a measured reply with no usage field charged 28 of 80 units.
- Reservations last 10 minutes and are refreshed every 2 seconds while the stream is open. A request, including one whose upstream never answers, is cancelled after `AI_PROXY_REQUEST_TIMEOUT` (default 10 minutes), so a silent upstream cannot hold its reservation forever. If a reservation row is already gone at settle time, usage is still added to the meters.
- Usage is parsed as the stream passes, so a long response is not capped by a 2 MB capture buffer. If the client disconnects, the deferred handler still settles from the usage seen so far.
- If final usage is missing, the proxy charges a fair estimate from what was sent and received: input tokens as `ceil(request bytes / 3)`, output tokens as `ceil(received bytes / 4)`, each raised to any usage already parsed. The usage row is marked `estimated`. A silent stream is not billed as 1 unit.
- Only `POST /anthropic/v1/messages` and `POST /codex/v1/responses` are forwarded. The model name must match the provider being charged.
- The proxy checks the DevSpace token before reading the body. Request bodies may be up to 32 MB so a coding request with images can pass. A larger body returns `413` with `request_too_large`. After the token check, the proxy admits at most `AI_PROXY_MAX_INFLIGHT_PER_USER` requests per user (default 2) and `AI_PROXY_MAX_INFLIGHT` requests in total (default 64). A further request gets `429` with `in_flight_limit`. The proxy reads and discards that request body so the client still receives the error, and it does not keep the bytes.
- Compressed upstream replies are unpacked as they stream and capped at 32 MB. A reply that passes that cap is rejected and is not charged from the unpacked size.

## Local upstream

- The slice talks to CLIProxyAPI's HTTP shape (`/v1/messages`, `/v1/responses`).
- Local start uses `deploy/mock-cliproxy` so no real Claude or Codex account is required.
- Production points `CLIPROXY_URL` at a real CLIProxyAPI. User pods still only know the DevSpace proxy.

## Company later

`companies`, nullable `company_id` on users, allowances, and usage records, and `plans` / `plan_allowances` exist now. No company dashboard is built.

## Regions

A `local` region row exists for the first slice. Migration 002 also adds `roushdy`. Identities are written only in the central database. The regional check proposal is in [regions-identity.md](regions-identity.md).

## Identity and permissions

Choices made without stopping to ask:

- User ids stay permanent when the current region changes. Region move itself is a later feature.
- One `regionId` is both the user's current region for admin scoping and the devbox region.
- Users with no region are visible only to callers who hold the relevant permission for every region.
- Existing users keep password sign-in and devbox access so the first-slice data still works. New users get devbox only when an admin turns it on.
- The first existing admin becomes the owner. Other existing admins receive the built-in Administrator role, which is every permission in every region.
- GitHub is a DevSpace OAuth flow, not Better Auth social sign-up, so a GitHub login can never create a user.
- Better Auth's 2FA plugin is not used. It challenges password sign-in only. DevSpace challenges TOTP after password and GitHub, and blocks the rest of the API until enforced 2FA is set up.
- `/internal/token-hash-check` was used only by `scripts/e2e.sh`. It is removed. The e2e script now checks hashes in Postgres.
- Setup mail is not sent. `sendSetupEmail` is the empty hook for a later sender.
- Server permissions exist now. Server management endpoints do not.
- Allowances are unchanged. App, release, and quota controls stay for the next stage.
- Role names are global. A caller can list, edit, delete, assign, or unassign a role only when every grant on that role is within the caller's own permissions and regions. A role with no permissions is visible only to the owner. Creating or changing a role and its permissions is one transaction, including the history row. Assigning or unassigning a role writes the membership change and the history row in one transaction.
- A non-owner admin cannot change the owner or anyone who holds a permission or region the caller does not hold. That check lives in `apps/api/src/manage.ts` and is used by every route that acts on another user.
- `/api/auth/*` forwards only password sign-in and get-session. Other Better Auth routes stay closed so they cannot skip 2FA, disabled accounts, or DevSpace history.
- GitHub OAuth state is bound to an HttpOnly cookie set when sign-in starts.
- Replacing confirmed 2FA requires the current factor. The live secret stays in place until the new secret is confirmed.
- Password and 2FA failures are limited per user as well as per IP. The per-user limits are higher so one address cannot lock a real user out as easily as the per-IP limit locks that address. Each guess reserves the attempt with one atomic upsert in a short transaction before the password, code, or setup secret is checked, then clears that reservation on success, so simultaneous password, 2FA, recovery-code, and setup-link attempts cannot slip past the limit. The transaction ends and the pooled connection is released before hashing or a GitHub call. A correct password is not stored as a failure. Rate-limit checks use the request pool and do not open a connection per attempt. At most 2 attempts for the same key, and 8 attempts in total, hash at once. Up to 24 attempts for one key may wait for a slot so a short burst still reaches the lockout. A further attempt gets `503` immediately, so a sign-in flood cannot open a database connection per guess.
- Ownership transfer updates both users and writes the history row in one database transaction.
- `apps/api/src/app.ts` only builds the Fastify app and registers route modules. Shared owner, region, and scope checks stay in `manage.ts` and `access.ts`.

See [api-permissions.md](api-permissions.md) for the dashboard contract.

## MCP

Harnesses authenticate with the same DevSpace token as the proxy. User-facing harnesses also require `devboxEnabled`. The `admin-control` harness accepts a valid token without that flag, then the API still checks admin permissions. A user will later store Google Drive or public MCP connections in `mcp_connections` once, for every app.

## MCP gateway choice (2026-12-25)

DevSpace needs one MCP address per user. T3 Code and OpenBot each present that user's DevSpace bearer token. The gateway must list registered harnesses, the cloud app, and whatever the user connected once, then route each call with credentials that match the backend. A DevSpace token must never be forwarded to a third-party HTTP MCP server.

Ready-made gateways were compared with a thin custom gateway in this repo:

- **Obot** is a full MCP platform: catalog, virtual MCP servers that aggregate several backends, per-user upstream OAuth, hosting on Docker or Kubernetes, and its own LLM gateway. Clients authenticate with Obot tokens or Obot API keys after Obot's own sign-in. Production hosting expects a container runtime beside the gateway. Mapping DevSpace `dsp_` tokens, hashed token storage, disabled users, and 2FA policy onto Obot would still need a custom identity adapter, and the extra control plane would sit beside `apps/api`.
- **IBM ContextForge** federates MCP, REST, and A2A behind virtual servers, with JWT or API tokens, team RBAC, and upstream authorization headers. Its identity plane is ContextForge users, teams, and JWTs, not DevSpace users. Token scoping is server- and team-oriented, and the project has had MCP-path gaps in that enforcement. Running it would add a Python service, its own admin UI, and a second place to store connection secrets.
- **A thin custom gateway** in `apps/mcp-gateway` can stay on the existing TypeScript and Fastify workspace. It checks the DevSpace token through `apps/api`, loads that user's connections from the API, prefixes tools so two backends cannot collide, forwards the DevSpace token only to internal harnesses and the cloud app, and attaches the stored connection secret when it calls a public MCP or Google Drive.

**Recommendation:** build the thin custom gateway. Obot and ContextForge already solve generic aggregation, and they do not match DevSpace's per-user hashed tokens, multi-harness registry, or the rule that pods hold only a DevSpace token. Adopting either product would add a second identity system and still leave the DevSpace-specific routing and secret-stripping work.

## Connections branch (2026-12-25)

- Connection secrets are encrypted by `apps/api` and listed without the secret on `/v1/connections`.
- The gateway loads a user's connections through `POST /internal/gateway/session`, which also requires `GATEWAY_INTERNAL_SECRET`.
- Generated MCP configs point at the gateway so one stored connection appears in T3 Code, OpenBot, and the CLIs.
- The cloud app is connected by default through the gateway.
- Only `apps/api` and `apps/cloud` import `@devspace/db` among the Node apps.

## Codebase frame (2026-12-25)

The owner asked for this layout. Choices made while building it:

- Admin dashboard is a Tauri 2 desktop app. Rust owns the session. The webview never stores the API cookie.
- The developer app is now `apps/dev-box`, also a Tauri 2 desktop app. Both apps share `crates/desktop-session` and keep separate keychain services: `devspace-admin` and `devspace-dev-box`.
- Changing the API address clears the stored session cookie. A cookie is sent only when its stored origin matches the current API address.
- Dashboard logic lives in `@devspace/dashboard-core` with no DOM, React DOM, or Tauri imports, so a later mobile app can reuse it. The API client takes a pluggable transport.
- The API CORS list still names the old developer origin and does not allow the Tauri origin. Changing CORS would be an API edit, which this change does not make. Both desktop apps call the API from Rust.
- Session cookies are `SameSite=Lax` and `HttpOnly`. Rust keeps the cookie and writes it to the OS keychain when a keychain is available. If the keychain is missing, the process keeps the cookie in memory for that run.
- A later API change could add a desktop token or allow the Tauri origin. That is not required for the shells.
- Dashboards use Vite and React, not the unused Next.js placeholders from `cursor/dashboards-hold-4a91`. Those placeholders had no screens.
- `crates/installer`, `crates/node-agent`, `apps/mcp-gateway`, and `apps/cloud` are skeletons so later branches do not need to reshape the lockfiles first.
- Area routes, contracts, and client methods are already split and registered. Later branches edit those owned files. See `docs/parallel-work.md`.
- After this frame, four branches share one pull request each. Dependent areas stay on the same branch and are committed in order.
- T3 Code and OpenBot forks keep `main` as an exact upstream mirror. DevSpace changes live on `devspace`. A sync fast-forwards `main`, merges `main` into a new branch from `devspace`, and opens a pull request into `devspace`. Never rebase or force-push `devspace`. The forks are public, so they hold no secrets or private DevSpace details.
- Servers, the node agent, the installer, and cluster manifests landed on the servers branch. Node tokens are hashed. Live logs poll Postgres. Analytics cost is usage units. MCP tools for health, logs, and analytics live in `harnesses/servers-ops` and call the API with the caller's token.
- Harness token checks used to open Postgres through `packages/mcp-kit`. The connections branch moved those checks to `POST /internal/harness/token`, so harnesses no longer need `DATABASE_URL`. User-facing harnesses still require `devboxEnabled`; `admin-control` passes `requireDevbox: false`.
- Development may use local Postgres or a remote Postgres such as Neon. Production is not chosen yet, so access stays standard Postgres. Apps use `DATABASE_URL`. Migrations and create-admin use `DATABASE_URL_DIRECT` when it is set. The pooled address is transaction-mode PgBouncer. Unit tests in CI stay on local Postgres. Test databases belong to the connecting role.
- Harness rollback records every version and its release notes in `harnesses/registry.json`. The previous version stays in git and in `releases/`. The later admin rollback screen reads that history.
- OpenBot does not read a shared MCP file. The generator still writes `tmp/mcp-config/openbot.json` so the OpenBot fork can load the same registry.
- Claude Code reads `.claude/skills/`. Each skill there is a symlink to `.agents/skills/`, which stays the only source.
- `CLAUDE.md` only imports `AGENTS.md`, so Claude Code sessions that prefer `CLAUDE.md` still see the same guide.
- Company dashboard is later and is not a folder yet.

## Windows and browser local desktops (2026-12-27)

- `pnpm setup:windows` installs the Windows toolchain and a portable Postgres. `pnpm dev` is `scripts/dev.mjs` on every OS so PowerShell does not need Bash.
- Native Tauri still owns the session cookie. Browser preview on Vite 1420/1421 is a local-testing path: the API trusts those origins for CORS, and the UI uses `fetch` with credentials only when `__TAURI_INTERNALS__` is missing.

## Platform and fork versioning (2026-12-27)

- The owner requested a `versioning` skill in every DevSpace codebase and a `sync` skill in both forks.
- DevSpace releases the monorepo as one SemVer version. G3 Code and Devsist release independently as `<upstream>-devspace.<N>`.
- `docs/releases/compatibility.json` records the tested combination. The procedure is in `.agents/skills/versioning/SKILL.md`.
- G3 Code was synced with upstream `pingdotgg/t3code:main` at `e161081`. [G3 Code PR #1](https://github.com/abdelrahmangasser555/t3code/pull/1) is merged into `t3code` `devspace` (`27e0f24`).

## Owner architecture decisions (2026-12-27)

Decisions #1 and #2 and the desktop UI rules stay locked as they were. The owner locked the remaining items below.

- **Decision #3 — Central API hosting:** Run the stateless central API on the owner's laptop now, then on the Roushdy k3s cluster during testing, and move the same container to a 24/7 online VPS (about $5–10/month) when scaling.
- **Decision #4 — OpenCode fork:** Skip the OpenCode fork for v1. G3 Code and Devsist cover v1.
- **Decision #5 — Pooled AI subscriptions:** Use pooled AI subscriptions, starting with Claude, Codex, and Grok Build for 10 testers. Keep the same subscriptions as long as possible and scale gradually based on measured usage. Antigravity may be added later. No API credits at the start. Later, DevSpace subscriptions include a separate API quota backed by OpenRouter or a similar provider. Each user gets one or more DevSpace API keys, mainly for the apps they build, and can still use OpenRouter directly. Grok Build is forwarded at `/grok/` on `apps/ai-proxy`. The OpenRouter adapter stays off until `AI_PROXY_OPENROUTER=1`. Fair-share never disguises pooled usage.
- **Database:** Keep Neon for development. Start production with self-hosted Postgres on the owner's cluster to evaluate self-hosting and compare latency. The app should have caching. After the first few users, the owner may migrate production to Neon and continue scaling there. Keep the code on standard Postgres, switched through `DATABASE_URL`. Redis caching is a proposal, not a locked choice.
- **Licence:** The owner chose to decide later. Do not add a `LICENSE` file.

## Studio harnesses (2026-12-31)

- Shared on-demand jobs, not a per-user render daemon. RAM on the Roushdy nodes is the first bottleneck.
- FFmpeg JSON timeline for video. FilmCraft is optional behind a flag. Remotion is not used (company licence). editly and fluent-ffmpeg were evaluated and not adopted (JS/shader layers, concat graphs, extra RAM).
- Marp Core HTML, marp-cli PDF when Chromium is present (`pdf-lib` fallback), PptxGenJS editable PPTX. LibreOffice `soffice` converts external PPTX→PDF when installed.
- TypeScript cash-basis finance model (integer minor units). ExcelJS for XLSX. IronCalc WASM for spreadsheet formulas, enabled by default (dynamic import). `financial` for NPV/IRR/PMT. HyperFormula is not used.
- Players open artefacts the harness did not make. Streaming is a separate Range endpoint, not Explorer's 8 MiB preview.

## Extra studio harnesses (2026-12-31)

- Reuse `studio_jobs`, stream tickets, `/workspaces` confinement, and brain logs. No per-user daemons.
- Documents: Pandoc CLI when present (GPL spawn, not linked); markdown-it + pdf-lib + docx fallbacks. pdf-lib merge/split; pdfjs-dist text/thumbs. Tesseract OCR behind a flag.
- Diagrams: official mermaid. D2 optional (MPL binary). Graphviz skipped (EPL-1.0).
- Data: official `@duckdb/duckdb-wasm` (Apache-2.0) in-memory — native `duckdb` Node bindings lack a Node 24 prebuild. `enable_external_access=false` after load, SELECT-only SQL, files staged in Node then INSERT / `registerFileBuffer`.
- Images: sharp only. Background removal is rembg CLI behind a flag (not imgly/AGPL). No image generation.
- Audio: FFmpeg argv; whisper.cpp behind a flag. Captions SRT/VTT for the video harness.

## Personal brain (2026-12-31)

- Canonical folder is `/workspaces/.devspace/brain/`, not `/workspaces/<username>/`, so Explorer top-level folders stay projects and the path matches phase 2's `.devspace/` layout. The volume is already per-user.
- Daily logs are append-only. Living documents (overview, status, timeline, decisions) may be replaced.
- Markdown on disk is the source of truth; Postgres is a rebuildable index.
- One cluster-level digest job in the API, triggered by CronJob / HTTP, batched and resumable. No `setInterval`, no per-user process, no LLM in the API.
- Cheap adapters: relative symlinks plus one Cursor rule, same as skills.

## Platform packaging (2026-12-31)

- One signed platform manifest per channel (`stable` / `beta`), Ed25519 over canonical JSON. Tauri artefact signatures stay minisign.
- G3 Code and Devsist launch **outside** the Dev Box as separate native windows. The browser overlay remains for headless launcher-ui tests only.
- Image tags are `ghcr.io/abdelrahmangasser555/devspace-<name>:<platformVersion>`. Cluster templates keep `:devspace` for local development.
- macOS bundles are optional and unsigned.
- The Tauri updater endpoint is configurable (`DEVSPACE_UPDATER_ENDPOINT`) and **must be HTTPS** (GitHub Releases, or a cert from the local CA on a Roushdy LAN). An `http://` URL disables the plugin with a log; it must not panic at startup.
- `exceljs@4.4.0` pulled `unzipper@0.10` → `buffers@0.1.1` (UNKNOWN licence). The root pnpm override pins `unzipper@0.12.5`, which dropped `buffers`.

## Native G3 Code / Devsist launcher (2026-12-31)

- One supervisor in `apps/api`, not a per-user daemon. Idle stop is a `setTimeout` on the running session only.
- Single instance per user+app via an in-memory start lock plus a partial unique index on live `launcher_sessions`.
- Short-lived `dsh_` tickets for the embedded window; long-lived `dsp_` tokens stay hashed as today. No tokens in query strings.
- Local spawn uses the fixture when fork binaries are not configured. Cluster apply is injected; the API does not `kubectl` by default.
- Shared `/workspaces` is Longhorn RWX; the home disk stays RWO.

## Shared skills library (2026-12-31)

- One canonical Agent Skills folder per user at `/workspaces/.devspace/skills/<slug>/`.
- Cheap adapters: relative symlinks at install time, not a sync process. Cursor `.mdc` is generated because its frontmatter differs.
- Marketplace rows are curated in git or user uploads. Nothing is public until `skills.moderate` (all-region) approves it.
- Catalogue caching is in-process with a 30s TTL. Redis stays a proposal.

## Shared MCP and skills marketplace (2027-01-01)

- Catalogue source of truth is `packages/mcp-marketplace/catalogue/registry.json`, seeded into `mcp_catalogue_entries`. Admin-added rows use `origin = admin`. Unverified vendor endpoints stay `status: "unverified"`; no invented URLs are marked verified.
- Multi-account connections live in `mcp_marketplace_connections`, not `mcp_connections`. Legacy `/v1/connections` still works as `conn:{id}:{tool}`. Marketplace tools are `{slug}__{tool}`.
- Secrets use envelope encryption (random DEK wrapped by `CONNECTIONS_ENCRYPTION_KEY`). OAuth is PKCE S256, start and callback on the API.
- Per-app tokens (`devspace_tokens.app_id` = `g3-code` | `openbot`) let `enabledApps` hide a connection from one app. `GET /v1/apps/:appId/mcp-config` rotates that token and returns Claude/Codex or OpenBot config pointing at the gateway.
- Stdio MCP is spawned by the gateway with an allow-listed command, the user workspace as cwd, and a denied secret env. Custom remote URLs go through the existing SSRF checker unless an admin with `marketplace.manage` (or `ALLOW_PRIVATE_MCP_URLS` in tests) allows private hosts.
- Org skills: `visibility = org` plus `POST /v1/admin/skills/:id/org-publish`. Auto-install writes the canonical skills dir for every user in that company.
- Forks are not changed on this branch. The contract is `docs/integrations/app-contract.md`. G3 Code ↔ Devsist is a gateway `bridge:` backend from `launcher_sessions.origin`.
- Criteria: `docs/intensive-work/phase15-marketplace.md`.

## Compiled Node runtime (2026-12-31)

- Production `start` is `node dist/index.js` with V8 heap caps. `dev` stays on tsx.
- esbuild bundles workspace TypeScript (`scripts/build-node.mjs`, `--splitting`). `pg` and ExcelJS/Marp/IronCalc/pptxgenjs/pdf-lib stay external.
- Studio, launcher, and admin-releases register via `import()` in `buildApp` so the idle graph does not statically pull those modules. Heavy engines load only in the worker process.
- Dockerfiles, `deploy/compose.yaml`, and `deploy/cluster/control-plane/` run the compiled entry; they do not invoke tsx.

## One-command K3s host (2027-01-01)

- Operator entry is `deploy/k3s/install-k3s.sh` plus `pnpm deploy:k3s` (`scripts/devspace-k3s.sh`). Storage/Kata/Longhorn stay in `deploy/cluster`.
- Database is chosen by `DATABASE_MODE`: in-cluster Postgres 16 + PgBouncer (transaction mode, PVC Retain) or external `DATABASE_URL` / `DATABASE_URL_DIRECT`. The migrate Job never runs `pnpm seed`.
- Images are GHCR (`ghcr.io/abdelrahmangasser555/devspace-*:<sha>`) or a local node-stack import. G3 Code and Devsist images clone pinned git refs; they are not vendored.
- Ingress is K3s Traefik. TLS is off on the laptop, optional cert-manager on a public VPS.
- `pnpm dev:all` is `scripts/dev.mjs --ui` (same as `pnpm open`).
- Per-user G3 Code / Devsist on K3s is a Deployment scaled 0↔1 (not a sidecar on a workspace pod). The API talks to the Kubernetes REST API with an in-cluster ServiceAccount (`devspace-launcher` Role). Local `LAUNCHER_EXECUTOR=local` is unchanged. User pods never receive `DATABASE_URL`. Public origin is the API reverse proxy (HTTP + WebSocket); probes use the ClusterIP Service. Real fork images are the default; the fixture is CI-only. API restart reconciles labelled Deployments and scales orphans to 0.

## Cluster storage, Grok proxy, architecture (2026-12-31)

- One path module (`@devspace/workspace`) maps `userId` to `$DEVSPACE_WORKSPACE_ROOT/<safeUserId>/workspaces`. Kits keep domain-specific `resolveInside` errors but import `LAYOUT` from that module.
- Laptop overlay uses `local-path`. Roushdy and VPS use Longhorn RWX. Snapshot CronJobs exist only where Longhorn CSI is present.
- Idle sleep still deletes the on-demand pod. Wake duration is recorded on `user_workspaces`.
- Grok Build uses the same allowance/reservation path as Claude and Codex. Fair-share 429s a greedy user when others are in flight. OpenRouter stays off.
- Postgres `max=10`. Hot-read LRU is in-process. Redis is still optional. New indexes live in `090`/`091`.
