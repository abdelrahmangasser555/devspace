# Dev-box desktop

Tauri 2 app for the person who uses the devbox. Area (e) owns this folder and `crates/dev-box-core`.

The owner has not approved dashboard screens. Keep the shell: configurable API address, email/password and 2FA, signed-in user, and minimal stubs for usage meters and revocable tokens.

API client calls, auth session handling, token actions, and usage grouping live in `crates/dev-box-core`. That crate has no Tauri or UI imports, so a later mobile app can reuse it. This app only renders the core snapshot. The webview must not hold the session cookie and must not call the API with `fetch`.

The shared Rust session crate is `crates/desktop-session`. This app uses keychain service `devspace-dev-box`. Do not copy session code into this folder.

`GET /v1/usage-summary` on the API is the signed-in usage source. `GET /v1/usage` on the AI proxy needs a DevSpace bearer token. Each provider is shown as one locked default subscription with percentages remaining.

Do not design screens until the owner approves them.
