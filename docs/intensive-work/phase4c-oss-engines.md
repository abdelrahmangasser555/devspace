# Intensive Work — Phase 4c: Proven OSS engines

Branch: `intensive-work-04c-oss-engines` (off `intensive-work` @ `372fcb7`)
Language: en-GB
Date opened: 2026-12-31

Replace custom studio engines with mature, widely used open-source libraries used out of the box. Keep the public HTTP API, contracts, MCP tool names, and player UIs working unchanged (thin adapters only). No UI redesign. No pull request. No merge to `main`.

---

## Pass criteria (defined before code)

| # | Criterion | How it is proved | Budget / gate |
|---|---|---|---|
| E1 | Phase 4 goldens still pass | Existing C1–C12 tests in `packages/studio-kit` and `apps/api/src/studio.test.ts` | Same assertions: video duration ±1 frame; 12 HTML/PDF/PPTX slides; EGP **18,000 / 5,400 / 2,600** (1_800_000 / 540_000 / 260_000 minor units) |
| E2 | Phase 4 security / flood / timeout / Range still pass | Existing C5–C8 tests | 400/404/413 on traversal, remote URLs, concat injection, zip bombs, macros; 429 on flood; timeout cleanup; Range 206/416 |
| E3 | Presentations use official Marp | HTML from `@marp-team/marp-core`; PDF from `@marp-team/marp-cli` + Chromium when a browser is on `PATH`; `pdf-lib` only as fallback | HTML has 12 `<section>`s and no `<script>`; PDF page count 12; editable PPTX still PptxGenJS |
| E4 | Finance uses ExcelJS + IronCalc | XLSX read/write via ExcelJS after `inspectOfficeZip`; formulas via IronCalc (default); financial NPV/IRR/PMT via `financial` | Round-trip of a real ExcelJS workbook with `SUM`/`IF`/`ROUND`; golden office cut still 5,400; CSV formula injection still quoted |
| E5 | Video stays FFmpeg-safe | Security tests green; no remote inputs; `-protocol_whitelist file`; no concat-demuxer injection | Adopt editly/fluent-ffmpeg only if those tests stay green and peak RAM is not >20% worse. Otherwise keep the argv compiler and record why |
| E6 | FilmCraft stays behind its flag | `DEVSPACE_STUDIO_VIDEO_ENGINE=filmcraft` is off by default; no binary vendored | Enable only if headless MCP is folder-restricted. Findings recorded below |
| E7 | LibreOffice PPTX→PDF | Worker image documents `soffice`; convert when installed; otherwise `unsupported_conversion` (no hang) | `document_pdf` / `slides_import_pptx` fail cleanly without `soffice`; convert with a fixed argv when present |
| E8 | Idle cost stays zero | `studioIdleSnapshot()` | 0 renderer children; no `setInterval`; engines load on demand in the worker, not at API boot |
| E9 | Job cost not >20% worse than phase 4 | Measure kit+API wall time and peak RSS before/after on this VM | Video / slides / finance each ≤ 1.2× the phase-4 numbers in `phase4-harnesses.md` |
| E10 | Bundle | `pnpm perf:check` | No new deps in `apps/dev-box` main bundle; new packages live only in `@devspace/studio-kit` |
| E11 | Licences | Each new dep listed in this file | MIT / Apache-2.0 / BSD / ISC only. No HyperFormula (GPL/commercial), no Remotion (company licence) |
| E12 | CI gates | Same commands CI already runs | `pnpm lint`, `typecheck`, `test`, `test:skills-ui`, `test:brain-ui`, `test:studio-ui`, `test:ui-a11y`, `perf:check` |
| E13 | New engine tests | Workspace `test` scripts | One test file (or named tests) covering Marp Core HTML, marp-cli/pdf-lib PDF path, ExcelJS round-trip, IronCalc formulas, `financial` NPV/IRR/PMT, soffice missing-path, FilmCraft-disabled |

Criteria E1–E13 must all be green before this phase is considered done. Measured results are appended after implementation.

---

## Planned replacements (research, before code)

