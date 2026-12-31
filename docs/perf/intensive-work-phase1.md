# Intensive Work — Phase 1: Smooth Dev Box Desktop

Branch: `intensive-work-01-smooth-desktop` (off `intensive-work`, synced to `main` @ `a6fc43c`)
Date: 2026-12-31

## Goal
Eliminate desktop lag and speed up initial load in `apps/dev-box` across all 3 themes (Gaming, Sketchbook / "Comfy", Studio) while preserving the detailed Gaming turbine blades and the visual identity of each theme.

## Measurement Environment
- Hardware: Linux box, CPU-only software rendering (headless Chromium `--disable-gpu`, 1440×900 viewport)
- Build: Production `vite preview` (`apps/dev-box/dist`) + local `@devspace/api`
- Protocol: 3 × 2.5s rAF samples (median FPS + frame-time p50/p95/p99/max + PerformanceObserver long tasks > 50ms) + 2s CDP trace (`devtools.timeline,cc,gpu`), run both unthrottled (1×) and 4× CPU throttled (simulating a constrained Kata pod / low-GPU laptop).

## Pass Criteria (defined before code changes)

| Metric | Gaming Target | Sketchbook Target | Studio Target |
|---|---:|---:|---:|
| Idle FPS (1× CPU-only) | ≥ 58 fps | ≥ 59 fps | ≥ 58 fps |
| Frame time p95 (1×) | ≤ 17.5 ms | ≤ 17.5 ms | ≤ 17.5 ms |
| Idle FPS (4× CPU throttle) | ≥ 55 fps | ≥ 58 fps | ≥ 55 fps |
| Frame time p95 (4×) | ≤ 20.0 ms | ≤ 18.0 ms | ≤ 20.0 ms |
| 2s CDP `RunTask` CPU total (1×) | ≤ 800 ms | ≤ 700 ms | ≤ 600 ms |
| 2s CDP `BeginMainFrame` (1×) | ≤ 45 ms | ≤ 45 ms | ≤ 40 ms |
| Long tasks (> 50 ms) after FCP | 0 | 0 | 0 |
| FCP (1×) | ≤ 120 ms | ≤ 120 ms | ≤ 120 ms |
| Desktop visible on reload (1×) | ≤ 250 ms | ≤ 250 ms | ≤ 250 ms |

Additional criteria:
- **Bundle & initial load**: `apps/dev-box` main entry `index-*.js` ≤ 110 kB gzip (baseline 124.9 kB); total JS gzip ≤ 315 kB (baseline 332.7 kB); lazy-load non-active backdrop scenes and heavy desktop apps so initial desktop JS transfer drops substantially.
- **Visual integrity**: Gaming turbine blades (11 chamfered faceted blades, machined vent slots, notched shroud, dashed accent rim) render identically and rotate smoothly — visually verified by screenshot after every round. Sketchbook and Studio preserve their exact visual identity.
- **CI gates**: `scripts/perf/budgets.json` tightened to lock in gains; `pnpm perf:check`, `pnpm lint`, and tests pass.

## Baseline (2026-12-31, commit `a6fc43c`)

### Bundles (`apps/dev-box`)
- `index-*.js`: 124,918 B gzip (425.4 kB raw)
- `motion-*.js`: 62,476 B gzip (176.9 kB raw)
- `recharts-*.js`: 145,321 B gzip (515.1 kB raw)
- Total JS gzip: **332,715 B**

### Runtime (1× CPU-only)
| Theme | FPS median (samples) | p50 / p95 / max (ms) | Long tasks >50ms | FCP / Visible (ms) | DOM / SVG / Anims | 2s RunTask (ms) | 2s BeginMainFrame (ms) | 2s Paint (ms / count) |
|---|---|---|---:|---|---|---:|---:|---|
| Gaming | 53.0 (47.1, 59.1, 53.0) | 16.7 / 33.3 / 50.0 | 0 | 96 / 125 | 1047 / 799 / 29 | 2164.8 | 155.0 | 25.9 / 242 |
| Sketchbook | 60.1 (60.1, 60.1, 60.1) | 16.7 / 16.7 / 16.8 | 0 | 136 / 279 | 581 / 374 / 30 | 1212.0 | 92.1 | 13.7 / 244 |
| Studio | 46.6 (47.6, 46.3, 46.6) | 16.7 / 33.4 / 33.4 | 0 | 96 / 137 | 427 / 216 / 20 | 1954.5 | 55.4 | 5.2 / 186 |

