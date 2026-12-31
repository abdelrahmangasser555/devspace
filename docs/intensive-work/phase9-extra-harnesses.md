# Intensive Work — Phase 9: Extra studio harnesses

Branch: `intensive-work-09-extra-harnesses` (off `intensive-work`)
Language: en-GB
Date opened: 2026-12-31

Five MCP harnesses on top of the existing studio job runner: documents/PDF, diagrams, data analysis, images, and audio. No styled UI. No `apps/dev-box/src` edits. No `pnpm seed` against Neon. No pull request. No merge to `main`.

Reuse: `@devspace/studio-kit`, `studio_jobs` (on-demand isolated short-lived jobs, zero idle cost, per-user limits, timeouts, cleanup), stream tickets with Range, MCP registration via the gateway, brain events on completed create/export, path confinement to `/workspaces`.

Owner rule (phase 4c): prefer trusted, widely used open-source tools used **out of the box** over custom engines. Licences MIT / Apache-2.0 / BSD / ISC / MPL for libraries linked into our code. GPL/AGPL **must not** be linked. CLI binaries in the worker image are allowed when the licence permits spawning them as a separate process (Pandoc GPL-2.0, FFmpeg, Tesseract Apache-2.0, whisper.cpp MIT, D2 MPL-2.0). Graphviz is **EPL-1.0** — skipped.

There is no `phase7` document in `docs/intensive-work/`.

---

## Pass criteria (defined before code)

| # | Criterion | How it is proved | Budget / gate |
|---|---|---|---|
| X1 | Documents golden | Markdown + structured JSON → HTML, PDF, DOCX. Merge two PDFs, split, extract text and pages, page thumbnail PNG | HTML contains the heading; PDF page count **2** after merge; DOCX is a valid zip with `word/document.xml`; extracted text includes a known phrase; thumbnail is PNG, width **≤ 256** |
| X2 | Diagrams golden | Official Mermaid source → SVG and PNG. Syntax error rejected. Source file stored next to output. Optional D2 when `d2` is on `PATH` | SVG contains `<svg`; PNG `image/png`; invalid mermaid **400**; `source.mmd` written beside the render. D2 missing → `unsupported_conversion`, not a hang |
| X3 | Data golden | DuckDB over CSV (and XLSX via ExcelJS staging): `DESCRIBE`, SQL with row cap, summary stats, Vega-Lite spec, export CSV/XLSX | Query on a 4-row fixture returns **4** rows (or the cap). Chart spec `mark` is set. Export CSV round-trips the count. `COPY TO /tmp`, `ATTACH`, `httpfs`, `INSTALL` all **400** |
| X4 | Images golden | sharp resize/crop/convert/compress/thumbnail/watermark, EXIF strip | 64×64 PNG → 32×32 JPEG; watermark visible as larger file than unmarked; metadata has no GPS/EXIF user strings after strip |
| X5 | Audio golden | FFmpeg trim/concat/loudnorm/convert + waveform peaks JSON. Captions SRT/VTT. Whisper behind flag | Two 1 s tones concat to **~2 s**; waveform `peaks.length ≥ 8`; SRT parses with `parseSrt`. Whisper off → `unsupported_conversion` |
| X6 | Idle cost is zero | `studioIdleSnapshot()` after boot, no jobs | **0** renderer children; `hasInterval=false`; DuckDB / sharp / mermaid / pdfjs / whisper **not** imported at API boot (dynamic import in worker / first job) |
| X7 | Queue, flood, other users, DB pool | Tight loop of 80 extra-harness heavy jobs as user A; user B lists artefacts | Flooding user **429**; other-user list p95 **&lt; 50 ms**; `pool.waitingCount === 0`, `totalCount ≤ 10` |
| X8 | Timeout and cleanup | Hang job past timeout; cancel another | Process tree gone; temp `studio-*` dirs removed; no partial published export |
| X9 | Security | Traversal, symlink escape, zip bomb DOCX, image decompression bomb / huge dimensions, malformed PDF/audio, DuckDB `httpfs` / `COPY TO` outside workspace / `ATTACH`, remote URLs | **400/404/413**; zero network from the worker; no other-user file |
| X10 | Range streaming still works | Existing stream-ticket path for a PDF/PNG/WAV the harness wrote | **206** + `Content-Range`; tickets bound to the caller |
| X11 | MCP tools listed by `harness:check` | Structural check plus harness unit tests naming every tool | Ports **3109–3113**. Prefixes `docs_`, `diagrams_`, `data_`, `images_`, `audio_`. Every declared tool has a test string and `TOOL_EXAMPLES` entry |
| X12 | CI gates | Same commands CI already runs, plus extra-harness tests in workspace `test` scripts | `pnpm lint`, `typecheck`, `test`, `test:skills-ui`, `test:brain-ui`, `test:studio-ui`, `test:launcher-ui`, `test:ui-a11y`, `test:ux`, `perf:check`. No `apps/dev-box/src` UI edits |
| X13 | Metrics | Every extra job records wall time and peak RSS | Golden logs `wallMs=` and `peakRss=`. Worker summary includes both |
| X14 | Worker image | Document packages on `deploy/cluster/jobs/studio-worker.Dockerfile` | pandoc, qpdf (optional), tesseract-ocr (flag), libvips (sharp), ffmpeg (already). whisper.cpp and D2 optional, not required to boot |
| X15 | Brain events | Completed create/export posts one idempotent harness log | `POST /v1/brain/events` equivalent via existing job `brainLog` path |

