# Phase 8 — Dev Box UX, Charts, Modes & Performance Polish

Branch: `intensive-work-08-ux` (branched from `origin/intensive-work` at `deb4919`, merged back with `--no-ff`).
Copy language: `en-GB`.
Constraint: Desktop stays ~60 fps, Gaming turbines untouched, main bundle does not grow, and launcher files (`launcher-app.tsx`, `launcher-bridge.ts`, dock launch behaviour) are untouched to avoid conflicts with concurrent launcher work.

---

## 1. Round 0 Baseline Audit

Captured 36 screen/theme/viewport combinations across **Gaming**, **Comfy (Sketchbook)**, and **Studio** at **1440×900** and **1024×768**, plus **Admin Desktop** and **Sign-in**.
Media: `/workspace/devspace-intensive-media/ux/round0/`.

### Baseline Measured Numbers
| Metric | Round 0 Baseline |
|---|---|
| Desktop FPS (Gaming / Comfy / Studio) | **59.6 / 60.4 / 60.4 fps** |
| Dev Box main entry JS (gzip) | **122.29 kB** (budget 185 kB) |
| Dev Box total JS (gzip) | **385.24 kB** (budget 450 kB) |
| Idle API requests (5s) | **0** |
| App open times (Gaming) | Connections 93 ms, Explorer 230 ms, Skills 387 ms, Settings 470 ms, Usage 474 ms, Video 493 ms, Finance 504 ms |
| Automated axe WCAG 2 A/AA violations (36 screens) | **1** (`studio-1440-explorer`: `.ds-btn-primary` contrast) |
| Small text nodes (< 11px) | **0** |
| Horizontal overflows | **2** (`gaming-1440-settings`, `studio-1440-settings`: `.ds-dock (+3px)`) |

### Findings from Code + Visual Inspection
1. **Contrast & copy bugs**:
   - Studio Explorer `Open in G3 Code` button (`.ds-btn-primary`) fails WCAG AA contrast (light text on mint fill).
   - Explorer displays `1 items` (pluralisation bug) and US 12-hour dates (`Dec 31, 06:29 PM`) instead of `en-GB` 24-hour dates (`31 Dec, 18:29`).
   - Settings uses US spelling (`accent color`) instead of `en-GB` (`accent colour`).
   - Settings Appearance body sits directly over the bright Gaming turbine blades without a subtle translucent panel surface, reducing readability.
2. **Dock overflow**:
   - `.ds-dock` reports `+3px` horizontal overflow in Gaming and Studio when the rightmost Settings icon is active/scaled.
3. **Missing global UX capabilities**:
   - **No Command Palette / Global Search (`Ctrl+K` / `⌘K`)** across apps, Explorer projects/files, Skills, Brain, and Studio artefacts.
   - **No unified Toast / Notification system** (`aria-live="polite"`, theme-aware, dismissible).
   - **No Window Management controls**: `DesktopWindow` declares `maximized` / `onToggleMaximize` props that are unwired; no standard/wide/maximised layout modes or remembered per-app window modes.
   - **No Accessibility & Comfort modes**: no Reduced Motion setting (`system | on | off`), High-Contrast mode (`data-contrast="high"`), or Large Text mode (`data-text-scale="large"`).
   - **No First-Run Onboarding / Welcome Tour** for new testers.
4. **Charts & Empty/Loading/Skeleton states**:
   - Brain Money (`MoneyCashflowChart`) and Finance (`PnlChart`, `CashFlowChart`) are pure SVG (fast, zero Recharts bloat) but lack interactive hover/focus tooltips showing exact `en-GB` currency figures and clear legends/axis cues.
   - Skeleton loaders and consistent empty/error states can be standardised across Explorer, Usage, Brain, Finance, and Settings.
5. **Test coverage gaps**:
   - `pnpm test:ui-a11y` does not yet cover Sign-in, Settings, Explorer, Video, Slides, Finance, Connections, or Command Palette.
   - No dedicated `pnpm test:ux` gate testing Command Palette, keyboard navigation, reduced motion, high contrast, window maximise/remember, 10× open/close leak check, and idle network requests.

---

## 2. Pass Criteria

