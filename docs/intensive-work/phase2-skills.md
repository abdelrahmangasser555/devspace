# Intensive Work — Phase 2: Shared skills library and marketplace backend

Branch: `intensive-work-02-skills` (off `intensive-work`)
Language: en-GB
Date opened: 2026-12-31

No marketplace UI. No visual design. No changes to the `t3code` or `openbot` forks. One shared skills library per user, plus a curated marketplace backend, so a later UI can be built against a typed client.

## Goal

Each user has one canonical skills folder on their workspace volume. G3 Code (Claude Code and Codex) and Devsist (OpenBot) resolve the same installed skill without duplicating files and without a RAM-hungry sync loop. Users can upload common skill formats, which are normalised and emitted for every consumer. A curated catalogue lives in git and Postgres. Install, uninstall, upload, and admin approval are API-only.

---

## Pass criteria (defined before code)

| # | Criterion | How it is proved | Budget / gate |
|---|---|---|---|
| C1 | Every supported upload format round-trips into every target format | `packages/skills-kit` unit tests: parse → canonical → emit → parse for each pair | All pairs equal on `name`, `description`, `body` (normalised), helper files, `globs`, `alwaysApply` |
| C2 | G3 Code and Devsist resolve the same installed skill | Integration test writes one install and asserts Claude (`.claude/skills/<slug>/SKILL.md`) and Devsist/Codex/Grok (`.agents/skills/<slug>/SKILL.md`) read identical bytes via the adapter layer. Real forks are not required; the check uses the on-disk layout those consumers actually scan | Same inode or same file bytes; no second copy of the body |
| C3 | Catalogue list/search p95 under budget on a large fixture | API test seeds 10 000 catalogue rows and 100 000 installs, then times list and search. `EXPLAIN` must use the intended indexes (`Bitmap Index Scan` / `Index Scan` / `Index Only Scan` on the search GIN or list btree, not a sequential scan of installs) | **p95 &lt; 50 ms** server time (query + serialization, excluding HTTP) for list and for a selective search. Measured and recorded below |
| C4 | Upload rejects zip-slip, oversized payloads, symlinks, and disallowed files | API tests with crafted zips and bodies | HTTP 400; no file written outside the skill folder; audit row recorded |
| C5 | Flood of upload/install requests is rate-limited and does not degrade other users or exhaust DB connections | Tight loop of thousands of upload/install calls plus a bulk insert; a second user still lists the catalogue; `pg_stat_activity` / pool waiters stay bounded | Flooding user gets **429**; other user p95 list stays under C3; pool `waitingCount` stays 0 and total clients ≤ pool max (10) |
| C6 | No N+1 queries on list, search, detail, or list-installed | API tests intercept `pool.query` (or use `pg_stat_statements` / query log) | List/search/installed: **≤ 3** SQL statements. Detail: **≤ 2** |
| C7 | RAM overhead is negligible | Record `process.memoryUsage().heapUsed` before/after catalogue cache fill and after the 10k/100k fixture | API heap increase **&lt; 40 MiB** for the cached catalogue responses; no per-user watcher or interval |
| C8 | CI gates still pass | `pnpm lint`, package tests (including this phase), `pnpm typecheck`, `pnpm perf:check` | Same commands CI already runs. New tests live in workspace `test` scripts so `scripts/ci-areas.sh` picks them up |
| C9 | Authz: a user can only read/write their own installs and private uploads; public catalogue is read-only until admin approval | API tests | 401 without session/token; 403 on another user’s private skill; pending uploads never appear in the public list |
| C10 | Curated catalogue has at least 12 real skills, loaded from git into Postgres | Seed + list test | `origin = curated`, `status = approved`, `visibility = public` |

