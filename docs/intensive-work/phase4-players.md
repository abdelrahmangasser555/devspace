# Intensive Work — Phase 4b: Studio Players UI (Video, Presentations, Finance)

Branch: `intensive-work-04b-players` (off `intensive-work-04-harnesses`)
Language: en-GB
Date opened: 2026-12-31

Styled Dev Box player apps for the three Phase 4 harnesses (Video, Presentations, Finance), built directly on the box with bespoke unified app logos, Explorer double-click integration, external file playback, and a shared idle-safe job progress tray.

---

## Pass criteria (defined before code)

| # | Criterion | How it is proved | Budget / gate |
|---|---|---|---|
| P1 | Video player & studio | Create/list projects, stream video via `POST /v1/studio/stream-ticket` with Range seeking, inspect multi-track timeline (clips, overlays, audio, captions), trigger render with live progress/cancel, inspect probe metadata, restore revision | Video plays & seeks (Range 206); timeline & probe render; job progress & cancel work |
| P2 | Presentations viewer | Create/list decks, slide stage with thumbnails rail, keyboard nav (`ArrowLeft`/`ArrowRight`/`Home`/`End`/`f`), fullscreen present mode, theme switch (`gaming`/`sketchbook`/`studio`/`export`), export HTML/PDF/PPTX with job status, PDF & deck HTML viewing | All slide block types render; keyboard nav + fullscreen work; exports trigger & complete |
| P3 | Finance studio | Create/list models, edit assumptions with `expectedRevision` (409 conflict handled), view P&L / cash flow / scenario comparison SVG charts in en-GB EGP with units, load Brain actuals, export XLSX/MD/HTML, view paged spreadsheet (`.xlsx`/`.csv`) with sheet tabs, view sanitised HTML report in sandboxed `<iframe>`, create & transition invoice drafts | Editing an assumption updates results immediately; charts show en-GB EGP + units; report iframe is `sandbox=""` |
| P4 | External files & Explorer integration | Double-click or "Open in ..." from Explorer opens any workspace `.mp4`/`.webm`/`.mov`, `.pdf`, `.pptx`, `.xlsx`/`.csv`, or report/deck `.html` in the matching player — even files NOT created by the harness | Compatible files open with zero render job; missing LibreOffice shows a clean `unsupported_conversion` message |
| P5 | Zero idle request flood | Leave each player open & idle (no running jobs) for 4 s and count `/v1/studio/*` network requests | **0** polling requests while idle or when `document.hidden` is true |
| P6 | Open time & lazy bundle budget | Measure open time in Playwright + run `pnpm perf:check` | Each player opens in **< 1 500 ms**; main `index-` gzip chunk **≤ 185 kB** (does not grow materially); total dev-box JS gzip **≤ 450 kB**; players are lazy-loaded |
| P7 | Desktop smoothness & turbine untouched | `pnpm perf:check` across Gaming, Sketchbook (Comfy), Studio | Median **~60 fps** (gate ≥ 24, target ≥ 55); turbine SVG/animation untouched; zero `backdrop-filter` blurs |
| P8 | Accessibility, typography & themes | `pnpm test:ui-a11y` across Gaming, Sketchbook (Comfy), Studio at 1440×900 and narrower (1024×768) | **0** axe WCAG 2 A/AA violations; **0** text nodes < 11 px; **0** horizontal container overflows |
| P9 | Polish rounds & media | At least 2–3 visual polish rounds with screenshots + short videos captured per round into `/workspace/devspace-intensive-media/phase4/round{N}/` | All 3 themes captured every round; final videos recorded for Gaming, Sketchbook, Studio |
| P10 | Full CI gates green | `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:skills-ui`, `pnpm test:brain-ui`, `pnpm test:studio-ui`, `pnpm test:ui-a11y`, `pnpm perf:check` | All 8 gates pass; `test:studio-ui` wired into `.github/workflows/ci.yml` |

---

## Polish rounds & measured results

