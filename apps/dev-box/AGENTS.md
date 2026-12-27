# Dev-box desktop

Tauri 2 app for the person who uses the devbox. Area (e) owns this folder and `crates/dev-box-core`.

The owner has not approved dashboard screens. Keep the shell: configurable API address, email/password and 2FA, signed-in user, and minimal stubs for usage meters and revocable tokens.

API client calls, auth session handling, token actions, and usage grouping live in `crates/dev-box-core`. That crate has no Tauri or UI imports, so a later mobile app can reuse it. This app only renders the core snapshot. The Tauri webview must not hold the session cookie and must not call the API with `fetch`. Browser preview (`pnpm dev-box:web` / `pnpm open`) is the exception: it signs in through `fetch` with credentials against the local API so Windows and other machines can test the OS desktop without a native shell.

The shared Rust session crate is `crates/desktop-session`. This app uses keychain service `devspace-dev-box`. Do not copy session code into this folder.

`GET /v1/usage-summary` on the API is the signed-in usage source. `GET /v1/usage` on the AI proxy needs a DevSpace bearer token. Each provider is shown as one locked default subscription with percentages remaining.

Do not design screens until the owner approves them.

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
  - Built-in OS apps (**Explorer**, **Settings**, **Connections**, **Cluster**, **Logs**, **Users**, **Releases**, and similar) open as windows or surfaces inside the desktop.

**9. Continuous spatial motion**
- Every built-in app and drill-down stays on the same live desktop background and moves continuously.
- Use smooth in-place expand/collapse with shared-element spring transitions (`motion/react` `layoutId`).
- Example: in the admin desktop, clicking a user expands that user in place while the surrounding items recede; closing glides everything back to where it was.
- No hard page cuts, no route swaps that replace the whole screen, no opaque full-page views.

**Dev-box specifics:** the top status bar shows the user's own consumption: one meter per provider, each a single locked default subscription with the percentage remaining. Usage comes from the core snapshot (`GET /v1/usage-summary`). Charts are lightweight EvilCharts (Recharts) widgets.

Full rules also live in the root `AGENTS.md` under "Desktop UI rules".


## OS desktop shell (Phase 1, 2026-12-26)

After sign-in, the dev-box renders the shared Gaming OS desktop from `@devspace/ui` (`DesktopShell`, surface `dev-box`). `src/desktop-apps.tsx` registers the dock apps: `G3 Code` (external, main dock), `Explorer`, `Usage` (EvilCharts), `Connections`, `Settings` (user preferences plus admin-locked items), and `Devsist` (external, separated companion pod). Sign-in, 2FA, tokens, and usage still come from `crates/dev-box-core` through `transport.ts`. External app launches currently show a launch notice; the native Tauri launcher is a later step.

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
