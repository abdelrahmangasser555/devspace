# Decisions — dev-box desktop frontend

Record choices for area (e) here.

## UI-free core crate (2026-12-25)

The developer dashboard keeps API, auth, and business logic out of React so a later mobile app can reuse it.

- Logic lives in `crates/dev-box-core`, not in the webview. The crate has no Tauri dependency.
- Session cookies stay in `crates/desktop-session`. The core calls that crate and does not copy keychain or cookie code.
- The shared `@devspace/dashboard-core` and `@devspace/api-client` packages stay in place for the admin shell and the lint rule. This branch does not edit those shared packages, because `packages/api-client/src/devbox.ts` belongs to area (a) and the other files are shared.
- Signed-in usage comes from `GET /v1/usage-summary`. The core groups meters by provider and marks each provider as one locked default subscription with remaining percentages.
- `GET /v1/usage` on the AI proxy is also wired. That call sends a DevSpace bearer token and never the session cookie.
- Token list, create, and revoke use the existing `/v1/tokens` routes. The secret is returned once.
- Dashboard screens stay stubs until the owner approves a design.

## Native windows outside the Dev Box (2026-12-31)

Packaged Tauri sets `externalOpensOutside`. On this branch the only Tauri window surface is `apps/dev-box/src-tauri/src/windows.rs` (`open_external_app_window`, `focus_external_app_window`, `close_external_app_window`; labels `g3-code` / `openbot`; loopback origins only). Branch `intensive-work-05c-external-windows` owns an alternate implementation; a merge should pick one module. `devspace://` deep links focus the existing single instance. The updater is not in that module: `DEVSPACE_UPDATER_ENDPOINT` must be HTTPS, and HTTP disables it with a log.

## Desktop UI rules (owner, 2026-12-26)

The owner locked the desktop UI rules for both desktop apps. See "Desktop UI rules" in `apps/dev-box/AGENTS.md` and the root `AGENTS.md`. Screens still need approved mockups before they are built.