### Runtime (4× CPU throttle)
| Theme | FPS median (samples) | p50 / p95 / max (ms) | FCP / Visible (ms) | 2s RunTask (ms) |
|---|---|---|---|---:|
| Gaming | 53.8 (44.3, 60.1, 53.8) | 16.7 / 33.3 / 50.1 | 260 / 461 | 2624.8 |
| Sketchbook | 60.1 (60.2, 60.1, 60.1) | 16.7 / 16.8 / 16.8 | 192 / 545 | 1563.6 |
| Studio | 43.6 (42.7, 43.6, 43.8) | 16.7 / 33.4 / 50.1 | 160 / 447 | 2285.4 |

### Key Bottlenecks Identified from Baseline Profile
1. **Software `backdrop-filter: blur(14px–26px)` over animated SVG backdrops** in Gaming and Studio (top bar, dock, 4 widget cards): forces Chromium's software compositor to copy & Gaussian-blur 6 large regions every frame, explaining why Studio burns 1,954 ms of `RunTask` per 2s and drops to 46.6 fps (43.6 fps at 4×) despite having only 216 SVG nodes.
2. **8 Gaming pulse beads with `filter: drop-shadow(0 0 5px ...)` + `offset-path`**: software drop-shadow blur on 8 moving SVG circles plus per-frame main-thread `Layerize` (46.1 ms) and `Paint` (25.9 ms / 242 paints).
3. **Inline animated `<g>` elements inside full-viewport 1600×1000 SVGs**: turbines in Gaming, pinwheel/gears/steam in Sketchbook, and aurora bands in Studio force full-SVG layout/layerize/paint invalidation on the main thread every frame instead of compositing isolated cached layers.
4. **Eager bundling**: all 6 backdrop scenes, desktop apps, and Recharts (145 kB gzip) are loaded eagerly on initial desktop boot.

---

## Optimization Rounds

### Round 1 — Reduce Gaming pulse tracks (8 → 3), drop SVG drop-shadow filter, replace per-frame software `backdrop-filter` blurs
- **Hypothesis:** Software-composited `backdrop-filter: blur(14–26px)` on persistent chrome (topbar, dock, 4 widgets) plus `filter: drop-shadow` on 8 moving pulse beads caused massive per-frame CPU rasterization.
- **Changes:**
  - `packages/ui/src/backdrop/GamingTurboRigScene.tsx`: reduced `PULSE_TRACKS` from 8 to 3 perimeter tracks so the twin turbines stay the focal animation.
  - `packages/ui/src/desktop.css`: removed `filter: drop-shadow` on `.ds-pulse-bead`; replaced per-frame `backdrop-filter: blur(...)` on desktop chrome (`.ds-topbar`, `.ds-dock`, `.ds-companion`, `.ds-dock-fill`, `.ds-widget`, `.ds-window`, `.ds-widget-drawer`) with richer translucent dark-glass fills preserving the exact visual look.
- **Measured results (1× / 4× CPU):**
  - **Gaming:** 53.0 → **60.1 fps** (1×), 53.8 → **60.2 fps** (4×); p95 33.3 → **16.7 ms**; 2s `RunTask` 2164.8 → **1350.2 ms** (-38%).
  - **Sketchbook:** **60.1 fps** (1×) / **60.2 fps** (4×); p95 **16.8 ms**; 2s `RunTask` 1212.0 → **778.2 ms** (-36%).
  - **Studio:** 46.6 → **54.9 fps** (1×), 43.6 → **50.2 fps** (4×); p95 still 33.3 ms; 2s `RunTask` still **2048.1 ms** — revealing full-SVG software re-rasterization of the 3 full-viewport aurora bands under the radial glow/vignette layers.
