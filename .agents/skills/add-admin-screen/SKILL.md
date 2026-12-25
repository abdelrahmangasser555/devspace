---
name: add-admin-screen
description: Add an admin desktop screen only after the owner has approved the design. Use when asked to build admin UI.
---

# Add an admin screen

The owner must approve the design first. If there is no written approval, stop and say so. Do not invent screens.

## Steps

1. Confirm design approval in the task or in `docs/areas/admin-desktop/decisions.md`. If it is missing, stop.
2. Read `apps/admin-desktop/AGENTS.md` and follow its "Desktop UI rules" (also in the root `AGENTS.md` and `packages/ui/AGENTS.md`): OS desktop with no sidebars, live animated SVG background, no card grids, EvilCharts, bespoke logos and Animate UI action icons, 4–5 curated themes, no over-explanation, top status bar and bottom dock, and continuous spatial motion over the same background. Build shared shell pieces in `packages/ui`.
3. Add shared pieces to `packages/ui` only when both dashboards need them. Keep sign-in and data-loading logic in `@devspace/dashboard-core`. Keep admin control logic in `@devspace/admin-core` and `crates/admin-core`.
4. Load data through `@devspace/api-client` and the Tauri transport, or through the Rust admin commands. Do not `fetch` the API from the webview. Do not open Postgres. Do not copy session code out of `crates/desktop-session`.
5. Hide actions the user cannot perform, and still rely on the server permission check.
6. Keep Tauri capabilities limited to the commands the screen uses.
7. Run the desktop app and check the screen. Also check sign-in and sign-out still work.
8. Update `apps/admin-desktop/AGENTS.md` if the screen changes structure or commands.

## Done when

The approved screen works, the server still enforces permission, and the session cookie is still held only in Rust.