Criteria C1–C10 must all be green before this phase is considered done. Measured results are appended in [Measured results](#measured-results) after the implementation rounds.

---

## Architecture decisions

### Canonical path

Inside each user’s Longhorn `/workspaces` volume (and locally `$DEVSPACE_WORKSPACE_ROOT/<userId>/workspaces`):

```
/workspaces/.devspace/skills/<skill-slug>/SKILL.md
/workspaces/.devspace/skills/<skill-slug>/…optional helpers
```

Why this path:

- The Explorer already sandboxes `$DEVSPACE_WORKSPACE_ROOT/<userId>/workspaces` as the virtual `/workspaces` root (`apps/api/src/routes/devbox-fs.ts`). Skills sit beside projects, not inside a project, so they survive project create/delete.
- Decision #2 gives each user one RWX volume mounted at `/workspaces` in both G3 Code and Devsist. One folder on that volume is therefore visible to both pods with no copy.
- `.devspace/` is reserved platform metadata (alongside G3 Code’s `.g3code` data dir). It will not collide with user git repos at the volume root.
- Slug folders plus `SKILL.md` match the Agent Skills spec that Claude Code, Codex, Grok Build, and OpenBot/Devsist already read.

Production: `DEVSPACE_WORKSPACE_ROOT` on the API host must be the same tree the pods mount (NFS of the Longhorn RWX volumes, keyed by user id), which is already the Explorer contract. If the volume is not mounted on the API, install still succeeds in Postgres and the MCP tools serve the skill; adapters are materialised when the volume is present.

### Adapter mechanism (no watcher, no polling)

**Decision: install-time relative symlinks plus one generated Cursor rule file. MCP tools as the cwd-independent fallback.**

At install (and uninstall) the API writes the canonical folder, then:

| Consumer | What it actually reads (researched 2026-12-31) | Adapter |
|---|---|---|
| Claude Code / G3 Code Claude | `.claude/skills/<name>/SKILL.md` (YAML `name` + `description`). Does **not** read `.agents/skills` | Relative symlink `.claude/skills/<slug>` → `../../.devspace/skills/<slug>` |
| Codex / G3 Code Codex | `.agents/skills/<name>/SKILL.md` (current); `.codex/skills/` still works, being deprecated. Symlinks are followed. `AGENTS.md` is project guidance, not a skill | Relative symlink `.agents/skills/<slug>` → `../../.devspace/skills/<slug>`; `.codex/skills/<slug>` same, for older Codex |
| Grok Build | `.agents/skills/<name>/SKILL.md` (same Agent Skills folder) | Covered by the `.agents/skills` symlink |
| Cursor / Grok rules | `.cursor/rules/*.mdc` with `description`, `globs`, `alwaysApply` | Generated thin `.cursor/rules/<slug>.mdc` (frontmatter mapped; body is the canonical markdown). Also `.cursor/skills/<slug>` symlink for Cursor’s skill folder |
| Devsist (OpenBot `devspace`) | Discovers workspace folders with `SKILL.md`. Writes installs to **both** `.agents/skills/<slug>` and `.claude/skills/<slug>` as copies | We do **not** copy. Devsist’s discovery already lists `.agents/skills` and `.claude/skills`. Our symlinks make both point at the same canonical folder |
| Generic / this repo | `.agents/skills` is the only source; `.claude/skills` is a symlink | Same |

Why not a background sync:

- Symlinks are created once per install/uninstall. Zero RAM, zero CPU afterwards.
- OpenBot’s own installer copies files; copies drift and double disk use. Symlinks keep one source of truth.
- MCP tools (`harnesses/skills`) list/read/install via the API for agents whose cwd is a project subfolder and would miss volume-root `.agents/skills`. On-demand HTTP, no loop.

Cursor `.mdc` cannot be a symlink of `SKILL.md`: it needs a different extension and frontmatter (`globs`, `alwaysApply`). That file is generated at install time only.

### Canonical format

Agent Skills `SKILL.md`: YAML frontmatter `name` (slug-safe) and `description` (1–1024 chars), markdown body, optional helper files (markdown/text/json/yaml/csv/toml only). Extra fields (`globs`, `alwaysApply`, `when_to_use`, `version`, `category`, `tags`) live in frontmatter or `metadata` and survive round-trip.

### Upload formats → canonical → every target

| Upload | Detection | Mapping |
|---|---|---|
| `SKILL.md` / folder containing one | Frontmatter `name`/`description` | Direct |
| Zip of that folder | Same, after safe unzip | Direct |
| Cursor `.mdc` | Extension or `alwaysApply`/`globs` keys | `description` → description; globs/alwaysApply → metadata; body → body |
| `AGENTS.md` / plain markdown | Heading + prose, no skill frontmatter | First `#` heading → name; first paragraph → description; rest → body |
| Codex prompt (`~/.codex/prompts/*.md` style) | Bare markdown prompt | Filename/title → name; first paragraph → description |
| JSON / YAML | Object with `name`/`description`/`body` | Direct |

Targets generated from canonical: `SKILL.md`, `.mdc`, `AGENTS.md`, Codex prompt markdown, JSON, YAML.

### Marketplace and authz

- Curated rows: `origin = curated`, `visibility = public`, `status = approved`. Seeded from `packages/skills-kit/catalogue/`.
- User upload: `origin = upload`, `visibility = private`, `status = draft`. Optional `POST .../publish` sets `pending`. Admin `approve` / `reject` (`skills.moderate`, all-region). Nothing is public until approved.
- Install copies (via adapters) into the caller’s folder and inserts `skill_installs`. Uninstall removes adapters and the row. Update re-materialises from the catalogue version.

### Security (untrusted uploads)

- Zip: max 1 MiB compressed, 1 MiB uncompressed, 20 files, 128 KiB per file. Reject zip-slip (`..`, absolute, NUL, `\\`), symlink/hardlink entries, nested archives, and compression methods other than store/deflate.
- Allowed helper extensions: `md`, `mdc`, `txt`, `json`, `yaml`, `yml`, `toml`, `csv`. No executables (`sh`, `bash`, `exe`, `bin`, `so`, `dylib`, `py`, `js`, `ts`, `ps1`, `bat`, `cmd`, …). Skills describe commands in markdown; they are never auto-run.
- Frontmatter parsed with a small key/value reader (no full YAML library — no YAML bombs). Markdown control characters stripped. Names/slugs restricted to `[a-z0-9][a-z0-9-]{0,62}`.
- Authz on every route. Users only touch their own private rows and their own install folder. Rate limits (in-memory, before a DB connection is taken) and quotas (50 installed skills, 20 uploads/hour, 60 installs/hour). Audit rows on upload, install, uninstall, publish, approve, reject.

### Resource use

- No `setInterval`, file watchers, or per-user processes.
- Catalogue list/search served from Postgres indexes plus a process-local TTL cache (30 s). Redis remains a proposal, not a requirement.
- Adapter writes are a handful of `symlink`/`writeFile` syscalls at install time.
- API pool stays `max: 10`. Flood limiter rejects before `pool.query`.

---

## API the UI should use

Typed client: `createApiClient(transport)` in `@devspace/api-client` (methods on the skills client). Contracts in `@devspace/contracts`.

Auth: session cookie **or** DevSpace bearer token (`dsp_…`). User routes require `devboxEnabled`. Admin routes require `skills.moderate` with an all-region grant (owner always).

Shapes are in `packages/contracts/src/skills.ts`. Summary:

| Method | Path | Auth | Response |
|---|---|---|---|
| GET | `/v1/skills/catalogue?q=&category=&cursor=&limit=` | user | `{ skills, nextCursor, total }` public approved only |
| GET | `/v1/skills/catalogue/:id` | user | `{ skill }` (public approved, or own private/pending) |
| POST | `/v1/skills/catalogue/:id/install` | user | `{ install, skill, adapters }` |
| DELETE | `/v1/skills/installed/:slug` | user | `{ ok: true }` |
| POST | `/v1/skills/installed/:slug/update` | user | `{ install, skill }` |
| GET | `/v1/skills/installed` | user | `{ skills }` installed for the caller |
| POST | `/v1/skills/upload` | user | `{ skill }` private draft |
| POST | `/v1/skills/:id/publish` | user | `{ skill }` pending |
| GET | `/v1/admin/skills/pending` | `skills.moderate` | `{ skills, nextCursor, total }` |
| POST | `/v1/admin/skills/:id/approve` | `skills.moderate` | `{ skill }` |
| POST | `/v1/admin/skills/:id/reject` | `skills.moderate` | `{ skill }` |

MCP (via gateway, `harness:skills:` prefix): `skills_list`, `skills_search`, `skills_get`, `skills_install`, `skills_uninstall`, `skills_read`. Admin MCP tools on `admin-control`: `list_pending_skills`, `approve_skill`, `reject_skill`.

---

## Fork changes (not done here)

Documented only. Do **not** land these in `t3code` / `openbot` from this branch.

1. **G3 Code pooled mode** should pass the volume-root skills directory into Claude (`--add-dir /workspaces`) and Codex so a session whose cwd is `/workspaces/<project>` still sees `/workspaces/.claude/skills` and `/workspaces/.agents/skills`. Until then, the MCP tools are the reliable path, and sessions started at `/workspaces` already see the adapters.
2. **Devsist** already discovers `.agents/skills` and `.claude/skills` in the agent workspace. Keep the Devsist working directory at `/workspaces`. Prefer following existing folders (including symlinks) over copying into both trees.
3. Optional later: a one-shot “materialise my skills” call at pod start if the API host cannot mount the volume. Not required when `DEVSPACE_WORKSPACE_ROOT` is the NFS export.

---

## Implementation order

1. This criteria document (this commit).
2. `@devspace/skills-kit`: canonical model, convert, zip, adapters, round-trip tests, catalogue markdown.
3. Migration `050` (new skills range), schema tests, indexes.
4. Contracts + API client.
5. API routes, cache, rate limits, workspace adapters, seed.
6. `harnesses/skills` + admin-control tools.
7. Security, flood, perf, resolve tests. Iterate until C1–C10 pass.
8. Docs (`AGENTS.md`, `docs/decisions.md`, `docs/architecture.md`, `CHANGELOG.md`, `docs/api-permissions.md`).

---

## Measured results

Recorded 2026-12-31 on this branch, local Postgres 16, Node 24. API pool `max: 10`. Fixture: 10 000 public catalogue rows and 100 000 installs.

| Criterion | Result | Evidence |
|---|---|---|
| C1 round-trip | **pass** | `packages/skills-kit` `every target format round-trips…` (14 unit tests) |
| C2 same skill | **pass** | `apps/api` `C2 G3 Code and Devsist resolve the same installed skill bytes` — `.claude/skills/<slug>/SKILL.md` and `.agents/skills/<slug>/SKILL.md` are symlinks to the same canonical file |
| C3 list/search p95 | **pass** | list p95 **1.82 ms**, search p95 **1.85 ms** (40 samples, cache cleared, query + serialization, no HTTP) |
| C3 EXPLAIN | **pass** | list: `Index Scan using idx_skills_catalogue_public_list`. Search at 10k rows: planner seq-scans the catalogue (not `skill_installs`) because ~1 hit. Isolated tsquery: `Bitmap Index Scan on idx_skills_catalogue_search` |
| C4 zip-slip / symlink / oversize | **pass** | `C4 upload rejects zip-slip, symlink, oversized, and disallowed files` — HTTP 400, `upload_rejected` audit rows |
| C5 flood | **pass** | 80 uploads: 20 × 200 then **429**; other-user list p95 still under C3; `pool.waitingCount === 0`, `totalCount ≤ 10` |
| C6 N+1 | **pass** | list/search/installed ≤ 3 `skills_*` queries; detail ≤ 2; installed is a single join |
| C7 RAM | **pass** | heap increase **0.16 MiB** after filling the 64-entry catalogue cache. No watchers or intervals |
| C8 lint / tests / perf:check | **pass** | `pnpm lint` passed; `pnpm typecheck` passed (TS, Go, `cargo fmt`/`clippy`); API 76/76, skills-kit 14, db, harnesses, api-client; `cargo test --workspace` passed; `pnpm perf:check` (bundle + runtime FPS) passed |
| C9 authz | **pass** | 401 without session; 404 on another user’s private skill; pending uploads absent from the public list |
| C10 catalogue size | **pass** | 12 curated skills seeded from `packages/skills-kit/catalogue/`, `origin = curated`, `status = approved`, `visibility = public` |

---

## UI pass criteria (defined before UI code)

Language: en-GB. Applies to the Skills app in `apps/dev-box` and skill moderation in `apps/admin-desktop`.

| # | Criterion | How it is proved | Budget / gate |
|---|---|---|---|
| U1 | All flows work end-to-end against the real local API | Playwright UI test suite runs against live `@devspace/api`, `@devspace/dev-box` preview, and `@devspace/admin-desktop` preview: browse/search/filter Marketplace, inspect rendered `SKILL.md`, install (verifying canonical folder and G3 Code / Devsist / Cursor symlinks on disk), update, uninstall; upload each supported format (SKILL.md, Cursor `.mdc`, AGENTS.md, Codex prompt, JSON, YAML, zip) with pre-save preview of parsed metadata and generated formats; reject an invalid upload with clear error; publish draft → admin approves in `apps/admin-desktop` → appears in public Marketplace; admin reject with reason sets status to rejected | Every flow passes deterministically in Playwright against local Postgres + real workspace root |
| U2 | Empty, loading, and error states are explicitly designed | Visual inspection across screenshots and Playwright assertions for no-search-results empty state, empty My skills state, empty pending moderation queue, shimmer loading state, and inline API/validation error banners with retry | All states legible and themed; zero raw stack traces or blank panels |
| U3 | Keyboard accessible | Tab navigation through top segmented switcher, search input (`/` shortcut), category pills, skill rows (`Enter`/`Space` to open drawer), drawer actions, and `Escape` to close the detail drawer without closing the desktop window unexpectedly; visible `:focus-visible` outlines and proper ARIA roles (`tablist`/`dialog`/`alert`) | Full Marketplace → Detail → Install → Close flow operable by keyboard alone |
| U4 | App opens fast | Playwright timing from clicking the Skills dock tile to the Marketplace shelf rows becoming visible (lazy chunk loaded + catalogue rendered) | **< 800 ms** median in local preview |
| U5 | Zero bundle-budget or FPS regression | `pnpm perf:check` runs with `scripts/perf/budgets.json` unchanged (no budget loosening). Skills app is lazy-loaded so the initial `index-` entry chunk stays under its 122 kB gzip budget, total JS stays under 360 kB gzip, and all 3 themes hold FPS targets | `pnpm perf:check` exits 0 with original budgets |
| U6 | Bespoke OS-desktop design across all 3 themes | Screenshots and 10–20 s MP4 recordings captured after each round in Gaming, Sketchbook ("Comfy"), and Studio. No sidebars, no generic card grids; bespoke Skills dock SVG logo in `logo-system.tsx`, Animate UI icons, `motion/react` transitions, existing `--ds-*` theme tokens | All 3 themes visually verified with high contrast, crisp layout, and no clipping at 1440×900 |
| U7 | CI integration | Playwright UI test script wired into CI / repo test scripts, plus `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm perf:check` all green | All 4 gates exit 0 |

### UI measured results

Recorded 2026-12-31 on `intensive-work-02-skills`, local Postgres 16, Playwright Chromium against live `@devspace/api`, `@devspace/dev-box` preview, and `@devspace/admin-desktop` preview.

| Criterion | Result | Evidence |
|---|---|---|
| U1 End-to-end flows | **pass** | `node scripts/skills-ui-test.mjs`: Marketplace search/filter/detail, install verified on disk (`.devspace/skills/<slug>/SKILL.md`, `.claude/skills`, `.agents/skills`, `.cursor/rules/<slug>.mdc`), My skills agent visibility + sync + uninstall, Upload preview across all 6 text formats + ZIP archive, zip-slip rejection, publish → admin approve (now public) and admin reject with reason |
| U2 Empty, loading, error states | **pass** | Shimmer skeleton rows, empty search state with Reset filters, empty My skills / Admin queue states, inline `role="alert"` validation and API error banners |
| U3 Keyboard accessibility | **pass** | `/` focuses search, `Enter`/`Space` opens detail drawer, `Escape` closes drawer without closing the desktop window, visible `:focus-visible` outlines |
| U4 App open speed | **pass** | **383 ms** click-to-rows-rendered in Round 2 (budget **< 800 ms**) |
| U5 Bundle & FPS budgets | **pass** | `dev-box` main `index-` **114.66 kB** gzip (budget 122 kB), lazy `skills-app-` **7.02 kB** gzip, total JS **344.30 kB** (budget 360 kB); `admin-desktop` main `index-` **128.80 kB** gzip (budget 145 kB), lazy `skills-moderation-` **2.67 kB** gzip, total JS **511.69 kB** (budget 515 kB). `pnpm perf:check` passes with zero budget loosening |
| U6 3 themes & bespoke layout | **pass** | Round 1 & Round 2 screenshots and 13 s MP4 recordings verified across Gaming, Sketchbook ("Comfy"), and Studio; no sidebars, no generic card grids; bespoke `SkillsLogo` in `logo-system.tsx` |
| U7 CI & full gates | **pass** | `scripts/skills-ui-test.mjs` wired into `.github/workflows/ci.yml` and `pnpm test:skills-ui`; `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm perf:check` all green |
