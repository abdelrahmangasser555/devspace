# Shared UI (`packages/ui`)

Shared React shell UI for the two desktop apps, `apps/dev-box` and `apps/admin-desktop`. Today it holds the sign-in shell (`AppShell`, `SignInPanel`, `styles.css`). The future OS desktop shell shared by both apps belongs here: the animated SVG background engine, theme tokens, top status bar, bottom dock, and spatial transitions.

Keep data loading and session logic out of this package. It lives in `@devspace/dashboard-core`, `@devspace/admin-core`, and the Rust cores. This package only renders.

## Desktop UI rules (owner, locked 2026-12-26)

These rules apply to both desktop apps: the dev-box (`apps/dev-box`) and the admin desktop (`apps/admin-desktop`). They are locked by the owner. Follow them in every UI change. If a request conflicts with them, ask the owner before building.

**Process**
- **Mockups first.** Before building any new dashboard UI, generate images of the proposed design and get the owner's approval. Iterate on the mockups until the owner approves. Until then, keep the current functional shells and stubs.
- **Architecture first.** Pass the graphics and animation architecture (rendering approach, libraries, performance plan) by the owner before implementing it.
- **Shared shell.** Build the desktop shell once in `packages/ui` and share it between both apps: background engine, themes, top status bar, bottom dock, and window/spatial transitions. Each app registers its own dock apps and status-bar indicators.

**1. An operating system, not a sidebar dashboard**
- No sidebars and no sidebar-style dashboard layouts.
- Both apps must feel like booting into a new operating system: a desktop with a persistent live animated background, a top status bar, and a bottom dock.
- The background stays visible and alive underneath everything. Built-in apps and drill-downs render over it, never on an opaque page that hides it.
- Everything is customizable and configurable by the user (background scene, theme, layout preferences, widgets).

**2. Live animated SVG backgrounds**
- The background is a moving graphic built from vector art, not a static or moving picture/wallpaper.
- Build 2–3 launch scenes only. Owner's example: a clean matte black field with small stray red break-lines and two modern turbo fans spinning in the center.
- Use pure inline SVG with GPU-composited CSS/WAAPI animations (`transform`, `opacity`). An animation library is allowed only if needed and approved in the architecture step.
- No heavy WebGL or canvas engines unless the owner explicitly approves them.
- Lightweight and performant: animate only composited properties, avoid layout/paint thrash, and pause animations when the window is hidden, minimized, or unfocused, and when the user prefers reduced motion.
- Scenes are theme-reactive: their colors and accents come from the active theme's CSS variables.
- Look: cool, luxurious, clean, and never AI slop.

**3. No card-oriented layouts**
- Never build generic grids of cards that pair an icon with some text. The owner considers this AI-generated slop.
- Use clean OS surfaces, crisp tabular or HUD-style panes, strong typographic hierarchy, and real whitespace.

