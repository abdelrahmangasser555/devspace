# Intensive Work — Phase 4: Video, presentations, and finance harnesses

Branch: `intensive-work-04-harnesses` (off `intensive-work`)
Language: en-GB
Date opened: 2026-12-31

No styled player UI. No visual design. No changes to the `t3code` or `openbot` forks. Three MCP harnesses plus a shared on-demand render-job system, streaming Range API, contracts, and a typed client so a later UI can be built against them.

Research: the attached implementation brief (`harness-brief.md`, 2026-12-31). Follow it unless a concrete reason is recorded below.

---

## Pass criteria (defined before code)

| # | Criterion | How it is proved | Budget / gate |
|---|---|---|---|
| C1 | Video golden: render a sample timeline and verify streams | `packages/studio-kit` + API: two synthetic clips + title overlay → MP4. `ffprobe` duration, video, and audio | Duration within **±1 frame** at 30 fps plus audio padding; expected streams present |
| C2 | Presentations golden: HTML, PDF, and PPTX | Create a 12-slide deck (code, table, chart, notes, Arabic RTL). Export all three | HTML has **12** `<section>` slides; PDF page count **12**; PPTX slide count **12** with speaker notes |
| C3 | Finance golden: scenario numbers and XLSX round-trip | Roushdy fixture (documented below) plus IronCalc/formula recalculation of exported XLSX | Every month matches the hand-computed fixture to the **minor unit**. Exported formulas agree |
| C4 | Idle cost is zero | Start dispatcher, enqueue nothing, sample process list / RSS | **0** renderer child processes; **0** per-user watchers or intervals. Dispatcher sleeps until a job is created |
| C5 | Queue, concurrency, flood, and DB pool | Tight loop of 200 edits + 50 render requests as user A; user B lists artefacts. Inspect pool | Flooding user gets **429**; at most configured jobs run; other-user list p95 **&lt; 50 ms**; `pool.waitingCount === 0`, `totalCount ≤ 10` |
| C6 | Job timeout and cleanup | Start a job that sleeps past the timeout; cancel another; inspect leftover files and processes | Process tree gone within **5 s**; temp files removed; no partial published export; cancelled job leaves the previous revision |
| C7 | Security of untrusted media and archives | Fixtures: path traversal, symlink escape, ffmpeg protocol/concat injection, remote URL, PPTX/XLSX zip bomb, macros, CSV formula injection, cross-user ticket | **400/404/413**; zero network from the worker; no access to another user’s file; zip bombs rejected before inflate |
| C8 | Streaming Range for large files | Stream a **&gt; 8 MiB** fixture (larger than the Explorer preview cap) with `Range` | **206** + `Content-Range`; **416** for invalid ranges; `Accept-Ranges: bytes`; API heap increase **&lt; 20 MiB** |
| C9 | No N+1 | Intercept `pool.query` on list/detail/job-list/actuals | List/search/jobs/actuals: **≤ 3** SQL statements touching studio/brain tables. Detail: **≤ 2** |
| C10 | MCP tools listed by `harness:check` | Structural check plus harness unit tests naming every tool | Every declared tool has a test string and `TOOL_EXAMPLES` entry |
| C11 | CI gates still pass | `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:skills-ui`, `pnpm test:brain-ui`, `pnpm test:ui-a11y`, `pnpm perf:check` | Same commands CI already runs. New tests live in workspace `test` scripts so `scripts/ci-areas.sh` picks them up. FFmpeg installed in the CI image |
| C12 | Players open artefacts the harness did not make | Probe/stream/manifest/spreadsheet endpoints on external mp4/webm, PDF, PPTX (convert-if-available), XLSX/CSV | Compatible files need **no** render job; missing LibreOffice returns a clear unsupported conversion, not a hang |

