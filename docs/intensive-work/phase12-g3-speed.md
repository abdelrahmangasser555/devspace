# Phase 12: G3 Code cold open and idle RSS

Branch `intensive-work-12-g3speed` from `origin/intensive-work` (3023515). Fork work on t3code PR #2 branch `cursor/devspace-launcher-integration-8c87`.

## Pass criteria (set before changes)

| # | Criterion | Target |
|---|---|---|
| G1 | Real launcher cold open of G3 Code, dock click to external window verified (`REAL G3 Code: cold=`) | median and p95 under 3,000 ms over 5 runs |
| G2 | G3 Code idle RSS across the process tree, as reported by the real launcher test | toward 300 MB, lower than the ~405 MB baseline |
| G3 | Warm reopen of G3 Code | not worse than baseline |
| G4 | Devsist real cold open and RSS | not worse than baseline |
| G5 | t3code fork lint, type and test hooks, and its DevSpace tests | green; no em dashes in product copy |
| G6 | devspace gates: lint, typecheck, test, launcher-ui fixture and real | green |

Measurement: `DEVSPACE_LAUNCHER_REAL=1 pnpm test:launcher-ui`, 5 runs before and 5 after, median and nearest-rank p95. Profile with `--cpu-prof` and timestamps.

## Profile

Real launcher baseline, 5 runs, `DEVSPACE_LAUNCHER_REAL=1 pnpm test:launcher-ui`:

| Run | G3 cold ms | G3 warm ms | G3 RSS MB | Devsist cold ms | Devsist RSS MB |
|---|---:|---:|---:|---:|---:|
| 1 | 3250 | 361 | 402 | 1025 | 40 |
| 2 | 5540 | 621 | 401 | 764 | 41 |
| 3 | 3498 | 381 | 405 | 787 | 41 |
| 4 | 3315 | 349 | 405 | 799 | 41 |
| 5 | 3452 | 355 | 406 | 807 | 41 |

G3 cold median 3452 ms, nearest-rank p95 5540 ms. Warm median 361 ms. RSS median 405 MB.

Cold open breakdown from timestamps:

- Process spawn is about 25 to 40 ms. The socket listens about 700 ms after process start.
- The socket accepts connections before request handlers are attached. Until then `/health` returns 503 `{"status":"starting"}`. The launcher waits for HTTP 200, which arrives about 1300 to 1400 ms after process start. `curl -s` without the status code mistakes listen for ready.
- From listen to handler attach is about 650 ms. CPU samples in that window are Effect layer and route construction, mostly inside the Schema chunk, plus about 135 ms idle and GC. SQLite setup and migrations are tens of milliseconds. A single-file esbuild bundle of the server started slower than the split dist (about 1150 ms to listen versus about 700 ms).
- After start returns, bootstrap POST is about 10 ms, then the client loads the app. `ownerWindow` is about 2.9 MB raw and about 861 KB brotli. One client long task is about 340 ms while the shell evaluates. The first-run gate then navigates to `/welcome`. Forcing bootstrap `next=/welcome` did not shorten networkidle.
- Playwright `networkidle` adds about 500 ms after the last request.

Idle RSS before the UI is about 292 MB for the main process plus about 51 MB for the Effect proxy process. The proxy is mostly the shared Node binary (about 40 MB shared clean, about 11 MB private). After the UI loads, the tree is about 405 MB. Lower heap caps saved about 20 MB on the main process and slowed or did not reliably improve cold open. `--optimize-for-size` reduced RSS slightly and made cold open slower.

## Attempt that was reverted

An early `/health` 200 at listen, with bootstrap requests queued until the real handler attached, made the launcher return start around 700 ms. The replayed browser bootstrap then returned 503, so the window never reached the app. The experiment was reverted. The t3code fork is unchanged at `27639f465f`.

## Result

No product performance change was kept. G1 and G2 are not met. Packaging from `origin/intensive-work` (`0b14b9a`) was merged into this branch as `41a0a15`. This branch was not merged into `intensive-work`.
