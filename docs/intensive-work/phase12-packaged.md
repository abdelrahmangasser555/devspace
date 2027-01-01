# Phase 12: packaged Dev Box window and Windows installer

Branch: `intensive-work-12-packaged` (from `origin/intensive-work` at 3023515).
Local API and local Postgres only. Never Neon. Never `main`, never a PR.

## Pass criteria (set before changes)

| ID | Criterion | Target |
|---|---|---|
| K1 | Linux packages build | `tauri build` produces a deb and/or AppImage for `apps/dev-box`; sizes recorded (phase 6 baseline: deb 6.91 MiB, AppImage 81.49 MiB) |
| K2 | Packaged app runs on a real X display | The installed/extracted package opens its main window under Xvfb (or the box desktop) and renders the Dev Box |
| K3 | WebDriver drive | tauri-driver + WebKitWebDriver (or equivalent driving the real WebKitGTK window) signs in as `admin@devspace.local` against the local API |
| K4 | External native windows | With `DEVSPACE_LAUNCHER_REAL=1`, opening G3 Code and Devsist from the dock creates separate native windows via `launcher_window.rs`, titled `G3 Code — DevSpace` and `Devsist — DevSpace`, already signed in (app content, not a sign-in form) |
| K5 | Single instance | Starting the packaged binary a second time does not create a second main window; the existing one is focused |
| K6 | Deep link | `devspace://...` reaches the running instance and navigates (Explorer/Brain) without a second instance |
| K7 | Window bounds restore | Move/resize the main window, close, reopen: bounds restored within a few px |
| K8 | Measurements | Cold start to visible main window, idle RSS of the packaged process tree, external-window open time for G3 Code and Devsist (cold and warm) |
| K9 | Media | Screenshots and an ffmpeg x11grab video of the real desktop windows in `/workspace/devspace-intensive-media/phase12/packaged/` |
| K10 | Windows installer in CI | A GitHub Actions job on `windows-latest` builds a real NSIS installer (MSI if reasonable) for the Dev Box, uploads it as an artifact, and is green on a pushed branch run |
| K11 | Unsigned builds | With no signing secrets the build succeeds and produces unsigned installers; updater signing runs only when `TAURI_SIGNING_PRIVATE_KEY` is present |
| K12 | Windows smoke test | If feasible in CI: silent install, launch, health/startup check, uninstall |
| K13 | Gates | `pnpm lint`, `pnpm typecheck`, `pnpm test`, `cargo test --workspace`, `cargo clippy --workspace --all-targets -- -D warnings` pass |

## Results

Local setup: API on :3039 from this worktree (local Postgres `devspace`, `DEVSPACE_LAUNCHER_FIXTURE=0`, forks `/workspace/dsw-forks/t3code` and `/workspace/dsw-forks/openbot`), Xvfb `:42` with xfwm4, deb extracted to `/workspace/dsw-12pkg-install`, isolated `HOME=/tmp/p12-home`. Driven with `tauri-driver` 2.2.0 + `WebKitWebDriver` 2.54 (`scripts/phase12/`).

| ID | Result | Numbers / evidence |
|---|---|---|
| K1 | pass | deb 7.01 MiB (7,351,556 B); AppImage 93.56 MiB (98,109,944 B; phase 6 recorded 81.49 MiB). |
| K2 | pass | Main window `DevSpace Dev Box` opens on Xvfb and renders the desktop (`01-launch.png`, `02-signed-in-desktop.png`). |
| K3 | pass | WebDriver signed out, set the API address to `http://127.0.0.1:3039`, signed in as `admin@devspace.local`; `/v1/me` returned 200 for that user. Session survived relaunch. |
| K4 | pass | Separate native windows `G3 Code — DevSpace` and `Devsist — DevSpace` (xwininfo + WebDriver titles), both signed in through the bootstrap ticket: G3 shows its project/agent setup, Devsist shows `usr_f2d0574c8b045d6039e31af4 … ready`, no password fields (`03`–`05` PNGs). |
| K5 | pass | Second launch: still 1 `DevSpace Dev Box` window and 1 `devspace-dev-box` process. |
| K6 | pass | Second launch with `devspace://open/g3-code` was handed to the running instance, which started G3 Code and opened its external window; no second instance. |
| K7 | pass (after fix) | Before the fix the main window always reopened at 1100x720+0+0. Now: moved to 1240x800+140+90, reopened 1240x800+140+90; later 1180x760+60+40, reopened the same (`07`, `08`). External window bounds were already persisted. |
| K8 | pass | Cold start: main window mapped 86–114 ms after exec; WebDriver launch to rendered desktop 951–1132 ms. Idle RSS, main window only: 714 MiB for the tree (app 181, WebKit network 52, WebKit web 481); the app process alone is 181–199 MiB (phase 6 idle RSS 161 MiB). With both external windows open: 1523 MiB tree. External windows, runtime already warm: G3 window 82 ms / content 1751 ms, Devsist window 67 ms / content 272 ms; reopen after close: G3 67 / 1631 ms, Devsist 72 / 285 ms. First-ever G3 open (runtime cold) took about 2.3 s to create the window. |
| K9 | pass | `/workspace/devspace-intensive-media/phase12/packaged/`: `01`–`08` PNGs and `packaged-e2e.mp4` (31 s, x11grab). |
| K10 | pass | `.github/workflows/windows-installer.yml` on windows-latest builds NSIS + MSI for Dev Box and Admin Desktop. Green run: https://github.com/abdelrahmangasser555/devspace/actions/runs/53063629927 . Artifact `windows-installers` 18,760,124 B (zip): Dev Box NSIS 3.85 MiB, Dev Box MSI 5.38 MiB, Admin NSIS 3.82 MiB, Admin MSI 5.30 MiB. |
| K11 | pass | `scripts/tauri-build.mjs` turns updater artifacts off when `TAURI_SIGNING_PRIVATE_KEY` is missing, so unsigned builds exit 0 (Linux deb verified locally, Windows in CI). With the key set, signing is unchanged. |
| K12 | pass | CI smoke test: NSIS `/S` install to `%LOCALAPPDATA%\DevSpace Dev Box`, `devspace://` registered, app launched and after 20 s was running, responding, title `DevSpace Dev Box`, 7 WebView2 processes, 33.4 MiB working set; silent uninstall removed it. The Dev Box has no HTTP health endpoint, so the check is process/window based. |
| K13 | pass | lint, typecheck, `cargo test --workspace` (60 passed), clippy `-D warnings` pass. `pnpm test` failed once on `X8 extra job timeout and cancel cleanup` (timing), passed on rerun, and that file passed twice alone. |

Caveats: the packaged app defaults to API `http://127.0.0.1:3001`; on this box that is another stack's API without launcher routes, so the API address must be set to the local test API on the sign-in screen. Devsist briefly shows "Open this window from Dev Box" until the bootstrap finishes (about 20 s on the first cold open, then signed in). Xvfb has no GPU, and WebKit ran with default settings. RSS is resident memory summed over the process tree, so shared WebKit pages are counted more than once.