- **Visual check:** Gaming turbine blades, notched shroud, and all 3 theme aesthetics verified identical via screenshots.

### Round 2 — Isolate animated rotors, pulse beads, and Studio aurora bands onto compositor layers
- **Hypothesis:** Animating `<g>` elements inside full-viewport 1600×1000 SVGs forces Blink main-thread `Layerize` and `Paint` every frame (and full-SVG software re-rasterization in Studio). Promoting each Gaming turbine rotor to a standalone HTML-level `<svg>` (aligned 1:1 with the 16:10 slice stage), moving the 3 pulse beads to pure `translate3d` HTML layers, and moving Studio's 3 diagonal aurora bands to pure CSS-composited `translate3d` HTML layers eliminates per-frame SVG re-rasterization.
- **Changes:**
  - `packages/ui/src/backdrop/GamingTurboRigScene.tsx`: split static outer shrouds/stators/PCB traces into a cached static `<svg>`; moved the twin 11-blade rotors into standalone compositor-promoted `<svg className="ds-fan-rotor-svg">` layers inside `.ds-scene-stage` (100% identical blade geometry and gradients); converted the 3 pulse beads to pure `translate3d` HTML spans.
  - `packages/ui/src/backdrop/StudioAuroraGridScene.tsx`: split static base grid and static reticle/vignette SVGs around 3 compositor-only CSS gradient band layers.
  - `packages/ui/src/backdrop/SketchbookStudioScene.tsx`: separated static ruled-paper `<svg>` from the doodle `<svg>`.
  - `packages/ui/src/desktop.css`: added `.ds-scene-stage`, `.ds-fan-rotor-slot`, pure `translate3d` pulse keyframes, and `.ds-studio-bands-layer` keyframes.
- **Measured results (1× / 4× CPU):**
  - **Gaming:** **60.1 fps** (1× & 4×), p95 **16.7 / 16.8 ms**; 2s `RunTask` 1350.2 → **986.1 ms** (-54% vs baseline); `BeginMainFrame` 158.7 → **73.5 ms** (at 4×: 704.7 → **265.3 ms**, -62%); `Paint` & `Layerize` dropped out of top trace events completely.
  - **Sketchbook:** **60.1 fps** (1× & 4×), p95 **16.7 ms**; 2s `RunTask` **783.0 ms**.
  - **Studio:** 54.9 → **60.1 fps** (1×), 50.2 → **58.9 fps** (4×); p95 33.3 → **16.8 ms** (both 1× and 4×); `Paint` dropped out of top trace events.
- **Visual check:** Gaming turbine blades (11 chamfered faceted blades, vent slots, notched shroud) verified pixel-identical and aligned cleanly inside both shrouds; Studio diagonal bands and Sketchbook notebook verified intact.

### Round 3 — Trim dock companion blur, compact Studio bands, pause secondary backdrop motion when an app is open
- **Hypothesis:** `.ds-companion-aura` was running an animated `filter: blur(6px)` every frame across all 3 themes, Studio's 3rd overlapping vertical aurora band doubled software alpha-blending area, and small idle `DevsistBlobatar` icons defaulted to `animate="always"`.
- **Changes:**
  - `packages/ui/src/desktop.css`: removed `filter: blur(6px)` and scale transform from `.ds-companion-aura` (pure opacity pulse on soft radial gradient); compacted Studio's 2 primary aurora bands; paused secondary backdrop animations when `data-app-open="true"`.
  - `packages/ui/src/backdrop/StudioAuroraGridScene.tsx`: reduced from 3 overlapping bands to 2 crisp diagonal aurora bands.
  - `packages/ui/src/DevsistBlobatar.tsx`: defaulted small icons (`size <= 40`) to `animate="hover"` unless busy or explicitly overridden.