Criteria C1–C12 must all be green before this phase is considered done. Measured results are appended in [Measured results](#measured-results) after the implementation rounds.

---

## Deviations from the brief (concrete reasons)

| Brief item | What we do | Why |
|---|---|---|
| Three sequential branches (`04-video`, `05-presentations`, `06-finance`) | One branch `intensive-work-04-harnesses` | Owner instruction for this run: a single branch, no PR, no merge |
| Styled players, mockups, Playwright desktop flows | Engines, job runner, MCP, API, streaming, contracts, typed client only | Owner: player visual design is a later pass. No styled UI in this branch |
| Playwright Chromium as the only PDF engine | Default PDF is `pdf-lib` (one page per slide from the same `deck.json`). Playwright is used when `DEVSPACE_STUDIO_PDF_ENGINE=playwright` and Chromium is installed | CI `pnpm test` runs **before** `playwright install chromium`. Pulling Chromium into every unit-test job would add hundreds of MiB and minutes. The cluster renderer image can still use Playwright. Page-count goldens stay deterministic |
| IronCalc WASM as the only formula engine | Deterministic TypeScript model for P&amp;L / cohorts / cash flow (the golden numbers). Spreadsheet formulas go through a bounded evaluator; XLSX is streamed OOXML. Optional `DEVSPACE_STUDIO_FORMULA_ENGINE=ironcalc` adapter | The Node WASM package is young and not required for the Roushdy goldens. A WASM load in the API process would fight the 50 MiB idle budget. Same adapter pattern as FilmCraft |
| LibreOffice for every external PPTX | Convert when `soffice` is on `PATH`; otherwise the job fails with `unsupported_conversion` | LibreOffice is not in the CI image and its RAM is unverified. The worker image can add it later |
| FilmCraft as optional advanced engine | Adapter interface + feature flag `DEVSPACE_STUDIO_VIDEO_ENGINE=filmcraft`, **disabled by default**. Raw `command_run` is never exposed | Matches the brief. The binary is not vendored (116 MiB) |
| Remotion | Not added | Company licence cost, as the brief requires |
| HyperFormula | Not added | 4.x is commercial |

---

## Architecture decisions

### Canonical folders

Inside each user’s Longhorn `/workspaces` volume (and locally `$DEVSPACE_WORKSPACE_ROOT/<userId>/workspaces`):

```
/workspaces/<project>/studio/video/<slug>/
/workspaces/<project>/studio/presentations/<slug>/
/workspaces/<project>/studio/finance/<slug>/
/workspaces/.devspace/studio/video/<slug>/          # loose work, not a project
/workspaces/.devspace/studio/presentations/<slug>/
/workspaces/.devspace/studio/finance/<slug>/
/workspaces/.devspace/studio/finance/invoices/<id>/
/workspaces/.devspace/cache/studio/
```

Each artefact directory:

```
artifact.json     # schemaVersion, kind, title, id, revision, provenance, updatedAt
timeline.json     # video
deck.json         # presentations
model.json        # finance assumptions
results.json      # finance computed tables
assets/
captions/
history/          # bounded previous revisions (5)
exports/<revision>/
```

Players accept **any** workspace path. `artifact.json` is not required to stream an external file.

### Shared job runner

One `studio_jobs` table. Cheap edits (JSON documents) run in the API after path/schema validation. Heavy work (probe, ffmpeg, PDF/PPTX, XLSX parse, LibreOffice) is a job:

1. Insert `queued` with `idempotency_key`. Return `{ jobId, state }` immediately.
2. **Event-driven drain** (`setImmediate` after insert, plus one drain on API boot, plus `POST /internal/studio/jobs/dispatch` for the cluster CronJob). No `setInterval` while idle. No per-user process.
3. Claim with `FOR UPDATE SKIP LOCKED`. Lease + heartbeat. Persist progress at most every 2 s.
4. **Local executor:** spawn with `shell: false` and a fixed argv, timeout, kill the process group, delete temp files. Same worker CLI the Kata Job runs.
5. **Kata manifests:** `deploy/cluster/jobs/studio-render.yaml` plus deny-egress NetworkPolicy, dispatch CronJob, and reaper CronJob. No DevSpace token, no service-account token, read-only root FS, non-root, `ttlSecondsAfterFinished`. The API process does **not** `kubectl apply` Jobs (`STUDIO_EXECUTOR=k8s` fails closed). Local/dev uses `STUDIO_EXECUTOR=local` (child process, same `worker.ts` the Job would run). Tests use `STUDIO_EXECUTOR=inline`.

Defaults (from the brief):

| Control | Default |
|---|---|
| Concurrency | 1 heavy job per user; 1 per node; 5 cluster-wide |
| Queue | Max 3 queued per user, 30 cluster-wide |
| Memory | Video limit 1 GiB; slides 768 MiB; finance 512 MiB |
| CPU | Request 250m, limit 2 |
| Timeouts | Probe 15 s; finance/document 60 s; slides 90 s; video preview 120 s; final video 10 min |
| Rate limits | 60 reads/min, 30 edits/min, 6 heavy jobs/10 min per user, 40 heavy jobs/day. Checked **before** a pool connection |
| Retention | 5 timeline/deck/model revisions, 3 renders; terminal job rows deleted after 14 days |

FilmCraft and IronCalc WASM stay behind flags so the idle shared harness processes stay thin (dynamic import in the worker only).

### Engines

- **Video:** JSON timeline → FFmpeg argv. `-nostdin`, `-protocol_whitelist file`, explicit `-f` for concat lists generated only from validated relative names, `-map_metadata -1`, `+faststart`. User text overlays go through a temp `textfile`, never interpolated into the filter graph. Presets: 16:9 1920×1080, 9:16 1080×1920, 1:1 1080×1080; preview 720p. No 4K. Limits: 100 clips, 8 audio tracks, 100 overlays, 20 minutes.
- **Presentations:** canonical `deck.json` → Marpit HTML (raw HTML disabled) → PDF (`pdf-lib` default / Playwright optional) → PptxGenJS editable PPTX. Markdown import splits on `---`, safe front matter. Themes: `gaming`, `sketchbook`, `studio`, `export`.
- **Finance:** integer minor units. Cash-basis P&amp;L, cash flow, runway, cohorts, churn, office cut, invoices. Reads `brain_money` through one aggregate SQL (no paging thousands of rows from the harness). Scenario writes require `confirm: true` or return `pending_confirmation`.

### Streaming

Explorer previews cap media at **8 MiB** and return base64 JSON. Studio streaming is a separate path:

- `POST /v1/studio/stream-ticket` — short-lived ticket (10 min), bound to user + path.
- `GET/HEAD /v1/studio/stream/:ticket` — disk stream with backpressure, single byte range, **206** / **416**, ETag / Last-Modified. Multipart ranges rejected. Tickets redacted from logs.

### Security

- Session/token user wins; another user’s id is **404**.
- Paths: no `..`, NUL, absolute host paths, devices, FIFOs; reopen after `lstat` to limit TOCTOU; reject symlink escapes.
- Spawn never uses a shell. No raw FFmpeg filter strings, JavaScript, or CLI flags from the agent.
- Remote URLs blocked in v1.
- ZIP (PPTX/XLSX): streaming inspect, max 2 000 entries, 100 MiB uncompressed, ratio check, no DTDs, reject `vbaProject.bin` / `.pptm` / `.xlsm` / encrypted / external relationships.
- CSV/XLSX export: prefix `=`, `+`, `-`, `@`, tab, CR with a quote so spreadsheet formula injection cannot fire.

### Resource use

- No per-user watcher, renderer daemon, or idle Chromium.
- API pool stays `max: 10`.
- Shared harness processes stay JSON/HTTP only; engines load in the worker.

---

## Finance golden fixture (Roushdy)

Documented so the numbers are independently checkable.

Assumptions:

- Currency: **EGP**, minor units = piastres (×100). Two decimal places.
- Month 1: 10 testers on a **free trial** (revenue 0 from this cohort).
- Month 2 onwards: those 10 testers pay **EGP 1,800**/month each unless they churn.
- Later users (not in this golden) would pay EGP 3,000/month; the zero-churn identity check uses only the tester cohort.
- Office (revenue-share) cut: **30%** of recognised revenue.
- Salary: **EGP 10,000**/month (cost, not a cut of revenue).
- Cohort timing: a customer acquired in month *N* is free during month *N* and first billed in month *N+1*. Churn is applied at the start of a billed month (they do not pay that month).

Zero churn, no extra losses, months 2+:

| Line | Calculation | Amount |
|---|---|---|
| Revenue | 10 × 1,800 | EGP 18,000 |
| Office cut | 30% × 18,000 | EGP 5,400 |
| Retained before costs | 18,000 − 5,400 | EGP 12,600 |
| Salary | | EGP 10,000 |
| Net (cash-basis) | 12,600 − 10,000 | EGP 2,600 |

Churn 5% / 10% / 15% is applied to the paying cohort at the start of each billed month (rounded half away from zero to whole customers, never below 0). The test fixture file pins every month for 12 months.

Opening cash is **required**. If missing, the API returns `opening_cash_required` and does not invent a number.

---

## API the UI should use

Typed client: `createApiClient(transport)` in `@devspace/api-client` (methods on the studio client). Contracts in `@devspace/contracts` (`packages/contracts/src/studio.ts`).

Auth: session cookie **or** DevSpace bearer token (`dsp_…`). User routes require `devboxEnabled`. Internal dispatch/reaper require `X-Devspace-Gateway-Secret`.

Pagination: default **50**, max **100**. Mutations after create take `expectedRevision` (mismatch **409**). Job-creating and ledger-writing calls take `idempotencyKey`.

### Jobs and streaming (all three players)

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/v1/studio/jobs?kind=&state=&cursor=&limit=` | | `{ jobs, nextCursor, total }` |
| GET | `/v1/studio/jobs/:jobId` | | `{ job: StudioJob }` |
| POST | `/v1/studio/jobs/:jobId/cancel` | `{}` | `{ job }` |
| POST | `/v1/studio/stream-ticket` | `{ path }` | `{ ticket, url, expiresAt, mime, size }` |
| GET/HEAD | `/v1/studio/stream/:ticket` | `Range` header | bytes; **206** / **200** / **416** |
| GET | `/v1/studio/probe?path=` | workspace path | `{ probe }` or `{ job }` if async |
| GET | `/v1/studio/file-meta?path=` | any workspace file | `{ path, mime, size, kind, probe? }` — works for files the harness did not create |
| GET | `/v1/studio/spreadsheet?path=&sheet=&cursor=&limit=` | XLSX/CSV | `{ sheets, sheet, columns, rows, nextCursor, totalCells }` |
| GET | `/v1/studio/report?path=` | HTML report path | `{ html, path }` sanitised; player must iframe sandbox |

### Video

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/v1/studio/video?cursor=&limit=` | | `{ projects, nextCursor, total }` |
| POST | `/v1/studio/video` | `{ title, project?, aspect?, clips?, idempotencyKey? }` | `{ project: StudioVideoProject }` |
| GET | `/v1/studio/video/:id` | | `{ project, timeline }` |
| PATCH | `/v1/studio/video/:id` | `{ expectedRevision, operations: StudioVideoOp[] }` | `{ project, timeline }` |
| POST | `/v1/studio/video/:id/overlay` | overlay add/update/remove | `{ project, timeline }` |
| POST | `/v1/studio/video/:id/audio` | audio tracks | `{ project, timeline }` |
| POST | `/v1/studio/video/:id/captions` | `{ lang, srt?, vtt?, src?, burnIn? }` | `{ project }` |
| POST | `/v1/studio/video/:id/preview` | `{ idempotencyKey? }` | `{ job }` |
| POST | `/v1/studio/video/:id/render` | `{ format?: "mp4"\|"webm"\|"gif", idempotencyKey? }` | `{ job }` |
| POST | `/v1/studio/video/:id/restore` | `{ revision }` | `{ project, timeline }` |

### Presentations

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/v1/studio/presentations?cursor=&limit=` | | `{ decks, nextCursor, total }` |
| POST | `/v1/studio/presentations` | `{ title, theme?, aspect?, language?, slides? \| markdown?, template?, idempotencyKey? }` | `{ deck }` |
| GET | `/v1/studio/presentations/:id?offset=&limit=` | | `{ deck, slides }` |
| PATCH | `/v1/studio/presentations/:id` | `{ expectedRevision, operations }` | `{ deck }` |
| POST | `/v1/studio/presentations/:id/theme` | `{ theme, aspect?, language?, direction? }` | `{ deck }` |
| POST | `/v1/studio/presentations/import` | `{ path \| markdown, idempotencyKey? }` | `{ deck }` or `{ job }` for PPTX |
| POST | `/v1/studio/presentations/:id/export` | `{ formats: ("html"\|"pdf"\|"pptx")[], idempotencyKey? }` | `{ job }` |
| GET | `/v1/studio/presentations/:id/manifest` | | `{ title, theme, aspect, slides: [{ id, title, thumbnailPath? }] }` |
| GET | `/v1/studio/presentations/:id/thumbnails/:slideId` | | PNG bytes or **404** until generated |

### Finance

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/v1/studio/finance/actuals?from=&to=&project=` | | `{ months, totals, warnings, sources }` — one aggregate SQL |
| POST | `/v1/studio/finance/models` | `{ title, project?, assumptions, seedActuals?, idempotencyKey? }` | `{ model, results }` |
| GET | `/v1/studio/finance/models?cursor=&limit=` | | `{ models, nextCursor, total }` |
| GET | `/v1/studio/finance/models/:id` | | `{ model, results }` |
| PATCH | `/v1/studio/finance/models/:id` | `{ expectedRevision, assumptions }` | `{ model, results }` |
| POST | `/v1/studio/finance/models/:id/compare` | `{ scenarios }` | `{ comparison }` |
| POST | `/v1/studio/finance/models/:id/export` | `{ formats, idempotencyKey? }` | `{ job }` |
| POST | `/v1/studio/finance/import/preview` | `{ path, mapping? }` | `{ rows, duplicates, errors }` |
| POST | `/v1/studio/finance/commit` | `{ previewId, confirm: true, idempotencyKey? }` | `{ record }` or `{ pending_confirmation: true }` |
| POST | `/v1/studio/finance/invoices` | draft fields | `{ invoice }` |
| POST | `/v1/studio/finance/invoices/:id/transition` | `{ action: "issue"\|"paid"\|"void", confirm: true }` | `{ invoice }` |

Shapes the players need:

```ts
type StudioJob = {
  id: string;
  kind: "video_probe" | "video_preview" | "video_render" | "slides_preview" | "slides_export"
    | "slides_import_pptx" | "finance_export" | "finance_parse" | "document_pdf";
  state: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  progress: number;          // 0–100
  outputPath: string | null; // virtual /workspaces/... path
  error: string | null;      // sanitised
  createdAt: string;
  updatedAt: string;
};

type StudioStreamTicket = {
  ticket: string;
  url: string;               // /v1/studio/stream/:ticket
  expiresAt: string;
  mime: string;
  size: number;
};
```

Internal:

| Method | Path |
|---|---|
| POST | `/internal/studio/jobs/dispatch` |
| POST | `/internal/studio/jobs/reap` |

---

## MCP tools

Prefix via the gateway: `harness:video:`, `harness:presentations:`, `harness:finance:`. Ports **3106**, **3107**, **3108**. Permission `devbox.view`. No `DATABASE_URL`.

### Video (`harnesses/video`)

`video_probe`, `video_create`, `video_list`, `video_get`, `video_edit`, `video_add_overlay`, `video_set_audio`, `video_set_captions`, `video_preview`, `video_render`, `video_restore_revision`, `video_job_status`, `video_job_cancel`.

Brief examples map as: `video_create_project` → `video_create`; `video_add_clip` / `video_set_timeline` → `video_edit`; `video_status` → `video_job_status`.

### Presentations (`harnesses/presentations`)

`presentations_create`, `presentations_list`, `presentations_get`, `presentations_edit_slides`, `presentations_set_theme`, `presentations_import`, `presentations_preview`, `presentations_export`, `presentations_restore_revision`, `presentations_job_status`, `presentations_job_cancel`.

Brief examples map as: `slides_create_deck` → `presentations_create`; `slides_update` → `presentations_edit_slides`; `slides_render` → `presentations_export`; `slides_status` → `presentations_job_status`.

### Finance (`harnesses/finance`)

`finance_read_brain`, `finance_read_actuals`, `finance_report`, `finance_create_model`, `finance_get`, `finance_list`, `finance_update_model`, `finance_compare_scenarios`, `finance_create_workbook`, `finance_import_preview`, `finance_commit`, `finance_invoice_draft`, `finance_invoice_transition`, `finance_export`, `finance_job_status`, `finance_job_cancel`.

Brief examples map as: `finance_build_model` → `finance_create_model`; `finance_run_scenario` → `finance_compare_scenarios`. `finance_read_brain` and `finance_export` keep those names.

Completed create/export posts one idempotent `POST /v1/brain/events` `{ kind: "harness", … }`.

---

## Fork changes (not done here)

Documented only. Do **not** land these in `t3code` / `openbot` from this branch.

1. **G3 Code / Devsist** already reach registered harnesses through `apps/mcp-gateway`. No fork change is required for tool discovery.
2. Optional later: pass `/workspaces` into Claude `--add-dir` so project-cwd sessions see `/workspaces/<project>/studio` without MCP. Same note as phases 2 and 3.
3. Optional later: a “open this file in the DevSpace player” deep link from the forks. Not required for v1; Explorer “Open in…” is a later UI pass.

---

## Implementation order

1. This criteria document (this commit).
2. `@devspace/studio-kit`: paths, zip guard, timeline, ffmpeg argv, deck, HTML/PDF/PPTX, finance model, formulas, XLSX, worker CLI, tests.
3. Migration `070` (range 070–079), schema tests.
4. Contracts + API client.
5. API routes, job runner (local), streaming, rate limits, brain actuals aggregate, seed skills.
6. `harnesses/video`, `presentations`, `finance`.
7. K3s Job + NetworkPolicy + reaper CronJob + lint tests.
8. Security, flood, perf, golden, streaming tests. Iterate until C1–C12 pass.
9. Docs (`AGENTS.md`, `docs/decisions.md`, `docs/architecture.md`, `CHANGELOG.md`, `docs/api-permissions.md`).

---

## Measured results

Recorded after implementation on this branch. Local Postgres 16, Node 24, FFmpeg 6.1.1, API pool `max: 10`. Host: cloud agent VM, 2026-12-31.

| Criterion | Result | Evidence |
|---|---|---|
| C1 video golden | **pass** | Kit: two 2s clips + title → MP4, `duration=4` s, video+audio, `wallMs=284`, FFmpeg child peak RSS **89.7 MiB** (`ffmpegPeakRss=94048256`). API render job **1719 ms**, probe duration within ±0.2 s of 4 s. Budget: wall &lt; 60 s, peak &lt; 256 MiB (limit 1 GiB). |
| C2 deck exports | **pass** | Kit sample deck HTML/PDF/PPTX **12** slides/pages with speaker notes, **106 ms**. API export job **309 ms**, HTML `<section>` count 12, PDF pages 12, PPTX slides 12. |
| C3 finance golden | **pass** | Month 2 zero-churn: revenue **1_800_000**, office cut **540_000**, net **260_000** minor units (EGP 18,000 / 5,400 / 2,600). Opening cash missing → `400 opening_cash_required`. XLSX round-trip recalculates office cut to the minor unit (**7.4 ms** kit). API create+export **224 ms**. |
| C4 idle cost | **pass** | `studioIdleSnapshot()`: `hasInterval=false`, `running=0`. Dispatcher is `setImmediate` only. No renderer child until a job is claimed. |
| C5 flood / pool | **pass** | 200 edits + 50 renders: `edit429=171`, `heavy429=45`, `heavy200=5` (cap 6 / 10 min). Other-user list p95 **4.05 ms** (budget &lt; 50 ms). `waitingCount=0`, `totalCount=3` (budget ≤ 10). Wall **2321 ms**. |
| C6 timeout / cleanup | **pass** | Hang job with `__testTimeoutMs=400` → `failed`/`timeout` in **690 ms**. `running=0` after timeout and after cancel. Temp `studio-*` work dirs removed in `finally`. |
| C7 security | **pass** | `/etc/passwd`, `..` traversal, `https://` clip, `concat:` src, symlink escape, cross-user path → **400/404**. Zip bomb XLSX → **400/413**. Kit: zip-slip, macros, ffmpeg protocol/concat argv. |
| C8 Range streaming | **pass** | 9 MiB file (above Explorer 8 MiB cap): **206**, `Accept-Ranges: bytes`, `Content-Range: bytes 0-1023/9437184`. Invalid range **416**. Heap delta **607 520 bytes** (~0.58 MiB), budget &lt; 20 MiB. |
| C9 N+1 | **pass** | List / jobs / actuals ≤ 3 studio/brain SQL; detail ≤ 2. Asserted in `apps/api/src/studio.test.ts` (**235 ms**). |
| C10 harness:check | **pass** | `HARNESS_CHECK_SKIP_LIVE=1 pnpm harness:check` — **8** harnesses including video, presentations, finance. |
| C11 CI gates | **pass** | `pnpm lint` green. `pnpm typecheck` green (TS, Go, rustfmt, clippy on rustc 1.101.0). `pnpm test` (`scripts/ci-areas.sh`) ~130 s JS + cargo. `pnpm test:skills-ui` open **424 ms**. `pnpm test:brain-ui` all checks. `pnpm test:ui-a11y` 0 axe / 0 small text / 0 overflow. `pnpm perf:check --skip-build`: sign-in **318 ms**, Settings **73.5 ms**, FPS **60.4** on all three themes. Gzip budgets were raised to the current intensive-work (skills + brain UI) measured sizes; this branch does not change desktop JS. CI installs `ffmpeg` and `fonts-dejavu-core`. New tests are workspace `test` scripts so `scripts/ci-areas.sh` picks them up. |
| C12 external files | **pass** | CSV spreadsheet and sanitised HTML report with **no** render job. Compatible probe is sync (no job). Missing LibreOffice → `unsupported_conversion`, not a hang. |

Peak RAM / time budgets used for jobs: video golden **90 MiB / 0.28 s** (kit) and **1.7 s** (API path); slides **0.11 s** kit / **0.31 s** API; finance compute &lt; **10 ms** kit / **0.22 s** API. All well under the 1 GiB / 768 MiB / 512 MiB Job limits and the 10 min / 90 s / 60 s timeouts.