### Polish rounds
- **Round 1** (`/workspace/devspace-intensive-media/phase4/round1/`): First full build of Video, Presentations, and Finance players with bespoke 48×48 unified app logos and Explorer double-click integration. Visual inspection + axe audit caught a CSS class collision with the Studio theme backdrop (`.ds-studio-band`), primary button contrast on bright accents, and keyboard focusability on scrollable regions.
- **Round 2** (`/workspace/devspace-intensive-media/phase4/round2/`): Scoped all player classes to `.ds-sp-*` (eliminating backdrop collision and all horizontal overflows), switched primary buttons to high-contrast ink/paper tokens across Gaming, Sketchbook (Comfy), and Studio, and added `tabIndex={0}` to scrollable containers. 9/10 screens hit 0 axe violations; 1 badge contrast issue remained on light Studio slide stages inside the dark Studio OS theme.
- **Round 3 (Final)** (`/workspace/devspace-intensive-media/phase4/round3/`): Scoped light/dark slide-stage badge and table tokens, widened chart Y-axis left padding (`padL = 78`) so `EGP 234.5k` never clips, formatted ffprobe container labels cleanly (`MP4 · 0 cc`), and tightened Finance's top form so KPIs + both SVG charts sit above the fold. **12/12 screens across Gaming, Sketchbook, and Studio at 1440×900 and 1024×768 passed with 0 axe violations, 0 text < 11 px, and 0 horizontal overflows.**
- **E2E fixes caught by `test:studio-ui`**: wired Video overlays to `POST /v1/studio/video/:id/overlay` with history rotation, captured `Escape` in fullscreen Present mode so it exits fullscreen without closing the Presentations window, fixed invoice line `quantity` field, and fixed a Postgres `FOR UPDATE`-with-aggregate error in `nextInvoiceNumber` using `pg_advisory_xact_lock`.

### Measured pass criteria

| # | Criterion | Status | Measured |
|---|---|---|---|
| P1 | Video player & studio | **pass** | Opens in **387 ms**; Range stream ticket playback + seek, timeline overlay, revision restore, render job & probe verified in `test:studio-ui` |
| P2 | Presentations viewer | **pass** | Opens in **897 ms**; thumbnails rail, keyboard nav (`ArrowLeft`/`ArrowRight`/`Home`/`End`/`f`), fullscreen Present mode (`Escape` safe), theme switch, HTML/PDF/PPTX export, PDF & deck HTML viewing |
| P3 | Finance studio | **pass** | Opens in **1 186 ms**; assumptions edit + immediate recalculation, en-GB EGP P&L + Cash Flow SVG charts, scenario compare, Brain actuals, paged XLSX/CSV spreadsheet, `sandbox=""` HTML report, invoice draft & issue |
| P4 | External files & Explorer | **pass** | Double-click & "Open in …" action in Explorer routes `.mp4`/`.webm`/`.mov`, `.pdf`/`.pptx`, `.xlsx`/`.csv`, and `.html` reports/decks; external CSV & HTML report verified with no render job; `unsupported_conversion` handled cleanly |
| P5 | Zero idle request flood | **pass** | **0** `/v1/studio/*` requests during 4 s idle window in `test:studio-ui`; poller backs off and pauses when idle or `document.hidden` |
| P6 | Open time & lazy bundle | **pass** | Open times **387 / 897 / 1 186 ms** (< 1 500 ms); main `index-` gzip **117 846 B** (≤ 185 000 B); total dev-box JS gzip **375 946 B** (≤ 450 000 B); lazy chunks: video **4.54 kB**, slides **4.58 kB**, finance **6.49 kB**, shared **2.37 kB** |
| P7 | Desktop smoothness & turbine | **pass** | `perf:check` median **60.4 fps** on Gaming, Sketchbook, and Studio; turbine SVG/animation untouched; 0 `backdrop-filter` blurs |
| P8 | Accessibility & themes | **pass** | `test:ui-a11y` + Round 3 studio audit: **0** axe WCAG 2 A/AA violations, **0** text < 11 px, **0** horizontal overflows across all 3 themes at 1440×900, 1280, and 1024×768 |
| P9 | Polish rounds & media | **pass** | 3 rounds captured under `/workspace/devspace-intensive-media/phase4/round{1..3}/` with final MP4 videos for Gaming (971 kB), Sketchbook (813 kB), Studio (486 kB) |
| P10 | Full CI gates | **pass** | `pnpm lint`, `pnpm typecheck`, `pnpm test`, `test:skills-ui` (448 ms), `test:brain-ui` (360 ms), `test:studio-ui`, `test:ui-a11y`, `perf:check` all green; `studio-ui-test.mjs` wired in `.github/workflows/ci.yml` |
