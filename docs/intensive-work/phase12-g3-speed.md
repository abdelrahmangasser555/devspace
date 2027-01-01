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

## Earlier result

No product performance change was kept. G1 and G2 are not met. Packaging from `origin/intensive-work` (`0b14b9a`) was merged into this branch as `41a0a15`. This branch was not merged into `intensive-work`.

## Current plan: launch animation and lower server memory use

The owner accepts G3 Code launches longer than 3 seconds and prioritizes server RAM. Hover prewarming and the keep-warm toggle were dropped. Apps start only when the user opens them and still stop after the normal idle period. The default server readiness timeout is now 15 seconds (override with `LAUNCHER_READY_MS`); the splash times out after 45 seconds.

G3 Code and Devsist show a branded turbine splash in the external window and on the dock tile as soon as the user clicks. The stages are driven by the launcher: starting server, signing in (server ready and handoff issued), and loading workspace (external window navigated). The destination document contains the same splash, provided by a small launcher preload, and fades out when the workspace renders. Errors and timeouts show Retry and Close. The splash supports reduced motion, high contrast, and large text. CSS animations and transitions change only transform and opacity.

In the browser, the dock splash was attached 9 to 14 ms after clicking in three normal launches. Two animation frames later was 93 to 114 ms after clicking; opening the popup itself takes most of that time. The Dev Box is run here as a Vite development build. Longer tasks were still observed outside the splash code: about 170 ms of existing Dev Box rendering when the launcher reported ready, and the G3 Code client's own startup. The splash's own JavaScript was a few milliseconds.

### Server processes and local packaged client

The launcher forces `DEVSPACE_LAUNCH_WINDOW=none` and `T3CODE_NO_BROWSER=1` for G3 Code. The server runs `t3 devspace start`. Its only child in the measured launches was G3 Code's own Effect proxy helper; no browser or Electron process ran on the server. The web client executes on the user's device.

The G3 Code server still serves the web client bundle. Loading that bundle from assets packaged in the Tauri app was checked against the running server and was not enabled:

- `POST /devspace/bootstrap` from the Dev Box origin returned 303 and set an HttpOnly, SameSite=Lax session cookie. It returns no token to JavaScript. The same request from `tauri://localhost` and `http://tauri.localhost` returned 403 `bootstrap_origin`.
- The packaged G3 server responds with `access-control-allow-origin: *` and no `access-control-allow-credentials`. Browsers reject credentialed cross-origin reads with these headers. SameSite=Lax also prevents the session cookie from authenticating cross-site requests from a separate desktop origin.
- The existing Tauri window avoids this by loading the server origin first and posting the ticket from that same origin.
- Dev Box's Tauri CSP `connect-src` does not allow arbitrary G3 Code origins. Serving G3 Code from the main Tauri origin would also need a separate isolated origin so the G3 client cannot share Dev Box's local origin and privileges.
- The web client derives its primary HTTP and WebSocket URLs from the window origin in normal use, so it would need a new runtime configuration for a packaged copy. The built web client is about 284 MiB, or 159 MiB without source maps, and would have to stay version-compatible with each user's server.

A safe local version would require coordinated fork and desktop changes: an isolated custom protocol, an explicit origin allow-list, a new way to retain and send authenticated credentials without exposing the HttpOnly session to JavaScript, WebSocket authentication, and version matching. Until then, serving static files from the server preserves the existing bootstrap contract and costs little RAM. The t3code fork remains unchanged at `27639f465f`.

### Server-side memory per user

Measured on 1 January 2027 (Cairo time) for one real G3 Code instance. Values are MiB, summed across the process tree. Raw samples are in `phase12-g3-memory.json`.

| Phase | Samples | Median RSS | RSS range | Median main server RSS | Median proxy RSS |
|---|---:|---:|---:|---:|---:|
| Startup | 33 | 377.8 | 90.8 to 420 | 327.6 | 50.2 |
| Idle, 15 seconds after the workspace opened | 10 | 383.6 | 383.2 to 384.7 | 334.2 | 49.4 |
| Active, five client reloads and repeated requests | 30 | 408.6 | 385 to 413.5 | 359.1 | 49.5 |
| Idle again, 10 seconds after activity | 5 | 388 | 387.3 to 388.5 | 338.5 | 49.5 |

Median proportional set size (PSS), which divides shared pages between processes, was 290.2 MiB at idle and 313.8 MiB in the median active sample. RSS counts shared pages in every process. No coding agent turn was run during this measurement. This is one user's instance; concurrent users were not measured.

The real launcher test also recorded G3 Code at 3257 ms cold, 497 ms warm, and 413 MB, and Devsist at 1997 ms cold, 653 ms warm, and 66 MB.

## Verification

`pnpm lint`, `pnpm typecheck`, `pnpm test`, and the fixture and real launcher UI tests passed. One real-launcher run failed when Devsist showed "Cannot reach DevSpace" while the machine was under load and another executor was changing the Devsist headless server. The runs before and after it passed. The final real run recorded G3 Code at 3318 ms cold, 390 ms warm, and 412 MB, and Devsist at 1888 ms cold, 499 ms warm, and 67 MB.

The browser launch was recorded and checked visually. Tauri code compiled and its launcher tests passed, but the native desktop splash was not visually exercised in a packaged desktop build.
