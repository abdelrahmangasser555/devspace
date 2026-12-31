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
