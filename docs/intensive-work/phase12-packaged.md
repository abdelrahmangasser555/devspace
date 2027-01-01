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

_Filled in after the work._