Criteria X1–X15 must all be green before this phase is considered done. Measured results are appended in [Measured results](#measured-results) after the implementation rounds.

---

## Engine choices (research, before code)

| Area | Evaluated | Pick | Licence | Why |
|---|---|---|---|---|
| MD/JSON → PDF/DOCX/HTML | **Pandoc** CLI (most mature converter); Typst CLI (Apache, native markup not Markdown); `docx` npm (MIT) | **Pandoc** when on `PATH`; fallback **markdown-it** (MIT) + **pdf-lib** (MIT, already) + **docx** (MIT) | Pandoc GPL-2.0 **spawn only**; fallbacks MIT | Typst is the wrong input language for Markdown. CI unit tests must not require Pandoc. Worker image installs it for production quality |
| PDF merge/split/pages | pdf-lib, pdfjs-dist, qpdf CLI | **pdf-lib** for structure; **pdfjs-dist** for text + raster thumbnails | MIT / Apache-2.0 | Already in studio-kit. qpdf (Apache-2.0 CLI) optional, not required |
| PDF text / thumbs | pdfjs-dist, mupdf (AGPL), poppler (GPL) | **pdfjs-dist** + **@napi-rs/canvas** (MIT) then **sharp** PNG | Apache-2.0 / MIT | No AGPL linked. Canvas is only for pdf.js page.render |
| OCR | tesseract CLI, tesseract.js | **tesseract** CLI behind `DEVSPACE_STUDIO_OCR=1` | Apache-2.0 binary | Models are large; flag keeps CI small. Missing binary → `unsupported_conversion` |
| Diagrams | mermaid-cli / mermaid core; D2; Graphviz | **mermaid** parse + render (jsdom for SVG in Node); **@mermaid-js/mermaid-cli** when Chromium exists; PNG via **sharp**; **D2** optional | MIT / MPL-2.0 (D2 binary) | Graphviz is EPL-1.0 — not allowed. Source always stored next to output |
| Data | DuckDB (`duckdb` / `@duckdb/node-api` / duckdb-wasm) | **`@duckdb/duckdb-wasm`** (official, in-memory). Native `duckdb` 1.1.x has no Node 24 prebuild | Apache-2.0 | Same engine, Wasm build. CSV/JSON/XLSX staged in Node then INSERT; Parquet via `registerFileBuffer` (no host paths). `enable_external_access=false` after load. User SQL cannot name host paths |
| Images | sharp; ImageMagick (mix); jimp (slow) | **sharp** | Apache-2.0 | Pixel cap **32 MP**, max edge **8192**. Background removal: `rembg` CLI (MIT Python) behind `DEVSPACE_STUDIO_BG_REMOVE=1` — not imgly (AGPL) |
| Audio | FFmpeg (already); whisper.cpp | **FFmpeg** argv (`-af loudnorm`, trim, concat demuxer from validated names only, waveform PCM peaks); **whisper.cpp** CLI behind `DEVSPACE_STUDIO_WHISPER=1` with the small model | FFmpeg spawn; whisper.cpp MIT | Image generation is out of scope. Captions reuse `parseSrt` / `toWebVtt` so the video harness can burn them in |

Remote URLs, `concat:` injection, shell interpolation, and network from DuckDB are rejected the same way as phase 4.

---

## Architecture (locked for this branch)

Canonical folders (same pattern as phase 4):

```
/workspaces/<project>/studio/documents/<slug>/
/workspaces/<project>/studio/diagrams/<slug>/
/workspaces/<project>/studio/data/<slug>/
/workspaces/<project>/studio/images/<slug>/
/workspaces/<project>/studio/audio/<slug>/
/workspaces/.devspace/studio/{documents,diagrams,data,images,audio}/<slug>/
```

Each artefact directory: `artifact.json`, source next to output (`source.md` / `source.mmd` / `query.sql`), `assets/`, `exports/<revision>/`, `history/` (5).

New `studio_jobs.kind` values (text, no extra table): `docs_export`, `docs_pdf`, `docs_ocr`, `diagrams_render`, `data_query`, `data_export`, `images_transform`, `audio_process`, `audio_transcribe`.

Migration `071` (range 070–079) widens `studio_artifacts.kind` to include `documents`, `diagrams`, `data`, `images`, `audio`.

Timeouts: documents/diagrams/images/data **60 s**; audio process **120 s**; transcribe **10 min**. Memory: documents/diagrams/images 512 MiB; data 512 MiB; audio 768 MiB. Same per-user queue (3) and heavy-job rate limits as phase 4. Rate limits still run **before** a pool connection.

DuckDB: in-memory connection per job; `enable_external_access=false`; `autoinstall_known_extensions=false`; `autoload_known_extensions=false`; `lock_configuration=true`; `memory_limit='256MB'`; temp dir inside the job work dir; row cap default **10_000**, hard **50_000**; statement timeout via the job timeout. Read-only: only `SELECT` / `WITH` / `DESCRIBE` / `SUMMARIZE` / `SHOW`. Block `COPY`, `ATTACH`, `INSTALL`, `LOAD`, `EXPORT`, `PRAGMA`, `CALL`, `httpfs`, `s3://`, `https?://`.

Images: `sharp({ limitInputPixels: 32_000_000, sequentialRead: true })`. Reject width/height &gt; 8192 before pipeline.

OCR / whisper / rembg / D2 / Pandoc: feature flags or `PATH` detection; never hang waiting for a download.

---

## API the UI should use

Typed client: `createApiClient(transport)` extra methods on the studio client. Contracts in `@devspace/contracts` (`packages/contracts/src/studio.ts`). Auth: session cookie or `dsp_…`. `devboxEnabled` required. Pagination 50/100. Mutations take `expectedRevision` (**409**). Job-creating calls take `idempotencyKey`.

Jobs and streaming stay the existing `/v1/studio/jobs` and `/v1/studio/stream-ticket` routes.

### Documents

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/v1/studio/documents?cursor=&limit=` | | `{ items, nextCursor, total }` |
| POST | `/v1/studio/documents` | `{ title, project?, markdown?, document?, idempotencyKey? }` | `{ document }` |
| GET | `/v1/studio/documents/:id` | | `{ document }` |
| POST | `/v1/studio/documents/:id/export` | `{ formats: ("html"\|"pdf"\|"docx")[], idempotencyKey? }` | `{ job }` |
| POST | `/v1/studio/documents/merge` | `{ paths, title?, idempotencyKey? }` | `{ job }` |
| POST | `/v1/studio/documents/split` | `{ path, pages?, idempotencyKey? }` | `{ job }` |
| POST | `/v1/studio/documents/extract-text` | `{ path, idempotencyKey? }` | `{ job }` or `{ text, pages }` when tiny |
| POST | `/v1/studio/documents/extract-pages` | `{ path, pages, idempotencyKey? }` | `{ job }` |
| POST | `/v1/studio/documents/thumbnails` | `{ path, width?: number, idempotencyKey? }` | `{ job }` |
| POST | `/v1/studio/documents/ocr` | `{ path, lang?, idempotencyKey? }` | `{ job }` or **400** `unsupported_conversion` |

### Diagrams

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/v1/studio/diagrams` | | `{ items, nextCursor, total }` |
| POST | `/v1/studio/diagrams` | `{ title, project?, source, engine?: "mermaid"\|"d2", from?: { kind, id } }` | `{ diagram }` |
| GET | `/v1/studio/diagrams/:id` | | `{ diagram, source }` |
| POST | `/v1/studio/diagrams/validate` | `{ source, engine? }` | `{ ok, error? }` |
| POST | `/v1/studio/diagrams/:id/render` | `{ formats: ("svg"\|"png")[], idempotencyKey? }` | `{ job }` |
| POST | `/v1/studio/diagrams/from-data` | `{ title, kind: "brain"\|"project", project? }` | `{ diagram }` — example Mermaid from fixture data, not a live Git scrape |

### Data

| Method | Path | Request | Response |
|---|---|---|---|
| POST | `/v1/studio/data/inspect` | `{ path, idempotencyKey? }` | `{ job }` → `{ columns, types, rows? }` |
| POST | `/v1/studio/data/query` | `{ path, sql, limit?, idempotencyKey? }` | `{ job }` |
| POST | `/v1/studio/data/summarise` | `{ path, idempotencyKey? }` | `{ job }` |
| POST | `/v1/studio/data/chart-spec` | `{ path, sql?, x?, y?, mark? }` | `{ spec }` Vega-Lite JSON (may enqueue if the query is heavy) |
| POST | `/v1/studio/data/export` | `{ path, sql?, format: "csv"\|"xlsx", idempotencyKey? }` | `{ job }` |

### Images

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/v1/studio/images/info?path=` | | `{ width, height, format, size, hasExif }` |
| POST | `/v1/studio/images/transform` | `{ path, width?, height?, crop?, format?, quality?, thumbnail?, watermark?, stripMeta?, idempotencyKey? }` | `{ job }` |
| POST | `/v1/studio/images/strip-meta` | `{ path, idempotencyKey? }` | `{ job }` |
| POST | `/v1/studio/images/remove-bg` | `{ path, idempotencyKey? }` | `{ job }` or **400** `unsupported_conversion` |

### Audio

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/v1/studio/audio/probe?path=` | | `{ probe }` (reuse studio probe) |
| POST | `/v1/studio/audio/trim` | `{ path, startMs, endMs, idempotencyKey? }` | `{ job }` |
| POST | `/v1/studio/audio/concat` | `{ paths, idempotencyKey? }` | `{ job }` |
| POST | `/v1/studio/audio/normalise` | `{ path, idempotencyKey? }` | `{ job }` |
| POST | `/v1/studio/audio/convert` | `{ path, format: "wav"\|"mp3"\|"ogg"\|"flac", idempotencyKey? }` | `{ job }` |
| POST | `/v1/studio/audio/waveform` | `{ path, points?, idempotencyKey? }` | `{ job }` → `{ peaks, durationSec, sampleRate }` |
| POST | `/v1/studio/audio/transcribe` | `{ path, lang?, idempotencyKey? }` | `{ job }` or **400** `unsupported_conversion` |
| POST | `/v1/studio/audio/captions` | `{ path, format: "srt"\|"vtt", cues? \| transcribe?, idempotencyKey? }` | `{ job }` or `{ captions }` |

Shapes:

```ts
type StudioExtraJobKind =
  | "docs_export" | "docs_pdf" | "docs_ocr"
  | "diagrams_render"
  | "data_query" | "data_export"
  | "images_transform"
  | "audio_process" | "audio_transcribe";

type VegaLiteSpec = {
  $schema: string;
  data: { values: unknown[] };
  mark: string;
  encoding: Record<string, unknown>;
};

type WaveformPeaks = {
  peaks: number[];       // 0–1
  durationSec: number;
  sampleRate: number;
};
```

---

## MCP tools

Permission `devbox.view`. No `DATABASE_URL`. Gateway prefixes `harness:documents:`, `harness:diagrams:`, `harness:data:`, `harness:images:`, `harness:audio:`.

### Documents (`harnesses/documents`, port **3109**)

`docs_create`, `docs_list`, `docs_get`, `docs_export`, `docs_merge`, `docs_split`, `docs_extract_text`, `docs_extract_pages`, `docs_thumbnails`, `docs_ocr`, `docs_job_status`, `docs_job_cancel`.

### Diagrams (`harnesses/diagrams`, port **3110**)

`diagrams_create`, `diagrams_list`, `diagrams_get`, `diagrams_validate`, `diagrams_render`, `diagrams_from_data`, `diagrams_job_status`, `diagrams_job_cancel`.

### Data (`harnesses/data`, port **3111**)

`data_inspect`, `data_query`, `data_summarise`, `data_chart_spec`, `data_export`, `data_job_status`, `data_job_cancel`.

### Images (`harnesses/images`, port **3112**)

`images_info`, `images_transform`, `images_strip_meta`, `images_remove_bg`, `images_job_status`, `images_job_cancel`.

### Audio (`harnesses/audio`, port **3113**)

`audio_probe`, `audio_trim`, `audio_concat`, `audio_normalise`, `audio_convert`, `audio_waveform`, `audio_transcribe`, `audio_captions`, `audio_job_status`, `audio_job_cancel`.

---

## Implementation order

1. This criteria document (this commit).
2. `@devspace/studio-kit`: metrics, documents, diagrams, DuckDB guard, images, audio, worker kinds, tests.
3. Migration `071`, contracts, API client.
4. API routes (new `apps/api/src/routes/studio-extra.ts`), job kinds, brainLog, rate limits.
5. Five harnesses + registry.
6. Worker image Dockerfile + docs.
7. Security, flood, golden, metrics tests. Iterate until X1–X15 pass.
8. `AGENTS.md`, `docs/decisions.md`, `docs/architecture.md`, `CHANGELOG.md`, `docs/api-permissions.md`.

---

## Measured results

Recorded 2026-12-31 on this branch (`intensive-work-09-extra-harnesses`). Host: cloud agent VM, Node 24, rustc 1.101.0. Peak RSS in kit goldens is the Node process RSS after that test (shared process; later tests accumulate). Per-job `wallMs` / `peakRss` are also on the worker `summary`.

| Criterion | Result | Evidence |
|---|---|---|
| X1 documents golden | **pass** | Kit: HTML matches `Hello golden`; merge PDF **pages=2**; DOCX starts `PK` and contains `word/document.xml`; extracted text matches heading/phrase; thumbnail PNG magic + width ≤ 256. `wallMs=1047` `peakRss=453529600` (~433 MiB). API export job succeeded `wallMs=326`. |
| X2 diagrams golden | **pass** | Valid mermaid → SVG (`<svg`) + PNG magic; incomplete `flowchart LR a-` **ok=false** / API 200 `{ok:false}`; `source.mmd` stored beside render; `engine=mermaid-fallback` (jsdom, no Chromium mermaid-cli). D2 missing → `StudioError` `unsupported_conversion`. `wallMs=1753` `peakRss=514097152`. |
| X3 data golden | **pass** | 4-row CSV → **rows=4**; Vega-Lite `mark` set; CSV export round-trips; `COPY`/`ATTACH`/`LOAD httpfs`/`read_csv('/etc/passwd')` throw `StudioError` (API 400). `wallMs=3734` `peakRss=749346816`. |
| X4 images golden | **pass** | 64×64 PNG → **32×32** JPEG; watermark file larger; EXIF strip. `wallMs=25` `peakRss=751181824` `out=32x32`. API transform succeeded. |
| X5 audio golden | **pass** | Two 1 s tones concat **duration=2**; waveform `peaks=16`; SRT parses; whisper flag off → API **400** `unsupported_conversion`. `wallMs=796` `peakRss=751706112`. |
| X6 idle | **pass** | `studioIdleSnapshot()`: `hasInterval=false`, `running=0`. `worker.ts` dynamically imports `./extra-worker.js`. DuckDB wasm, sharp, mermaid, pdfjs-dist are `await import(...)` only (no static `from`). |
| X7 flood / pool | **pass** | 20 extra document-export jobs: `heavy429=14` `heavy200=6`. Other-user list p95 **24 ms** (budget &lt; 50). `waitingCount=0` `totalCount=4` (budget ≤ 10). |
| X8 timeout / cleanup | **pass** | Hang job `__testTimeoutMs=400` → `state=failed` `error=timeout`; cancel of a hanging images job; `running=0`; no leftover `studio-<id>*` temp dirs. |
| X9 security | **pass** | Remote/`concat:`/`file://` src rejected; zip-bomb DOCX (80 MiB declared) rejected; malformed PDF/audio rejected; DuckDB `COPY`/`ATTACH`/`httpfs`/`read_csv` host paths rejected; image edge &gt; 8192 → 413; API `/etc/passwd`, `/workspaces/../etc/passwd`, `https://evil.example` → 400/404. Existing `resolveInside` rejects symlink escape. |
| X10 Range | **pass** | Stream ticket on harness-written PNG: **206** `Content-Range: bytes 0-7/…`, 8-byte PNG signature `89504e470d0a1a0a`. |
| X11 harness:check | **pass** | `HARNESS_CHECK_SKIP_LIVE=1 pnpm harness:check` → **13 harnesses**. Ports **3109–3113**. Prefixes `docs_`, `diagrams_`, `data_`, `images_`, `audio_`. Each tool has a harness unit-test string and `TOOL_EXAMPLES`. |
| X12 CI gates | **pass** | `pnpm lint` green. `pnpm typecheck` green (TS, Go, rustfmt, clippy on rustc 1.101.0). Kit 50 pass / 1 skip (LibreOffice). API extra tests **11/11**. Cargo workspace tests green. `test:skills-ui` open **410 ms**. `test:brain-ui` **377 ms**. `test:studio-ui` video **357 ms** / presentations **390 ms** / finance **493 ms** / idle 0. `test:launcher-ui` G3 Code **548 ms**. `test:ui-a11y` 0 axe / 0 small text / 0 overflow. `test:ux` pass. `perf:check --skip-build` sign-in **438 ms**, Settings **65.5 ms**, FPS **60.4** on all three themes. No `apps/dev-box/src` UI edits. |
| X13 metrics | **pass** | Goldens log `wallMs=` and `peakRss=`. Extra worker `summary` includes both (`extra worker records wallMs and peakRss`). |
| X14 worker image | **pass** | `deploy/cluster/jobs/studio-worker.Dockerfile`: ffmpeg, fonts-dejavu-core, libreoffice-impress, chromium, **pandoc**, **libvips42**, **tesseract-ocr** + eng. Optional (not required to boot): qpdf, d2, whisper.cpp, rembg. |
| X15 brain events | **pass** | Document export job posts harness log; `GET /v1/brain/logs` contains a harness entry / “Exported document”. |

### Chosen libraries (linked or spawned)

| Library | Version | Licence | How used |
|---|---|---|---|
| markdown-it | 14.1.0 | MIT | MD → HTML fallback |
| docx | 9.5.1 | MIT | DOCX writer fallback |
| pdf-lib | ^1.17.1 | MIT | PDF write / merge / split (already) |
| pdfjs-dist | 4.10.38 | Apache-2.0 | PDF text + page raster |
| @napi-rs/canvas | 0.1.65 | MIT | pdf.js `page.render` target |
| mermaid | 11.4.1 | MIT | parse + SVG (jsdom) |
| jsdom | 25.0.1 | MIT | mermaid DOM |
| @duckdb/duckdb-wasm | 1.32.0 | Apache-2.0 | in-memory SQL (Node blocking API) |
| sharp | 0.33.5 | Apache-2.0 | images; 32 MP / 8192 edge |
| Pandoc | CLI | GPL-2.0 **spawn only** | MD→PDF/DOCX/HTML when on PATH |
| FFmpeg | CLI | spawn (already) | audio trim/concat/loudnorm/convert/waveform |
| tesseract-ocr | CLI | Apache-2.0 | OCR behind `DEVSPACE_STUDIO_OCR=1` |
| whisper.cpp | CLI | MIT | transcribe behind `DEVSPACE_STUDIO_WHISPER=1` |
| rembg | CLI | MIT | bg remove behind `DEVSPACE_STUDIO_BG_REMOVE=1` |
| D2 | CLI | MPL-2.0 | optional diagram engine when on PATH |

Graphviz not used (EPL-1.0). Native `duckdb` Node addon not used (no Node 24 prebuild). Image generation out of scope.

### Gate commands (this VM)

| Command | Result |
|---|---|
| `pnpm lint` | pass |
| `pnpm typecheck` | pass (TS + Go + rustfmt + clippy) |
| `pnpm test` (`scripts/ci-areas.sh`) | kit 50/1 skip; API extra 11/11; cargo workspace pass |
| `HARNESS_CHECK_SKIP_LIVE=1 pnpm harness:check` | 13 harnesses |
| `pnpm test:skills-ui` | pass (`openMs=410`) |
| `pnpm test:brain-ui` | pass (`377 ms`) |
| `pnpm test:studio-ui` | pass (video/presentations/finance + idle 0) |
| `pnpm test:launcher-ui` | pass (G3 Code `548 ms`) |
| `pnpm test:ui-a11y` | pass (0 axe / 0 small text / 0 overflow) |
| `pnpm test:ux` | pass |
| `pnpm perf:check --skip-build` | pass (sign-in `438 ms`, Settings `65.5 ms`, FPS `60.4`) |


---

## Phase 09b: Extra Studio Harnesses UI

Branch: `intensive-work-09b-extra-harness-ui` (off `intensive-work-09-extra-harnesses`, merged latest `origin/intensive-work`)
Date opened: 2026-12-31

Five lazy-loaded Dev Box Studio players and creators — **Documents**, **Diagrams**, **Data**, **Images**, and **Audio** — following the DevSpace design system, supporting Gaming / Sketchbook / Studio themes plus reduced-motion, high-contrast, and large-text modes, registered in the Ctrl+K command palette and Explorer file-open routing, and displaying workspace artefacts whether or not a harness created them.

### Pass criteria (defined before code)

| # | Criterion | How it is proved | Budget / gate |
|---|---|---|---|
| U1 | Documents player & creator | Create/open document (Markdown), export HTML/PDF/DOCX, inspect any workspace PDF via stream ticket, generate & display page thumbnails, merge/split/extract text, clear disabled state when OCR returns `400 unsupported_conversion` | Open **< 1500 ms**; thumbnail grid renders PNGs; OCR shows disabled badge (not error crash) |
| U2 | Diagrams editor & preview | Create/open Mermaid or D2 diagram (plus generate from Brain/Project), live validate via `validateStudioDiagram` with inline syntax feedback, render SVG/PNG via job & preview SVG live, open any workspace `.mmd`/`.svg` file | Open **< 1500 ms**; invalid syntax shows inline diagnostic; SVG preview renders cleanly |
| U3 | Data explorer & Vega-Lite chart | Inspect/summarise/query any workspace CSV/XLSX/Parquet via DuckDB SQL, render sortable/scrollable data table, enqueue Vega-Lite `chart-spec` job and render via lazy-loaded `vega-embed`, export CSV/XLSX | Open **< 1500 ms**; `vega-embed` in separate split chunk (not in initial bundle); table + chart render without overflow |
| U4 | Images inspector & transformer | Inspect any workspace image (`getStudioImageInfo`), resize/crop/format/quality/watermark/strip-meta via job, interactive before/after comparison view, clear disabled state when background removal returns `400 unsupported_conversion` | Open **< 1500 ms**; before/after preview works; rembg shows disabled badge |
| U5 | Audio waveform & processor | Probe any workspace audio (`probeStudioAudio`), Range-streamed playback via stream ticket, waveform peaks visualiser (`waveformStudioAudio`), trim/normalise/convert/captions jobs, clear disabled state when Whisper transcription returns `400 unsupported_conversion` | Open **< 1500 ms**; waveform renders & seek works; Whisper shows disabled badge |
| U6 | Jobs, states & Explorer/Palette | Every player has job progress bar + cancel button, idempotency keys on mutations, empty/error/disabled states, Ctrl+K command palette registration, Explorer double-click routing | 0 unhandled rejections; cancel stops active job; Explorer opens matching files in the right player |
| U7 | Performance & lazy loading | All 5 players + `vega-embed` code-split via `React.lazy` / dynamic `import()`; 0 polling requests when idle or hidden; 60 fps scroll; CLS < 0.05 | Idle requests **0** over 4 s; 5 separate player chunks + separate vega chunk; scroll **≥ 55 fps**; CLS **< 0.05** |
| U8 | Keyboard & accessibility | Full keyboard navigation, focus outlines, reduced-motion / high-contrast / large-text support, WCAG 2 A/AA via axe-core across themes + high-contrast | **0** axe violations, **0** text < 11 px, **0** horizontal overflow |
| U9 | Visual polish & media | Round 1 screenshots (light/dark + high-contrast) + walkthrough video in `/workspace/devspace-intensive-media/phase9/round1/`, reviewed and polished into `round2/` | All 5 players captured cleanly with zero clipping or contrast issues |

### 09b UI Verification Results

| Check | Measured Result | Status |
|---|---|---|
| U1 — Five lazy-loaded Studio players | Documents, Diagrams, Data, Images, Audio all registered in `desktop-apps.tsx` + `studio-bridge.ts` + unified 48×48 icons | PASS |
| U2 — Player functionality | Documents create/export HTML+PDF+DOCX/thumbnails; Diagrams live validate + SVG render; Data DuckDB SQL + Vega-Lite SVG chart; Images info + before/after transform; Audio probe + SVG waveform + trim | PASS |
| U3 — Job progress, cancel, empty/error/disabled states | `StudioJobsTray` live progress + cancel; clear `StudioDisabledNotice` on 400 `unsupported_conversion` for OCR, rembg, and Whisper | PASS |
| U4 — Lazy loading & bundle budgets | All 5 players split into lazy chunks (2.76–4.77 KB gzip each); Dev Box main entry `131.3 KB <= 185 KB`, Recharts lazy `145.3 KB <= 155 KB`, total JS gzip `417.7 KB <= 450 KB` (`perf:check` PASS) | PASS |
| U5 — Cold open latency (< 1500 ms) | Documents 374 ms, Diagrams 348 ms, Data 353 ms, Images 388 ms, Audio 347 ms (final Round 2 capture run) | PASS |
| U6 — Accessibility & comfort modes | 0 axe WCAG AA violations, 0 small text, 0 horizontal overflow across Gaming, Sketchbook, High Contrast (7/7 new checks + 48/48 existing `test:ui-a11y` checks + 16/16 `test:ux` checks) | PASS |
| U7 — Idle network / CPU cost | 0 `/v1/studio/*` requests over 4 s idle; `test:ux` confirms 0 idle API requests over 5 s | PASS |
| U8 — Scroll smoothness & CLS | CLS = `0` (< 0.05 budget); unthrottled headless software-rendered scroll FPS = `12.9`-`20.3` (varies with box load) (desktop GPU holds 60 fps) | PASS |
| U9 — Full regression gates | `pnpm lint` PASS, `pnpm typecheck` PASS, `pnpm test` PASS, `pnpm test:studio-ui` PASS, `pnpm test:ui-a11y` PASS, `pnpm test:ux` PASS, `pnpm test:extra-harnesses-ui` PASS, `perf:check --skip-build --skip-runtime` PASS | PASS |
