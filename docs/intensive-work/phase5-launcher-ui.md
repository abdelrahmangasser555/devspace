# Intensive Work — Phase 5b: Native G3 Code & Devsist Launcher UI

Branch: `intensive-work-05b-launcher-ui` (off `origin/intensive-work-05-launcher` @ `bdc5365`)
Language: en-GB
Date opened: 2026-12-31

First-class Dev Box UI for the per-user G3 Code (`g3-code`) and Devsist (`openbot`) launcher built in Phase 5.
No changes to the `t3code` or `openbot` forks; uses the typed `@devspace/api-client` launcher client (`cookieTransport` in browser preview, `tauriTransport` in Tauri) and local fixture stand-ins during tests.

---

## Pass criteria & measured results

| # | Criterion | Measured result | Gate | Status |
|---|---|---|---|---|
| U1 | Dock state indicators & context menu | Live badges (`ready` emerald dot, `starting`/`stopping` spinner, `crashed`/`unhealthy` alert badge, `stopped` idle); right-click & Shift+F10 context menu with all 5 actions (Focus/Open, Restart, Stop process, View logs, Open folder in G3 Code) | All 5 actions work; Escape/outside click closes; 0 axe violations | **PASS** |
| U2 | Single-instance open & rapid clicks | 8 rapid dock clicks kept **1** window, **1** `sessionId`, and **1** `pid` (deduplicated in-flight start promise + focus-only dock click for launcher apps) | 1 window, 1 session/pid | **PASS** |
| U3 | Starting splash, clean embed, zero token leakage | Staged splash while `starting` (no blank iframe); cold open **457 ms** (budget < 3,000 ms), warm reopen **269 ms** (budget < 500 ms); `assertSafeEmbedUrl` rejects any token/ticket in URL; handoff header sent via strict-origin `postMessage` only | Cold < 3,000 ms, warm < 500 ms, 0 tokens in URL | **PASS** |
| U4 | Clean error states & crash recovery | `crashed` renders en-GB recovery card with **Retry** (`startLauncherApp({ retry: true })`) + **View logs**; also handles `unready`/`unhealthy`, `sign_in_required`, `rate_limited`, and `stopped` | Crash → Retry restores `ready` | **PASS** |
| U5 | Keep-alive touch & minimise/close semantics | Focused visible window touches every 60 s (paused when hidden/unmounted); Minimise/Close keeps backend running (dock stays `ready`); Stop explicitly stops process | Close ≠ Stop; Stop → `stopped` | **PASS** |
| U6 | Running apps panel | Accessible from TopStatusBar ("Running apps" popover) and Settings; shows live state, RAM (`rssBytes`), uptime, PID, version, redacted logs tail, Focus/Open, Restart, Stop | Live metrics, logs tail, working controls | **PASS** |
| U7 | Explorer & Brain deep links | Explorer toolbar/project/file "Open in G3 Code" opens G3 Code with `/workspaces…` target badge; Brain Today "Open Devsist chat" opens Devsist with `Chat: brain-today` target badge | Both deep links focus window with target | **PASS** |
| U8 | Zero idle polling & SSE first | `subscribeLauncherApp` uses SSE `/events` first with backoff fallback, pauses on `document.hidden`, aborts on `stopped`/`crashed`/`ready` and unmount; **0** `/v1/launcher/*` requests during 4 s pre-launch & post-stop idle windows | 0 idle requests | **PASS** |
| U9 | Themes, responsive widths, a11y, bundle & FPS | 3 polish rounds across Gaming, Sketchbook (Comfy), and Studio at 1440×900 & 1024×768; **0** axe WCAG 2 A/AA violations, **0** fonts < 11 px, **0** horizontal overflow; desktop **60.4 fps** across all 3 themes; lazy chunks: `launcher-app` **2.84 kB** gzip, `running-apps-panel` **1.46 kB** gzip, main entry **122.29 kB** gzip (≤ 185 kB budget) | 0 axe, ≥ 11 px, ~60 fps, within bundle budget | **PASS** |
| U10 | Automated Playwright suite & CI | `pnpm test:launcher-ui` wired in `package.json` and `.github/workflows/ci.yml`; all suites pass | 100% green | **PASS** |

---

## Polish rounds

- **Round 1** (`/workspace/devspace-intensive-media/phase5/round1/`): Initial implementation across Gaming, Sketchbook, Studio (1440×900 & 1024×768 + MP4s). Caught 4 issues: Studio is a dark theme (light overrides caused contrast violation on dock menu), Running Apps popover `min-width` spilled slightly past popover border in Sketchbook, TopStatusBar `2 on` wrapped onto 2 lines at 1024 px, and `version: "dev"` displayed as `vdev`.
- **Round 2** (`/workspace/devspace-intensive-media/phase5/round2/`): Fixed Studio dark-theme styling, Running Apps popover container width (`344px`), compact TopStatusBar count (`0` / `1` / `2` with `white-space: nowrap`), and semver-only `v` prefix. Verified visually and spotted dock menu button background rule truncation in `desktop.css`.
- **Round 3** (`/workspace/devspace-intensive-media/phase5/round3/`): Restored full `desktop.css` with solid opaque high-contrast dock menu items across all 3 themes and tightened Running Apps action buttons onto a single row. Verified **0** axe violations, **0** small-text nodes, **0** overflow across all 3 themes and both widths.
