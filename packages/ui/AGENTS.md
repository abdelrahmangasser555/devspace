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
  - External apps (**T3 Code**, **OpenBot**, the AI assistant) launch their own native app outside the desktop through Tauri.
  - Built-in OS apps (**Explorer**, **Settings**, **Connections**, **Cluster**, **Logs**, **Users**, **Releases**, and similar) open as windows or surfaces inside the desktop.

**9. Continuous spatial motion**
- Every built-in app and drill-down stays on the same live desktop background and moves continuously.
- Use smooth in-place expand/collapse with shared-element spring transitions (`motion/react` `layoutId`).
- Example: in the admin desktop, clicking a user expands that user in place while the surrounding items recede; closing glides everything back to where it was.
- No hard page cuts, no route swaps that replace the whole screen, no opaque full-page views.