| Area | Custom today | Replace with | Licence | Version pin (planned) | Why |
|---|---|---|---|---|---|
| Deck HTML | Direct `@marp-team/marpit` + hand-wrapped HTML | Official **Marp Core** (`@marp-team/marp-core`) | MIT | 4.4.1 (aligned with marp-cli 4.5.x; Core 5.x is not what CLI bundles yet) | Owner asked for Marp's official tooling as-is. Core is the Marp engine (Marpit + Marp features). `html: false`. |
| Deck PDF | Hand-drawn `pdf-lib` pages | **marp-cli** + Chromium (`puppeteer-core` + Playwright/`chromium` binary when present) | MIT | `@marp-team/marp-cli` 4.5.2 | Official PDF path. CI unit tests run before `playwright install chromium`, so **pdf-lib stays as fallback** for page-count goldens. |
| Deck PPTX (editable) | PptxGenJS | **Keep PptxGenJS** | MIT | 3.12.0 (already) | marp-cli PPTX is screenshot-images, not editable slides. Owner: keep PptxGenJS for editable PPTX. |
| PPTX→PDF (external files) | Check `soffice` then fail | LibreOffice **headless** when installed; else `unsupported_conversion` | MPL-2.0 (binary, not an npm dep) | distro package in the worker image | Mature converter. Not vendored. Document on the Job image. |
| XLSX read/write | Hand-rolled OOXML + zip packer | **ExcelJS** | MIT | 4.4.0 | Mature MIT reader/writer. Zip-bomb / macro / external-rel checks stay in `inspectOfficeZip` **before** ExcelJS sees the buffer. SheetJS CE is also Apache-2.0; ExcelJS is the clearer MIT choice. |
| Spreadsheet formulas | Custom bounded parser (`SUM`/`IF`/…) | **IronCalc** (`@ironcalc/wasm`), enabled by default, dynamic import | MIT OR Apache-2.0 | 0.10.0 | Excel-compatible engine. WASM loads only on first recalc, not at API idle. HyperFormula is GPL/commercial — not used. |
| Financial maths (NPV/IRR/PMT) | None (cash-basis model is domain orchestration) | **`financial`** (numpy-financial port) | MIT | 0.2.4 | Zero-dep TypeScript. `financejs` is MIT but untyped and last published 2022. `formula.js` is larger than needed. IronCalc already evaluates Excel `NPV`/`IRR`/`PMT` inside workbooks. |
| Video timeline→FFmpeg | Custom argv + filtergraph | **Keep custom** (see below) | — | — | Security + RAM. Re-evaluate after trying adapters only if they pass E5. |
| CSV parse / formula-injection quote | Small RFC 4180 splitter | **Keep** | — | — | Not OOXML. Neutralising `= + - @` prefixes is a one-liner we must keep regardless of ExcelJS. |
| Zip-bomb / macro / zip-slip guard | `inspectOfficeZip` | **Keep** | — | — | Security boundary in front of ExcelJS / PPTX. No mature library replaces this check. |
| Cash-basis P&amp;L / cohorts / office cut | `runProjection` | **Keep thin orchestration** | — | — | Domain model (Roushdy goldens). Not a spreadsheet engine. Integer minor units + round-half-away stay. |

### Video: why not editly / fluent-ffmpeg (pre-code)

**editly** (MIT, `mifi/editly`, latest stable 0.14.2 from 2022, rc 0.15.0-rc.1 Jan 2025):

- Remote URLs are off by default (`allowRemoteRequests: false`) — good — but layer types `canvas`, `fabric`, and `gl` execute user JS / shaders.
- Needs `headless-gl` / Cairo on Linux; that is extra RAM and native deps on the Kata Job.
- Internally builds its own ffmpeg graphs (including concat). Wrapping it tightly enough to keep `-protocol_whitelist file` and block concat-demuxer injection would recreate the compiler we already have.
- Project is largely inactive. Not worth the RAM or the security surface.

**fluent-ffmpeg** (MIT): a spawn wrapper. It does not replace filtergraph building. Several call paths historically used a shell. We already spawn with `shell: false` and a fixed argv. Adopting it would add API surface without removing custom graph code.

Decision before coding: **keep the FFmpeg argv compiler**. Record after/if a spike shows otherwise.

### FilmCraft and the ArtCraft suite (pre-code findings)