**4. Charts: EvilCharts only**
- All charts use [EvilCharts](https://evilcharts.com/): shadcn/ui + Recharts for lightweight dev-box widgets, and Apache ECharts for dense live admin telemetry.

**5. Icons and app logos**
- Do not scatter generic Lucide or other stock icons everywhere. Use an icon only where it is needed and meaningful.
- Dock apps get bespoke app logos, not generic icons. Craft them one by one as SVG logos with the owner.
- Action buttons that need an icon use [Animate UI](https://animate-ui.com) icons (or an equivalent library) that animate on hover, with clean Discord-like micro-motion.

**6. Curated theming (4–5 themes total)**
- Ship 4–5 deeply crafted themes, never dozens or thousands.
- Themes are `data-theme` token sets. Switching a theme cohesively updates colors, surface material, font pairing, the SVG background graphics, and sometimes the icon look.
- Layout and structure stay consistent across themes; palette, material, and fonts are the user's choice within the curated set.

**7. Experience first, zero over-explanation**
- The experience is the top goal. Never write walls of helper text, redundant subtitles, or explanations nobody reads.
- Make every control self-evident. Put extra detail behind a quiet `i` info trigger.

**8. Top status bar and bottom dock**
- **Top status bar:** a thin bar like an OS menu bar. It shows compact live telemetry icons and micro-meters for system/cluster health, network/gateway/internet status, and the user's own consumption and usage (for example allowance remaining). Each indicator is clickable and opens a clean popover with detail.
- **Bottom dock:** the main apps.
  - External apps (**G3 Code**, **Devsist**, the AI assistant) launch their own native app outside the desktop through Tauri.
  - Built-in OS apps (**Explorer**, **Settings**, **Connections**, **Cluster**, **Logs**, **Users**, **Releases**, and similar) open directly on the desktop as frameless full-desktop overlays over the gently blurred live background, with no outer window box or tab frame.

**9. Continuous spatial motion**
- Every built-in app and drill-down stays on the same live desktop background and moves continuously.
- Use smooth in-place expand/collapse with shared-element spring transitions (`motion/react` `layoutId`).
- Example: in the admin desktop, clicking a user expands that user in place while the surrounding items recede; closing glides everything back to where it was.
- No hard page cuts, no route swaps that replace the whole screen, no opaque full-page views.


## OS desktop shell (Phase 1, 2026-12-26)

The shared OS desktop shell lives here and is used by both `apps/dev-box` and `apps/admin-desktop` through `DesktopShell`.

| Path | What it holds |
|---|---|
| `src/theme/` | `DesktopThemeDefinition`, `THEME_REGISTRY`, `DesktopThemeProvider`, `useDesktopTheme`. Themes set `data-theme` and CSS variables on the document root. First theme: `gaming` (`gaming.ts`). Add a theme by adding one definition and registering it in `registry.ts`. |
| `src/backdrop/` | `DesktopBackdrop`, `SCENE_REGISTRY`. Scenes are inline SVG animated with CSS `transform`/`opacity` only. Pauses when the document is hidden, on `prefers-reduced-motion`, or when the user pauses. Flagship scene: `gaming-turbo-rig` (carbon micro-grid, stray crimson circuit lines with pulses, two spinning turbo fans). Scene colors come from `--ds-scene-*` tokens. |
| `src/config/` | `AdminDesktopPolicy`, `UserDesktopPreferences`, `DesktopAppDefinition`, and `resolveDesktopConfig(policy, prefs, apps)`. Admin enable/lock/enforce decisions govern availability; user preferences layer on top and persist through a storage adapter (`browserPreferencesStorage`). |
| `src/shell/` | `DesktopShell`, `TopStatusBar`, `DesktopDock` (main dock plus separated companion pod for Devsist), `DesktopWindow` / `SpatialStage` (motion `LayoutGroup` + `layoutId` expand from the dock icon), `SpatialExpandList` (in-place expand while siblings recede), and controls (`IconButton`, `InfoHint`, `Toggle`, `Segmented`, `MeterBar`). |
| `src/charts/` | EvilCharts-aesthetic charts: `GlowingLineChart`, `DottedLineChart`, `GlowingBarChart`, `GradientAreaChart`, `ClippedAreaChart`, `RadialMeterChart`, `RadarTelemetryChart` (Recharts) and `EChartsTelemetry` (Apache ECharts) for dense admin telemetry. All colors read `--ds-chart-*` tokens. |
| `src/icons/animated/` | Animate UI hover-animated action icons (`SettingsIcon`, `RefreshIcon`, `TerminalIcon`, `BellIcon`, `PowerIcon`, `SlidersIcon`, `MaximizeIcon`, `MinimizeIcon`, `CloseIcon`, `SearchIcon`, `InfoIcon`, `ShieldIcon`, `PlusIcon`, `TrashIcon`, `CopyIcon`, `CheckIcon`, `ExternalLinkIcon`, `ChevronIcon`, `ActivityIcon`, `CpuIcon`, `WifiIcon`, `UsersIcon`, `LayersIcon`, `SparklesIcon`, `PauseIcon`, `PlayIcon`). Wrap a control in `AnimatedIconHover` or use `IconButton` so the icon animates when the control is hovered. |
| `src/icons/apps/` | Bespoke SVG app logos: `G3CodeLogo`, `DevsistLogo` (alias `OpenBotLogo`) (furry mascot), `ExplorerLogo`, `ConnectionsLogo`, `UsageLogo`, `SettingsLogo`, `UsersLogo`, `ClusterLogo`, `LogsLogo`, `ReleasesLogo`. Interim designs until the owner finalizes them. |
| `src/desktop.css` | Shell styles and static Gaming token fallbacks. Imported by `styles.css`. |
| `src/fonts/` | Subset Chakra Petch (display), Geist (sans), Geist Mono (mono). |

Each app registers its own dock apps (`DesktopShellApp`, with a `render` function for built-in apps) and status-bar indicators. Keep data loading in the apps; this package only renders.

**Frameless app overlay (v2).** A built-in app opens directly on the desktop, not inside a window box or tab frame. The live backdrop stays full-bleed and blurs slightly (blur 8px) under a light dark scrim, so the turbo fans remain visible. The app fills the space from just under the top status bar to just above the floating dock. Its only chrome is a minimal floating header: app name, a quiet i info button, and close. Esc or the active dock icon closes it. HUD sections float on that canvas with translucent surfaces (rgba(10, 12, 16, 0.55)) and 1px hairlines.

**PowerBarMeter.** Reusable segmented quota control in packages/ui/src/shell/PowerBarMeter.tsx. Slanted glowing segments, click or drag, + / - fine steps, and a live readout. MiniPowerBars is the compact read-only version used on admin user pods.

**Dock geometry.** Each theme sets `dockShape` (`chamfered`, `rounded`, or `sharp`) and optional `dockCornerCutPx`. Gaming uses chamfered 45° cuts on both the main dock and the Devsist companion pod, with a border that follows the cut and thin crimson corner ticks.

**Backdrop scenes.** Four live inline-SVG scenes are registered in `packages/ui/src/backdrop/scenes.ts`: `gaming-turbo-rig`, `hex-core-reactor`, `silicon-bus-matrix`, and `stealth-horizon`. The top-bar theme pill opens a scene switcher, and Settings can pick the same scenes. Scenes pause when the window is hidden, when reduced motion is preferred, or when the user pauses the backdrop.

**Device X-Ray.** Admin Cluster shows a fleet pulse strip and hardware-blade tiles. Opening a blade expands a device X-Ray with per-core CPU bars, GPU and thermal readouts, storage and network health, pinned pods, and a metric-switchable telemetry stream.

## Desktop OS v4 systems

- Themes: `packages/ui/src/theme/` registers `gaming`, `sketchbook`, and `studio`. Gaming has accent sub-palettes (`accentId`: crimson, cyan, lime, amber, violet) stored per theme in `accentByTheme`. Scenes are filtered by theme. App logos pick a theme variant automatically.
- Sound haptics: `packages/ui/src/sound/` is a procedural Web Audio engine. Preferences: `soundEnabled`, `soundVolume`, `soundProfile` (`auto` | `mechanical` | `paper` | `glass`).
- Widgets: `packages/ui/src/widgets/`. The top-bar Widgets button opens the library drawer. Widgets drag, resize, and remove on the home desktop and persist in `prefs.widgets` (`null` = starter layout, `[]` = none).
- Settings: `packages/ui/src/shell/DesktopSettings.tsx` is shared by both desktop apps.
- API: desktop routes live in `apps/api/src/routes/desktop.ts`; RBAC capability mapping in `apps/api/src/rbac.ts`. Demo data seeds only when `DEVSPACE_SEED_DEMO=1`.
- Rollback tags: `checkpoint/gaming-shell-v1`, `checkpoint/gaming-shell-v2`, `checkpoint/gaming-shell-v3`.

## Desktop OS v5 systems

- App logos: `packages/ui/src/icons/apps/logo-system.tsx` draws every app logo (and the Devsist companion) on one 48×48 grid per theme. Gaming uses chamfered obsidian tiles with accent seams, Sketchbook uses hand-drawn paper tiles with ink outlines and watercolour fills, Studio uses frosted rounded tiles with 1.6px line art.
- Widgets: the library drawer shows live scaled previews. Drag a preview onto the desktop to place it, or click it to add. Dragging a desktop widget shows a bottom-left trash can; dropping on it plays a throw animation and removes the widget.
- Sketchbook surfaces (top bar, dock, widgets, overlays) are styled as an architectural notebook in the v5 section of `desktop.css`.
- Explorer file system: `apps/api/src/routes/devbox-fs.ts` serves `/v1/devbox/fs` and `/api/devbox/fs` from a sandboxed per-user root (`DEVSPACE_WORKSPACE_ROOT`, default under the OS temp dir). UI: `apps/dev-box/src/explorer.tsx`. The left rail lists projects and recent files; the center lists the open folder. Image and video files preview in Explorer.
- Rollback tags: `checkpoint/gaming-shell-v1` … `checkpoint/gaming-shell-v5`.
