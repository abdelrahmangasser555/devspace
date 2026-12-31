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

*(Updated after each round.)*