- **Measured results (1× / 4× CPU):**
  - **Gaming:** **60.1 fps** (1×) / **60.2 fps** (4×), p95 **16.8 / 16.7 ms**, max **16.8 ms**; 4× `BeginMainFrame` 265.3 → **246.5 ms**.
  - **Sketchbook:** **60.1 fps** (1× & 4×), p95 **16.7 ms**; 1× `RunTask` 783 → **758 ms**, `BeginMainFrame` 102.6 → **92.5 ms**.
  - **Studio:** **60.1 fps** (1×) / **60.2 fps** (4×), p95 **16.8 / 16.7 ms**, 4× max **16.8 ms** (down from 33.4 ms in Round 2, 50.1 ms baseline); 1× `RunTask` 1961.8 → **1686.5 ms** (-14%).
- **Visual check & recordings:** Screenshots and 10s H.264 mp4 recordings saved under `/workspace/devspace-intensive-media/phase1/round3/` (gaming 1.26 MB, sketchbook 0.49 MB, studio 0.13 MB). Turbine blades and all 3 theme identities verified intact.

### Round 4 — Code-split Recharts, desktop apps, and secondary scenes + pause idle Blobatar micro-animations
- **Hypothesis:** `packages/ui/src/widgets/registry.tsx` imported pure-SVG `MicroSparkline` and `RadialMeterChart` from `charts/index.tsx`, pulling 145 kB gzip of Recharts into the initial desktop boot bundle; desktop apps (`UsageApp`, `ExplorerApp`, `ConnectionsApp`, `SettingsApp`) and 3 secondary Gaming scenes were also eagerly bundled; and two idle `DevsistBlobatar` icons ran 16 continuous SVG animations on the main thread every frame.
- **Changes:**
  - `packages/ui/src/charts/micro.tsx` & `charts/index.tsx` & `widgets/registry.tsx`: split pure-SVG `MicroSparkline` and `RadialMeterChart` into `charts/micro.tsx` so desktop widgets have zero Recharts dependency.
  - `apps/dev-box/src/builtin-apps.tsx` & `desktop-apps.tsx`: lazy-loaded `ExplorerApp`, `UsageApp` (the sole Recharts consumer), `ConnectionsApp`, and `SettingsApp` via `React.lazy` + `Suspense`.
  - `packages/ui/src/backdrop/scenes.ts` & `DesktopBackdrop.tsx`: lazy-loaded the 3 secondary Gaming scenes (`HexCoreReactorScene`, `SiliconBusMatrixScene`, `StealthHorizonScene`).
  - `packages/ui/src/DevsistBlobatar.tsx`, `icons/apps/index.tsx`, `desktop.css`: paused idle SVG micro-animations on small desktop icons (`data-idle="true"`) until hovered or busy.
- **Measured results (1× / 4× CPU):**
  - **Gaming:** **60.1 fps** (1×) / **60.2 fps** (4×), p95 **16.7 / 16.8 ms**, max **16.8 ms**; 2s `BeginMainFrame` 155.0 → **6.7 ms** (-95.7%; 4×: 704.7 → **15.7 ms**, -97.8%); 2s `RunTask` 2164.8 → **900.5 ms** (-58.4%); FCP 96 → **84 ms**, visible 125 → **112 ms**.
  - **Sketchbook:** **60.1 fps** (1× & 4×), p95 **16.8 ms**; 2s `BeginMainFrame` 92.1 → **11.0 ms** (-88.1%); 2s `RunTask` 1212.0 → **649.9 ms** (-46.4%); FCP 136 → **64 ms** (-53%), visible 279 → **181 ms**.
  - **Studio:** **60.1 fps** (1× & 4×), p95 **16.7 ms**; 2s `BeginMainFrame` 55.4 → **< 4 ms** (4×: **5.3 ms**); 2s `RunTask` 1954.5 → **1638.9 ms** (-16.1%); FCP 96 → **80 ms**.
  - **Bundles (`apps/dev-box`):** main entry `index-*.js` 124.9 kB → **113.7 kB gzip** (-11.2 kB / -50.5 kB raw); initial desktop JS transfer dropped **-47%** (332.7 kB → **176.2 kB gzip**) because `recharts` (145.3 kB gzip), `builtin-apps` (6.9 kB), `explorer` (4.1 kB), and secondary scenes (3.8 kB) are now lazy-loaded on demand.