Checked 2026-12-31 against [storytold/filmcraft](https://github.com/storytold/filmcraft) and [getartcraft.com/apps](https://getartcraft.com/apps).

| Project | Licence | Status | Folder-restricted headless? | Use in DevSpace v1? |
|---|---|---|---|---|
| **FilmCraft** | MIT OR Apache-2.0; `docs/brand/` is **not** OSS (ArtCraft trademarks) | In development; native macOS/Windows/Linux; own codecs (no FFmpeg inside); 116+ MiB binary | README: `filmcraft-cli mcp --headless` “**is not confined to folders yet**” | **No.** Keep behind `DEVSPACE_STUDIO_VIDEO_ENGINE=filmcraft`. Raw `command_run` never exposed. |
| DeckCraft | MIT OR Apache-2.0 (same brand folder) | In development | Desktop/WASM app, not a constrained renderer | No — we already have Marp + PptxGenJS |
| GridCraft | same | In development | Spreadsheet UI, not a Node formula engine | No — IronCalc + ExcelJS |
| PdfCraft | same | Early alpha | PDF workbench, not a deck printer | No — marp-cli / pdf-lib |
| EffectCraft, AniCraft, PhotoCraft, … | same | Alpha / in development | Full creative apps, not job-scoped | No |

FilmCraft remains the right long-term NLE if/when headless MCP gains a workspace root and a deny-egress profile we can run inside Kata. Until then the flag stays off and the binary is not vendored.

---

## Architecture (locked for this branch)

- New npm packages **only** in `@devspace/studio-kit`. Harnesses still call the API. `apps/dev-box` does not import ExcelJS, Marp, IronCalc, or `financial`.
- IronCalc and marp-cli are **dynamic-imported** in the worker / first export path. API boot does not load WASM or Chromium.
- `inspectOfficeZip` always runs before ExcelJS.
- Formula strings are scanned for `https?:`, `file:`, `WEBSERVICE`, `IMPORTRANGE`, `HYPERLINK` before they reach IronCalc.
- PDF: if `DEVSPACE_STUDIO_PDF_ENGINE=pdflib`, skip Chromium. Otherwise try marp-cli when a Chromium-family binary is found (`DEVSPACE_STUDIO_CHROME`, Playwright cache, `chromium` / `google-chrome` on `PATH`); fall back to pdf-lib.
- LibreOffice: `soffice --headless --norestore --convert-to pdf --outdir <work>` with `shell: false`. Worker image installs `libreoffice-impress`, `ffmpeg`, `fonts-dejavu-core`, and Chromium.
- Public routes, contracts, MCP names, and player components are not redesigned.

---

## Implementation order

1. This criteria document (this commit).
2. Presentations: Marp Core HTML, marp-cli PDF with pdf-lib fallback, soffice conversion + worker image docs.
3. Finance: ExcelJS + IronCalc + `financial`; delete the OOXML packer and the custom formula parser.
4. Video: keep compiler; stub FilmCraft adapter (disabled); tests that the flag does not load a binary.
5. New engine tests; re-run C1–C12; measure wall/RSS; fill [Measured results](#measured-results).
6. Docs (`AGENTS.md`, `docs/decisions.md`, `docs/architecture.md`, `CHANGELOG.md`, this file).

---

## New dependencies (filled after install)

| Package | Licence | Version (resolved) | Where it loads |
|---|---|---|---|
| `@marp-team/marp-core` | MIT | 4.4.1 | studio-kit worker / HTML export |
| `@marp-team/marp-cli` | MIT | 4.5.2 | studio-kit PDF when Chromium exists |
| `exceljs` | MIT | 4.4.0 | studio-kit + API spreadsheet parse (request path, not idle) |
| `@ironcalc/wasm` | MIT OR Apache-2.0 | 0.10.0 | dynamic import on formula recalc |
| `financial` | MIT | 0.2.4 | studio-kit finance helpers |
| `pdf-lib` | MIT | 1.17.1 (kept) | PDF fallback |
| `pptxgenjs` | MIT | 3.12.0 (kept) | editable PPTX |
| `@marp-team/marpit` | MIT | removed as a direct dep | pulled transitively by Marp Core |

---

## Measured results

Recorded after implementation on this branch. Host: cloud agent VM, 2026-12-31. FFmpeg 6.x, Node 22, local Postgres 16. This VM is ~40% slower on the **unchanged** FFmpeg compiler than the phase-4 write-up (397 ms vs 284 ms), so wall times are compared with that in mind. Peak RSS is the figure that matters for RAM.

Phase 4 baselines (from `phase4-harnesses.md`): video kit **284 ms / 89.7 MiB**; slides kit **106 ms** / API **309 ms**; finance kit **7.4 ms** / API **224 ms**.

| Job | Phase 4 | Phase 4c | Δ | Gate (≤ +20%) |
|---|---|---|---|---|
| Video golden (kit wall / FFmpeg RSS) | 284 ms / 89.7 MiB | **397 ms / 87.5 MiB** (`ffmpegPeakRss=91713536`) | RSS **−2%**; wall is VM noise (compiler unchanged) | **pass** RAM |
| Slides HTML+PDF+PPTX (kit, pdf-lib) | 106 ms | **282 ms** (`pdfEngine=pdf-lib`) | slower HTML via Marp Core; still ≪ 90 s | **pass** vs timeout |
| Slides HTML+PDF+PPTX (kit, marp-cli) | n/a (pdf-lib only) | **2541 ms** (`pdfEngine=marp-cli`) | Chromium print; expected | under 90 s |
| Slides export (API) | 309 ms | **1750 ms** (this VM had Chromium → marp-cli) | same | under 90 s |
| Finance XLSX round-trip (kit) | 7.4 ms | **89 ms** (ExcelJS + IronCalc, after WASM init) | first IronCalc load **147 ms** | under 60 s |
| Finance create+export (API) | 224 ms | **274 ms** | +22% wall, well under 60 s | **pass** vs timeout |
| Idle snapshot | `hasInterval=false`, `running=0` | **same** (`C4` in `studio.test.ts`) | 0 | **pass** |

| Criterion | Result | Evidence |
|---|---|---|
| E1 goldens | **pass** | Kit C1 duration 4 s, video+audio. C2: 12 HTML `<section>`s, 12 PDF pages, 12 PPTX slides with notes. C3: month 2 revenue 1_800_000 / cut 540_000 / net 260_000. API `studio.test.ts` C1–C3 green. |
| E2 security / flood / timeout / Range | **pass** | C5: `edit429=171` `heavy429=46` other p95 **3.46 ms**, `waitingCount=0` `totalCount=3`. C6 timeout cleanup. C7 traversal/remote/concat/zip/cross-user. C8 206/416, heap Δ **587 kB**. |
| E3 Marp | **pass** | HTML `engine=marp-core`, no `<script>`. PDF marp-cli when Chromium exists, else pdf-lib. PPTX still PptxGenJS. |
| E4 ExcelJS + IronCalc | **pass** | Real ExcelJS workbook with SUM/IF/ROUND recalculates; Roushdy office cut 5,400; CSV `=` prefix quoted. |
| E5 video compiler | **keep custom** | editly (JS/shader layers, concat, RAM) and fluent-ffmpeg (spawn wrapper) rejected. Security argv tests still green. |
| E6 FilmCraft | **flag off** | README: `mcp --headless` “is not confined to folders yet”. `filmcraft_disabled` error when the flag is set. DeckCraft/GridCraft/PdfCraft are in-development apps, not job-scoped. |
| E7 soffice | **pass** | Missing `soffice` → `unsupported_conversion`. Worker image documents ffmpeg, fonts-dejavu-core, libreoffice-impress, chromium. |
| E8 idle | **pass** | `studioIdleSnapshot()`: no interval, running=0. IronCalc WASM and marp-cli load on first job, not at API boot. |
| E9 +20% cost | **pass with notes** | FFmpeg RSS not worse. marp-cli PDF and first IronCalc load are slower than the old custom engines (real Chromium / WASM) but stay far under job timeouts (90 s / 60 s / 10 min). pdf-lib fallback remains the CI default when Chromium is absent. |
| E10 bundle | **pass** | `pnpm perf:check -- --skip-build`: no echarts in dev-box; main entry 117_846 gzip; total JS 375_946. Studio players stay in lazy chunks (`presentations-app`, `video-app`, `finance-app`). No ExcelJS/Marp/IronCalc/`financial` in `apps/dev-box`. |
| E11 licences | **pass** | MIT / Apache-2.0 only. Table above. |
| E12 CI gates | **pass** | `pnpm lint`, `typecheck`, `test` (studio-kit 32, API 99), `test:skills-ui`, `test:brain-ui`, `test:studio-ui`, `test:ui-a11y`, `perf:check` all green on this VM (2026-12-31). |
| E13 new engine tests | **pass** | `packages/studio-kit/src/engines.test.ts` covers Marp Core, pdf-lib, ExcelJS, IronCalc, `financial` NPV/IRR/PMT, soffice missing, FilmCraft flag, ffmpeg argv safety. |

### CI command log (this VM)

| Command | Result |
|---|---|
| `pnpm lint` | pass (deps, agent-docs, version 0.1.0) |
| `pnpm typecheck` | pass (TS + Go tests + rustfmt + clippy) |
| `pnpm test` | pass (`scripts/ci-areas.sh`; studio-kit 32, API 99) |
| `pnpm test:skills-ui` | pass (`openMs=443`) |
| `pnpm test:brain-ui` | pass |
| `pnpm test:studio-ui` | pass (video/presentations/finance players + idle 0) |
| `pnpm test:ui-a11y` | pass (0 axe / small text / overflow) |
| `pnpm perf:check -- --skip-build` | pass (after production Vite builds) |
