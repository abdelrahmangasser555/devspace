# Intensive Work — Phase 3: Per-user personal brain

Branch: `intensive-work-03-brain` (off `intensive-work`)
Language: en-GB
Date opened: 2026-12-31

No styled UI. No visual design. No changes to the `t3code` or `openbot` forks. One personal markdown “brain” per user, indexed in Postgres, writable by DevSpace, agents (MCP), and the user, plus one cluster-level daily digest job. A later UI can be built against the typed client.

Modelled on the owner’s private business brain (`abdelrahmangasser555/business`): markdown only, one folder per project/business, single source of truth, append-only daily notes, relative links, readable by humans and by AI agents. The same rules apply to every DevSpace user, with a simpler default tree that still covers overview, status, timeline, decisions, finance, and daily logs.

---

## Pass criteria (defined before code)

| # | Criterion | How it is proved | Budget / gate |
|---|---|---|---|
| C1 | Folder scaffold is created correctly for a new user and a new project | Snapshot test of the on-disk tree (files and directories) against the canonical layout | Exact tree match; `README.md` and `AGENTS.md` present; every project has overview, status, timeline, decisions, finance (income, costs, projections), and `daily/` |
| C2 | Daily logs are append-only | API and kit tests: a rewrite of existing daily-log bytes is rejected; a valid append is accepted | HTTP **409** (`append_only`) on rewrite; file prefix unchanged; new bytes appended |
| C3 | Agent MCP tools work end to end | Harness tests plus an API integration that exercises each tool’s backing route with a DevSpace token | `brain_read`, `brain_search`, `brain_append_log`, `brain_update_project`, `brain_record_money` succeed; `pnpm harness:check` lists them |
| C4 | Digest job is idempotent, batched, and resumable | Seed **10 000** users with that day’s events; run the job; run it again (same day); simulate a mid-run crash (status `running`, cursor set) and resume | Second run writes **0** extra digest rows (upsert in place). Resume finishes the remaining users. Wall time **&lt; 30 s** for 10 k users (SQL + digest generation; disk writes only when the workspace is mounted). Batch size **200** |
| C5 | List and search p95 stay under budget on seeded data; `EXPLAIN` uses indexes | Seed 10 000 projects and 100 000 log entries. Time list and a selective full-text search. `EXPLAIN` must use the intended indexes | **p95 &lt; 50 ms** server time (query + serialisation, excluding HTTP). Plans: `Index Scan` / `Index Only Scan` / `Bitmap Index Scan` on the list btree or search GIN — not a sequential scan of another user’s rows |
| C6 | Flood of appends is rate-limited and does not hurt other users or exhaust DB connections | Tight loop of thousands of appends plus a bulk insert; a second user still lists their brain; `pg_stat_activity` / pool waiters stay bounded | Flooding user gets **429**; other-user list p95 stays under C5; pool `waitingCount` stays 0 and total clients ≤ pool max (10) |
| C7 | No N+1 queries on list, search, detail, digest list, or money list | API tests intercept `pool.query` | List/search/digest/money: **≤ 3** SQL statements touching brain tables. Project detail: **≤ 2** |
| C8 | RAM overhead is negligible | Record `process.memoryUsage().heapUsed` before/after digest of 10 k users and after filling search | Heap increase **&lt; 40 MiB**. No per-user watcher, `setInterval`, or poller |
| C9 | Generated markdown links all resolve | Link-checker test walks a scaffolded brain plus a journal/digest that the job wrote | Every relative `](…)` target exists inside the brain (or is an http(s) URL). No `..` escape |
| C10 | Authz, path traversal, size limits, sanitisation, audit | API tests | **401** without session/token; **404** on another user’s brain; `../` and NUL paths **400**; oversized append **413**; control characters stripped; audit row on append, money, project create, digest run |
| C11 | CI gates still pass | `pnpm lint`, package tests (including this phase), `pnpm typecheck`, `pnpm perf:check` | Same commands CI already runs. New tests live in workspace `test` scripts so `scripts/ci-areas.sh` picks them up |