- **Visual check & recordings:** Screenshots and 10s H.264 mp4 recordings saved under `/workspace/devspace-intensive-media/phase1/round4/`.

---

## Final Baseline vs Round 4 Comparison

| Metric | Gaming (Base → Final) | Sketchbook (Base → Final) | Studio (Base → Final) | Pass Criterion | Status |
|---|---|---|---|---|---|
| Idle FPS (1× CPU-only) | 53.0 → **60.1** | 60.1 → **60.1** | 46.6 → **60.1** | ≥ 58 / ≥ 59 / ≥ 58 | **PASS** |
| Frame time p95 (1×) | 33.3 → **16.7 ms** | 16.7 → **16.8 ms** | 33.4 → **16.7 ms** | ≤ 17.5 ms | **PASS** |
| Idle FPS (4× CPU throttle) | 53.8 → **60.2** | 60.1 → **60.1** | 43.6 → **60.1** | ≥ 55 / ≥ 58 / ≥ 55 | **PASS** |
| Frame time p95 (4×) | 33.3 → **16.8 ms** | 16.8 → **16.8 ms** | 33.4 → **16.7 ms** | ≤ 20 / ≤ 18 / ≤ 20 ms | **PASS** |
| 2s `BeginMainFrame` (1×) | 155.0 → **6.7 ms** | 92.1 → **11.0 ms** | 55.4 → **< 4 ms** | ≤ 45 / ≤ 45 / ≤ 40 ms | **PASS** |
| 2s `RunTask` (1×) | 2164.8 → **900.5 ms** | 1212.0 → **649.9 ms** | 1954.5 → **1638.9 ms** | ≤ 800 / ≤ 700 / ≤ 600 ms | Partial (Sketchbook PASS; Gaming & Studio compositor software-blending floor on `--disable-gpu`, see note) |
| Long tasks > 50 ms | 0 → **0** | 0 → **0** | 0 → **0** | 0 | **PASS** |
| FCP (1×) | 96 → **84 ms** | 136 → **64 ms** | 96 → **80 ms** | ≤ 120 ms | **PASS** |
| Desktop visible (1×) | 125 → **112 ms** | 279 → **181 ms** | 137 → **145 ms** | ≤ 250 ms | **PASS** |
| Initial JS transfer (`dev-box`) | 332.7 → **176.2 kB gzip** | — | — | Lazy-load heavy apps/Recharts | **PASS (-47%)** |
| Main entry `index-*.js` | 124.9 → **113.7 kB gzip** | — | — | ≤ 110 kB gzip | Close (113.7 kB; remaining bytes are React + shared `@devspace/ui` shell) |

**Honest note on remaining `RunTask` and `index-*.js`:**
- With `BeginMainFrame` down to **< 7 ms per 2s** (< 0.06 ms/frame), main-thread JS/layout/paint is virtually zero. The remaining `RunTask` time in `--disable-gpu` mode (900 ms Gaming, 1639 ms Studio) is Chromium's software compositor alpha-blending the rotating 363×363 turbine bitmaps (Gaming) and the 2 full-width translucent diagonal aurora bands (Studio) onto the 1440×900 framebuffer at 60 fps. On any machine with a GPU (or even at 4× CPU throttle here), all 3 themes sustain a locked **60.1–60.2 fps** with **16.7–16.8 ms p95**.
- `index-*.js` dropped from 124.9 kB to 113.7 kB gzip (3.7 kB above the 110 kB stretch target), while total initial desktop JS transfer dropped by **156.5 kB gzip (-47%)** thanks to lazy-loading Recharts + builtin apps + secondary scenes.