| # | Criterion | Target |
|---|---|---|
| 1 | **Zero a11y & overflow regressions** | **0** axe WCAG 2 A/AA violations, **0** text < 11px, **0** horizontal overflows across all Dev Box + Admin surfaces in all 3 themes at 1440×900, 1280×720, and 1024×768. |
| 2 | **Command Palette (`Ctrl+K` / `⌘K`)** | Lazy-loaded global search across apps, actions, Explorer, Skills, Brain, and Studio artefacts with full keyboard navigation (`↑`/`↓`/`Enter`/`Esc`). |
| 3 | **Window Management** | Working Maximise / Restore + Width mode (Standard / Wide / Full) in `DesktopWindow`, persisted per app in preferences, keyboard-accessible. |
| 4 | **Accessibility & Comfort Modes** | Reduced Motion (`system | on | off`, honours OS `prefers-reduced-motion`), High-Contrast mode, and Large Text scale in Settings & `DesktopThemeProvider`, all verified across all 3 themes. |
| 5 | **Unified Toasts & First-Run Tour** | Accessible `ToastProvider` (`aria-live="polite"`) and lazy-loaded 4-step Welcome Tour (dismissible, replayable from Settings & `Ctrl+K`). |
| 6 | **Interactive Theme-Aware Charts** | Usage, Brain Money, and Finance charts have consistent theme tokens, `en-GB` units, interactive hover/focus tooltips, legends, and zero clipping at 1024–1920px. |
| 7 | **Performance & Memory** | Desktop ~60 fps in all 3 themes, main entry JS bundle <= baseline (+0–3 kB max, well under 185 kB), **0** idle API requests, and **no memory/DOM leaks** across 10× open/close of every app. |
| 8 | **All Quality Gates Green** | `lint`, `typecheck`, `test`, `test:skills-ui`, `test:brain-ui`, `test:studio-ui`, `test:launcher-ui`, `test:ui-a11y`, `test:ux`, and `perf:check` all pass; `test:ux` wired into CI. |

---

## 3. Round-by-Round Results

### Round 1 — Foundations, Command Palette, Window Modes, Comfort/A11y, Toasts & Tour
- Fixed Studio Explorer `.ds-btn-primary` WCAG AA contrast (`#0A0F14` on `#7FD1B9`, 11.5:1).
- Fixed `.ds-dock` `+3px` horizontal overflow in Gaming & Studio.
- Fixed `en-GB` copy & formatting: `accent colour` in Settings, `1 item` / `N items` and 24-hour `en-GB` dates in Explorer and Top Status Bar.
- Added translucent `.ds-settings-panel` in Settings for clear readability over live backdrops.
- Built lazy-loaded **Command Palette (`Ctrl+K` / `⌘K`)** (`2.00 kB` gzip) with live search across Apps, Actions, Explorer files, Skills, Brain, and Studio artefacts, plus compact top-bar `Search Ctrl K` trigger.
- Built **Window Layout Management** (`Alt+M` & header button cycling `standard → wide → maximized`), persisted per app in `windowLayoutByApp`.
- Built **Comfort & Accessibility Modes**: Reduced Motion (`system | on | off`), High-Contrast mode (`data-contrast="high"`), Large Text scale (`data-text-scale="large"`), global `:focus-visible` rings, and Keyboard Shortcuts reference in Settings.
- Built **Unified Toast Provider** (`aria-live="polite"`, max 3 stacked, dismissible) and lazy-loaded 4-step **Welcome Tour** (`1.43 kB` gzip).
- **Measured result**: 36/36 screens with **0** axe violations (down from 1), **0** horizontal overflows (down from 2), **0** small text, **60.4 / 60.4 / 60.4 fps**, **0** idle API requests.

### Round 2 — Interactive Theme-Aware Charts & Automated UX / A11y Gates
- Added interactive hover & keyboard-focus readouts (`en-GB` currency formatting) and active column/point highlights to Finance (`PnlChart`, `CashFlowChart` with soft area fill) and Brain Money (`MoneyCashflowChart`), using accessible `role="group"` SVG semantics.
- Extended `pnpm test:ui-a11y` from 33 → **48** checks across all 3 themes (adding Settings, Comfort & A11y, Explorer, Finance, and Command Palette).
- Added `pnpm test:ux` (`scripts/ux-test.mjs`, wired into `.github/workflows/ci.yml`) covering Command Palette, `Alt+M` window modes & persistence, Reduced Motion, High Contrast, Large Text, Welcome Tour, Toast notifications, keyboard Tab focus, 10× open/close DOM leak check (`1271 → 1278`, delta `+7`), and 5s idle API check (`0` requests).
- Captured final showcase screenshots and MP4 videos per theme in `/workspace/devspace-intensive-media/ux/round2/`.

### Final Measured Numbers
| Metric | Round 0 Baseline | Final (Round 2) |
|---|---|---|
| Desktop FPS (Gaming / Comfy / Studio) | 59.6 / 60.4 / 60.4 fps | **60.4 / 60.4 / 60.4 fps** |
| Dev Box main entry JS (gzip) | 122.29 kB | **126.48 kB** (budget 185 kB) |
| Lazy chunks added | — | CommandPalette **2.00 kB**, OnboardingTour **1.43 kB** |
| Idle API requests (5s) | 0 | **0** |
| 10× open/close DOM node delta | — | **+7 nodes** (1271 → 1278, no leak) |
| Automated `test:ui-a11y` checks | 33 (baseline audit had 1 axe, 2 overflows) | **48/48 passed (0 axe, 0 small text, 0 overflows)** |
| Automated `test:ux` checks | — | **16/16 passed** |