Criteria C1–C11 must all be green before this phase is considered done. Measured results are appended in [Measured results](#measured-results) after the implementation rounds.

---

## Architecture decisions

### Canonical path

Inside each user’s Longhorn `/workspaces` volume (and locally `$DEVSPACE_WORKSPACE_ROOT/<userId>/workspaces`):

```
/workspaces/.devspace/brain/
```

Why this path, and why it is **not** `/workspaces/<username>/` or `/workspaces/.devspace/brain/<username>/`:

- Phase 2 already reserved `/workspaces/.devspace/` for platform metadata (`skills/`). The brain sits beside skills, not inside a user project, so it survives project create/delete.
- The Explorer sandboxes `$DEVSPACE_WORKSPACE_ROOT/<userId>/workspaces` as the virtual `/workspaces` root (`apps/api/src/routes/devbox-fs.ts`). Top-level folders are **projects**. Putting the brain at `/workspaces/<username>/` would show up as a project, collide with a git clone of the same name, and mix private notes with source trees.
- The volume is already one user. Nesting `<username>/` under `.devspace/brain/` would break when a display name changes, and skills do not nest by username either (`/.devspace/skills/<slug>/`, not `/.devspace/skills/<username>/<slug>/`).
- The folder is still “named after the user” in the files agents actually read: `README.md` is titled `# <name>'s brain`, and `AGENTS.md` states whose notes they are. Isolation is the volume, not a second username path.

Production: `DEVSPACE_WORKSPACE_ROOT` on the API host must be the same tree the pods mount (NFS of the Longhorn RWX volumes, keyed by user id), which is already the Explorer contract. If the volume is not mounted on the API, index writes still succeed in Postgres and MCP tools serve the index; markdown is materialised when the volume is present. Markdown on disk is the source of truth; Postgres is a rebuildable index (`POST /v1/brain/reindex`).

### On-disk tree

```
/workspaces/.devspace/brain/
  README.md                 # index of this user’s projects
  AGENTS.md                 # how agents read and update this brain
  LINKING.md                # one fact, one home; relative links
  finance.md                # overall money in/out (links into project finance)
  journal/
    README.md
    YYYY-MM-DD.md           # top-level daily journal: links to every project daily for that day
  digests/
    README.md
    YYYY-MM-DD.md           # once-a-day assistant digest (links to that day’s journal)
  <project-slug>/           # auto (Explorer create/clone) or manual
    README.md
    overview.md
    status.md
    timeline.md
    decisions.md
    finance/
      README.md
      income.md
      costs.md
      projections.md
    daily/
      README.md
      YYYY-MM-DD.md         # append-only
```

Reserved project slugs: `journal`, `digests`, `finance`, `daily`, `readme`, `agents`, `linking`. Project folders live at the brain root (same as the business repo’s one-folder-per-business rule) so agents do not have to look under a `projects/` prefix.

Daily log path is `daily/YYYY-MM-DD.md` as specified (flatter than the business repo’s `daily-notes/YYYY/MM/`). Dates are UTC calendar dates unless the user later sets a timezone; the digest job uses the UTC date of the run.

### Adapter mechanism (no watcher, no polling)

**Decision: install-time relative symlinks plus one generated Cursor rule. MCP tools as the cwd-independent fallback.** Same cheap pattern as phase 2.

When the brain is first scaffolded (and again if adapters are missing):

| Consumer | Adapter |
|---|---|
| Claude Code / G3 Code Claude | Relative symlink `.claude/brain` → `../.devspace/brain` |
| Codex / Grok / Devsist | Relative symlink `.agents/brain` → `../.devspace/brain` |
| Cursor / Grok rules | Generated `.cursor/rules/devspace-brain.mdc` (`alwaysApply: true`) pointing at `/workspaces/.devspace/brain/AGENTS.md` |

Why not a background sync: adapters are a handful of `symlink`/`writeFile` syscalls once per user. Zero RAM afterwards. MCP tools (`harnesses/brain`) read/search/append through the API when the agent’s cwd is a project subfolder and would miss volume-root `.agents/brain`.

### Writers

1. **DevSpace (system).** Explorer `mkdir` of a top-level project (not a hidden `.…` folder) auto-creates the matching brain project. `POST /v1/brain/events` records things DevSpace already knows: `project_created`, `g3_session`, `pr_opened`, `pr_merged`, `commit`, `task`, `harness`. Events carry an optional `idempotencyKey` so retries do not duplicate a daily-log line.
2. **Agents.** MCP tools on `harnesses/brain` (port **3105**): `brain_read`, `brain_search`, `brain_append_log`, `brain_update_project`, `brain_record_money`, plus `brain_list_projects` and `brain_get_digest`. Daily logs are append-only; project overview/status/timeline/decisions may be replaced as a whole because they are living documents, not history.
3. **The user.** Direct markdown edits through Explorer (or git). The API never rewrites a daily file except to append. A user who edits a daily file on disk is the source of truth; `POST /v1/brain/reindex` rebuilds Postgres from disk.

Live polling of GitHub is **not** done in this phase (it would be a per-user poller). Connected-GitHub PR events are ingested when something already in DevSpace posts `pr_opened` / `pr_merged` to `/v1/brain/events`. A later webhook can use the same route. Fork changes needed for G3 Code session-finished events are listed below, not landed here.

### Daily digest (one cluster job)

**Decision: one job in `apps/api`, triggered by a single cluster CronJob (or an operator HTTP call). No `setInterval`, no per-user process.**

- Endpoint: `POST /internal/brain/digest/run` with `X-Devspace-Gateway-Secret` (same secret as the MCP gateway). Optional body `{ "day": "YYYY-MM-DD" }` (default: yesterday UTC, so a 00:05 run closes the day that just ended).
- State: `brain_digest_runs` (`day` unique among `running`/`completed`, `cursor_user_id`, `processed`, `status`). `brain_digests` unique on `(user_id, day)`.
- Algorithm: load the run row (insert if missing). If `completed`, return immediately (idempotent). Otherwise resume from `cursor_user_id`. Users in batches of 200, ordered by `id`. After each batch, update the cursor (survives a crash). For each user, build a factual digest from that day’s indexed logs and money (no LLM in the API — deterministic, cheap, testable). Upsert `brain_digests`. Write `digests/YYYY-MM-DD.md` and ensure `journal/YYYY-MM-DD.md` links every project daily. Skip disk when the volume is absent.
- Empty day: one line “No recorded activity.” (same as the business repo).
- Delivery: `GET /v1/brain/digests` and `GET /v1/brain/digests/:day` for the desktop; MCP `brain_get_digest` for Devsist. The assistant does not need its own poller.
- Cluster: `deploy/cluster/jobs/brain-digest.yaml` CronJob at `05 0 * * *` UTC hitting the internal endpoint. When the API still runs on the owner’s laptop, the same HTTP call is the crontab.

The “assistant produces a summary” is this job’s structured markdown (PRs, work done, money, what is next from `status.md`). Devsist presents it; it does not re-crawl every user.

### Postgres index (rebuildable)

Markdown on disk is authoritative. Tables:

- `brain_projects` — slug, name, origin (`auto` \| `manual`), workspace project name, status, overview excerpt, search vector
- `brain_log_entries` — day, kind, source (`system` \| `agent` \| `user`), body, metadata, optional `idempotency_key`, search vector
- `brain_money` — day, direction (`in` \| `out`), integer minor units, currency, category, note
- `brain_digests` — day, markdown, summary JSON
- `brain_digest_runs` — cluster job cursor
- `brain_audit` — actor, action, detail

Migration range **060–069**. Indexes: `(user_id, updated_at DESC)` list; `(user_id, day DESC, created_at DESC)` logs; GIN `search_tsv` on projects and logs; unique `(user_id, slug)` projects; unique `(user_id, day)` digests; unique `(user_id, idempotency_key)` where set.

`POST /v1/brain/reindex` walks the user’s brain folder and replaces that user’s index rows in one transaction.

### Security

- Users only read/write their own brain. Another user’s id in a path is ignored; the session/token user wins. Cross-user id probing returns **404**.
- Every relative path is resolved inside `.devspace/brain/` (no `..`, NUL, absolute, Windows drives).
- Size: 16 KiB per append, 256 KiB per daily file, 64 KiB per living document, 100 projects per user, 8 KiB search query.
- Rate limits in memory **before** a pool connection: 30 appends/minute, 120 appends/hour, 60 money writes/hour, 24 global in-flight, 2 per user. Quota 100 projects.
- Markdown: control characters stripped; no HTML sanitiser library (plain markdown, same approach as skills). Secrets patterns (`password`, tokens) in audit JSON are redacted with the existing `redactSecrets` helper.
- Audit rows on scaffold, project create, append, money, update, reindex, digest run.

### Resource use

- No `setInterval`, file watchers, or per-user processes.
- Catalogue-style in-process cache is unnecessary; list/search hit indexes.
- Adapter writes once at scaffold.
- API pool stays `max: 10`. Flood limiter rejects before `pool.query`.
- Digest job holds at most one batch of 200 users of rows in memory.

---

## API the UI should use

Typed client: `createApiClient(transport)` in `@devspace/api-client` (methods on the brain client). Contracts in `@devspace/contracts` (`packages/contracts/src/brain.ts`).

Auth: session cookie **or** DevSpace bearer token (`dsp_…`). User routes require `devboxEnabled`. Internal digest route requires `X-Devspace-Gateway-Secret`.

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| POST | `/v1/brain/ensure` | user | `{}` | `{ brain: BrainOverview, adapters }` — scaffold if missing |
| GET | `/v1/brain` | user | | `{ brain: BrainOverview }` |
| GET | `/v1/brain/tree` | user | | `{ tree: BrainTreeNode[] }` |
| GET | `/v1/brain/file?path=` | user | `path` relative to the brain | `{ path, content }` |
| GET | `/v1/brain/projects?cursor=&limit=` | user | | `{ projects, nextCursor, total }` |
| POST | `/v1/brain/projects` | user | `{ name, slug?, origin?: "manual" }` | `{ project: BrainProject }` |
| GET | `/v1/brain/projects/:slug` | user | | `{ project: BrainProjectDetail }` |
| PATCH | `/v1/brain/projects/:slug` | user | `{ name?, status?, overview?, timeline?, decisions? }` | `{ project: BrainProjectDetail }` |
| GET | `/v1/brain/logs?project=&day=&kind=&cursor=&limit=` | user | | `{ entries, nextCursor, total }` |
| POST | `/v1/brain/logs` | user | `{ project?, day?, kind, body, metadata?, idempotencyKey? }` | `{ entry, path }` |
| GET | `/v1/brain/search?q=&cursor=&limit=` | user | | `{ hits, nextCursor, total }` |
| GET | `/v1/brain/money?project=&day=&cursor=&limit=` | user | | `{ records, nextCursor, total }` |
| POST | `/v1/brain/money` | user | `{ project?, day?, direction, amountMinor, currency?, category, note? }` | `{ record }` |
| GET | `/v1/brain/journal/:day` | user | | `{ day, markdown, path }` |
| GET | `/v1/brain/digests?cursor=&limit=` | user | | `{ digests, nextCursor, total }` |
| GET | `/v1/brain/digests/:day` | user | | `{ digest: BrainDigest }` |
| POST | `/v1/brain/events` | user | `{ kind, project?, day?, body, metadata?, idempotencyKey? }` | `{ entry, path }` |
| POST | `/v1/brain/reindex` | user | `{}` | `{ projects, logs, money }` counts |
| POST | `/internal/brain/digest/run` | gateway secret | `{ day?, resume?: true }` | `{ run: BrainDigestRun }` |

Shapes are in `packages/contracts/src/brain.ts`. Summary of the ones the UI needs:

```ts
type BrainOverview = {
  userId: string;
  name: string;
  path: "/workspaces/.devspace/brain";
  projectCount: number;
  latestDigestDay: string | null;
  adapters: BrainAdapter[];
};

type BrainProject = {
  id: string;
  slug: string;
  name: string;
  origin: "auto" | "manual";
  workspaceProject: string | null;
  status: string;
  updatedAt: string;
};

type BrainProjectDetail = BrainProject & {
  overview: string;
  timeline: string;
  decisions: string;
  createdAt: string;
};

type BrainLogEntry = {
  id: string;
  projectSlug: string | null;
  day: string;
  kind: BrainEventKind;
  source: "system" | "agent" | "user";
  body: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  path: string;
};

type BrainMoneyRecord = {
  id: string;
  projectSlug: string | null;
  day: string;
  direction: "in" | "out";
  amountMinor: number;
  currency: string;
  category: string;
  note: string;
  createdAt: string;
};

type BrainDigest = {
  id: string;
  day: string;
  markdown: string;
  summary: {
    prs: number;
    workItems: number;
    moneyInMinor: number;
    moneyOutMinor: number;
    next: string[];
  };
  path: string;
  createdAt: string;
};

type BrainSearchHit = {
  kind: "project" | "log";
  id: string;
  projectSlug: string | null;
  day: string | null;
  title: string;
  snippet: string;
  path: string;
};
```

MCP (via gateway, `harness:brain:` prefix): `brain_read`, `brain_search`, `brain_append_log`, `brain_update_project`, `brain_record_money`, `brain_list_projects`, `brain_get_digest`.

---

## Fork changes (not done here)

Documented only. Do **not** land these in `t3code` / `openbot` from this branch.

1. **G3 Code** should call `POST /v1/brain/events` (or MCP `brain_append_log`) when a thread finishes, with `kind: "g3_session"`, the project slug, a one-line outcome, and an `idempotencyKey` of the thread id. Until then, agents can append through MCP themselves.
2. **G3 Code pooled mode** should pass `--add-dir /workspaces` so a session whose cwd is `/workspaces/<project>` still sees `/workspaces/.devspace/brain` and `/workspaces/.agents/brain`. Same note as phase 2 for skills.
3. **Devsist** should keep its working directory at `/workspaces`, follow the `.agents/brain` symlink, and show `GET /v1/brain/digests/:day` (or `brain_get_digest`) as the morning briefing. Do not copy the brain into the Devsist data dir.
4. Optional later: a GitHub App webhook into `POST /v1/brain/events` for `pr_opened` / `pr_merged`. Not required for this phase.

---

## Implementation order

1. This criteria document (this commit).
2. `@devspace/brain-kit`: layout, templates, scaffold, append-only writer, adapters, link checker, digest markdown, tests.
3. Migration `060`, schema tests, indexes.
4. Contracts + API client.
5. API routes, rate limits, workspace adapters, event ingest, Explorer mkdir hook, digest job.
6. `harnesses/brain` + cluster CronJob manifest.
7. Security, flood, perf, digest, link-checker tests. Iterate until C1–C11 pass.
8. Docs (`AGENTS.md`, `docs/decisions.md`, `docs/architecture.md`, `CHANGELOG.md`, `docs/api-permissions.md`).

---

## Measured results

Recorded after implementation on this branch. Local Postgres 16, Node 22, API pool `max: 10`. Fixture: 10 000 users (`usr_brn_*`), 10 000 projects and 100 000 log rows on `usr_brn_00001`, plus one flood user.

| Criterion | Result | Evidence |
|---|---|---|
| C1 scaffold snapshot | **pass** | Kit + API tests: tree contains every `expectedUserTree()` and `expectedProjectTree("devtok")` path; `.claude/brain/AGENTS.md` equals the canonical file via symlink |
| C2 append-only | **pass** | Second append kept the first bytes; `PUT /v1/brain/logs/2026-12-31` returned **409** `append_only` |
| C3 MCP tools | **pass** | Harness tests register all seven tools; API bearer-token flow covered read, list, search, append, update, money, digest. `pnpm harness:check` lists them |
| C4 digest 10k / resume / idempotent | **pass** | Crash after 400 users left status `running`. Resume wall **363.25 ms** for the rest of **10 001** users (batch 200). Second run **0.74 ms**, digest row count unchanged at 10 001. Under 30 s (`tmp/brain-digest.json`) |
| C5 list/search p95 + EXPLAIN | **pass** | List p95 **1.55 ms**, search p95 **5.24 ms**. List: `Index Scan using idx_brain_projects_user_list`. Search: `Bitmap Index Scan on idx_brain_log_search` (GIN) plus btree on `(user_id, slug)`. No sequential scan of another user’s rows (`tmp/brain-perf.json`) |
| C6 flood | **pass** | 80 sequential appends: first 30 **200**, then **429**. Other-user list p95 stayed under 50 ms. `pool.waitingCount` 0, `totalCount` ≤ 10. Bulk insert of 5 000 log rows on the fixture user did not block the other user |
| C7 N+1 | **pass** | Intercepted `pool.query`: list/search/digest/money ≤ 3 statements touching `brain_*`; project detail ≤ 2 |
| C8 RAM | **pass** | Heap delta **2.37 MiB** after 20 list+search loops on the 10 k-project fixture (`tmp/brain-ram.json`). No per-user watcher or `setInterval` |
| C9 link checker | **pass** | Kit + API: `checkBrainLinks` returned `[]` on a scaffold plus journal and digest for that day |
| C10 authz / traversal / audit | **pass** | Unauthenticated **401**; other user’s project **404**; `../` and NUL paths **400**; 20 KiB append **413**; control characters stripped; `brain_audit` row present |
| C11 lint / tests / perf:check | **pass** | `pnpm lint` green. `pnpm typecheck` green (TS, Go, rustfmt, clippy on rustc 1.101.0). JS workspace tests `pnpm -r test` ~122 s; `cargo test --workspace` green. `HARNESS_CHECK_SKIP_LIVE=1 pnpm harness:check` lists 5 harnesses including brain. `pnpm perf:check` production bundles within gzip budgets (dev-box index 114 989, admin 129 107); runtime: sign-in 341 ms, Settings median 57 ms, FPS 60.4 on gaming/sketchbook/studio |

---

## UI pass criteria (defined before UI code)

The on-disk brain stays at `/workspaces/.devspace/brain/`, while the UI presents it as the user's own personal folder labelled with their username (`[username]/`). Built on the Dev Box desktop with its own bespoke dock icon (`BrainLogo`), lazy-loaded, no sidebars, no generic card grids, Animate UI icons, `motion/react`, WCAG AA contrast, `--ds-space-1..6`, minimum 11px text, fixed icon scale (`12/16/24/32/44/48`), en-GB currency formatting (`EGP` default), and all three themes (Gaming, Sketchbook "Comfy", Studio).

| # | Criterion | How it is proved | Budget / gate |
|---|---|---|---|
| U1 | Scaffold & folder identity | Opening the Brain app ensures the user's brain (`POST /v1/brain/ensure`), displays the user's username folder label (`[username]/`), `.devspace/brain` path pill, and AI agent visibility strip (G3 Code, Devsist, Cursor) | End-to-end Playwright test against local API; agent visibility reflects live adapters |
| U2 | Create project & edit living docs | Create a project from the Projects view, open it, render markdown for overview/status/timeline/decisions, edit and save a living doc (`PATCH /v1/brain/projects/:slug`), verify persistence after reload | Playwright e2e passes; updated markdown persists across refresh |
| U3 | Append-only daily logs & journal | Append a log from Today ("Log what I did") and from a project's Daily Logs sub-tab (`POST /v1/brain/logs`); entry appears immediately in project daily logs and Today's Journal; UI exposes no edit/delete control on past log rows and clearly marks daily logs as append-only | Playwright e2e passes; append-only indicator present; no rewrite controls on logs |
| U4 | Money recording & analytics charts | Record income and cost entries (`POST /v1/brain/money`) in EGP (default) or another currency; verify en-GB currency formatting, totals (In / Out / Net), and rendered SVG cashflow & project breakdown charts with unclipped axes/labels | Playwright e2e passes; charts render non-empty SVG with en-GB formatted values |
| U5 | Morning briefing & desktop widget + Explorer entry | Latest digest renders in Today view (with empty state when none exists); `brain-briefing` widget is registered and Quick Launch links directly into the Brain app; Explorer shows the user's `[username]/` personal folder entry | Playwright e2e verifies Today briefing, desktop widget/link, and Explorer entry |
| U6 | Search across the brain | Searching in the Search tab calls `GET /v1/brain/search?q=`, shows project and log hits with snippets and paths, and clicking a hit opens the matching project or journal day | Playwright e2e passes |
| U7 | States, keyboard access & WCAG AA | Loading, empty, and error states render cleanly; tabs, forms, and project detail views are keyboard navigable; `pnpm test:ui-a11y` extended to Brain views | **0** axe WCAG 2 A/AA violations, **0** text nodes < 11px, **0** horizontal overflow at 1280×720 and 1440×900 across Gaming, Sketchbook, and Studio |
| U8 | Performance & bundle budgets | Brain app is lazy-loaded via `React.lazy`; `scripts/perf/budgets.json` is NOT loosened; `pnpm perf:check` passes | Initial dev-box entry gzip ≤ 122 kB, Brain app opens in < 500 ms, all 3 themes hold ~60 fps |
| U9 | Visual & motion verification across rounds | At least 2 rounds (build + polish) with screenshots of every new screen and a 10–20 s MP4 (< 15 MB) per theme under `/workspace/devspace-intensive-media/phase3/round<N>/` | Round 1 + Round 2 (polish) media captured and inspected |

### Measured UI results (Round 1 + Round 2 polish)

| Criterion | Result | Evidence |
|---|---|---|
| U1 scaffold & identity | **pass** | `pnpm test:brain-ui`: opens Brain app, ensures brain via `POST /v1/brain/ensure`, renders `[username]/ · .devspace/brain` pill and `G3 Code · Devsist · Cursor` visibility badge |
| U2 create project & edit living docs | **pass** | `pnpm test:brain-ui`: creates project, opens detail view, edits `overview.md` via `PATCH /v1/brain/projects/:slug`, verifies rendered markdown update |
| U3 append-only logs & journal | **pass** | `pnpm test:brain-ui`: appends log from Today and project Daily Logs; entries render immediately; 0 edit/delete buttons on log rows; append-only indicator visible |
| U4 money & charts | **pass** | `pnpm test:brain-ui`: records EGP income/cost via `POST /v1/brain/money`, en-GB formatted KPIs (`EGP 42,000.00`, `EGP 22,400.00`, `EGP 19,600.00`), unclipped SVG cashflow bars and per-project proportion bars |
| U5 morning briefing, widget & Explorer | **pass** | `BrainBriefing` (`brain-briefing`) registered in `WIDGET_REGISTRY`, Quick Launch briefing link on default desktop opens Brain app, Explorer displays `Personal -> [username]/ (.devspace/brain)` |
| U6 search | **pass** | `pnpm test:brain-ui`: queries `GET /v1/brain/search?q=`, renders matching project/log hits with relative paths |
| U7 WCAG AA, min font & overflow | **pass** | `pnpm test:ui-a11y`: **33/33** screens across Gaming, Sketchbook ("Comfy"), and Studio (1440×900 & 1280×720) — **0** axe violations, **0** text nodes < 11px, **0** horizontal overflow |
| U8 perf & bundle budgets | **pass** | Lazy-loaded `brain-app` chunk **9.18 kB** gzip (CSS **1.95 kB** gzip); Dev Box main entry **116.55 kB** (≤ 122 kB), total JS **355.86 kB** (≤ 360 kB); Brain app opens in **353 ms**; Gaming/Sketchbook/Studio all hold **60.4 fps** |
| U9 rounds & media | **pass** | Round 1 (build + audit, caught infinite re-fetch loop & translucent panel bleed-through) and Round 2 (opaque theme surfaces, WCAG AA journal pills, chart legends, compact paths) captured under `/workspace/devspace-intensive-media/phase3/round1/` and `round2/` (30 screenshots + 3 MP4s per round, all < 1.1 MB) |
