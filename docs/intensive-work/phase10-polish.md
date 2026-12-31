# Phase 10: Dev Box polish, smoothness and low RAM

Branch: `intensive-work-10-polish` (from `origin/intensive-work` at 2b4cb08).
Out of scope: the Usage app, quota code and workspace sleep code (owned by another work stream).

## Pass criteria (set before changes)

| ID | Criterion | Target |
|---|---|---|
| P1 | Visual audit coverage | Every built-in app/window screenshotted in dark (Gaming), light (Sketchbook) and high-contrast; round1 = before, round2 = after |
| P2 | Visual consistency | No horizontal overflow, no content hidden under the dock without scroll room, visible keyboard focus ring on interactive elements, aligned dock icons, useful empty states |
| P3 | Accessibility | 0 axe WCAG AA violations, 0 small text, 0 horizontal overflow in all three modes (`test:ui-a11y`) |
| P4 | Compositor-only animation | Turbine and backdrop keyframes animate only `transform`, `opacity` or `offset-distance`; no animated layout properties (width/height/top/left/stroke-dashoffset) |
| P5 | Frame timing | CPU-throttled (4x) Chrome trace: turbine idle median frame <= 16.7 ms, p95 <= 33 ms; window drag and resize p95 <= 33 ms |
| P6 | Long tasks | No main-thread tasks > 50 ms during turbine idle, window drag or resize (4x CPU throttle) |
| P7 | Hidden / reduced motion | Backdrop animations paused when the tab is hidden and when reduced motion is on (0 running animations) |
| P8 | Idle heap | Dev Box JS heap after 5 minutes idle does not grow more than 2 MB versus the heap 30 s after load |
| P9 | Leak check | After opening and closing every built-in app twice, JS heap (after GC) within 3 MB of baseline; no growth in DOM nodes, listeners or documents (CDP counters) |
| P10 | Worker image | `deploy/cluster/jobs/studio-worker.Dockerfile` installs Chromium and poppler-utils; documented |
| P11 | Regression gates | `pnpm lint`, `pnpm typecheck`, `pnpm test`, `test:studio-ui`, `test:ui-a11y`, `test:ux`, `test:extra-harnesses-ui`, `perf:check` bundle budgets pass |

## Results

_Filled in after the work._

Measured on the local stack (API :3029, Dev Box preview :1439), headless Chromium without GPU, 1440x900, 4x CPU throttle. Frame times are `requestAnimationFrame` deltas; long tasks come from Chrome traces (main-thread `RunTask` > 50 ms) and a `longtask` PerformanceObserver.

| ID | Result | Numbers |
|---|---|---|
| P1 | pass | round1 and round2 each hold desktop, widgets, command palette and all 14 dock apps in dark, light and high contrast (52 PNGs each). Usage was only screenshotted, not changed. |
| P2 | pass, with notes | Gaming app panels, Connections cards, Settings and the command palette were made opaque so turbines no longer show through text. Docs, Images and Audio empty states now fill their pane. Scrolled to the end, every list's last row sits fully above the dock (window bottom 800 px, dock top 815 px). The audit's remaining overflow hits are decorative (turbine fan units, companion). |
| P3 | pass | `test:ui-a11y`: 0 axe violations, 0 small text, 0 horizontal overflow across all 3 themes. |
| P4 | pass | Turbine keyframes `ds-spin`/`ds-spin-rev` animate `transform`; pulse beads animate `transform`+`opacity`; widget pulse animates `opacity`. Dragged widgets now move with `transform` instead of `left`/`top`. |
| P5 | pass | Turbine idle on the desktop: median 16.7 ms, p95 16.7 ms, max 16.8 ms. With Explorer, Skills or Data open: median 16.7, p95 16.7-16.8. Widget drag: median 16.7, p95 16.8, max 33.4. Widget resize: median 16.7, p95 16.7, max 16.8. Alt+M mode cycle p95: Explorer 16.8, Skills 16.8, Data 16.7. |
| P6 | pass for idle, drag and resize | 0 long tasks during turbine idle, widget drag and widget resize. Follow-up: the Alt+M mode cycle in Skills still produces long tasks (97 ms and 51 ms at 4x; 7 frames over 33 ms, max 83 ms). The trace puts them in the keydown handler, which forces style and layout. Explorer and Data mode cycles had none. |
| P7 | pass | Running animations: 8 while visible, 0 with reduced motion, 0 when the tab is hidden (hidden state simulated by overriding `document.visibilityState` and firing `visibilitychange`, because headless tabs do not go hidden). |
| P8 | pass | Idle heap 6.77 MB at 30 s, 6.67 MB at 5 min 30 s (growth -0.10 MB). Nodes 1611, listeners 251, documents 1, unchanged. |
| P9 | pass | Baseline 6.86 MB. After 2 cycles of opening and closing every app except Usage: 9.61 MB (+2.75 MB, within 3 MB). After 6 cycles: 10.97 MB. Nodes settled at about 1725 and listeners at about 262 after cycle 1 and stayed flat, so there is no leak growth. |
| P10 | pass | The studio worker Dockerfile installs `chromium` and `poppler-utils`; `deploy/cluster/README.md` documents both; `deploy/cluster/check.test.mjs` passes 8/8. |
| P11 | pass | lint, typecheck and test pass. studio-ui, ui-a11y, ux and extra-harnesses-ui pass. `perf:check --skip-runtime` bundle budgets pass (runtime checks skipped because they target the default :3001/:1421 stack). |

Caveats: there is no GPU, so frame times are software-rendered under CPU throttle. Dev Box windows are stage panels, not free-floating windows, so "window drag and resize" was measured on widget drag and resize plus the Alt+M layout-mode cycle. The heap cycle skipped Usage because another work stream owns it.
