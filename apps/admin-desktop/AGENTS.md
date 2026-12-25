# Admin desktop

Tauri 2 app: Rust core, React interface. Area (d) owns this folder.

The owner has not approved dashboard screens. Keep the shell: configurable API address, email/password and 2FA, signed-in user, and unstyled admin-control stubs.

Sign-in flow, permissions, and session state live in `@devspace/dashboard-core`. Admin control calls live in `@devspace/admin-core` and `crates/admin-core`. This app only renders that state. Reach data through `@devspace/api-client` with the Tauri transport, or through the Rust admin commands. The webview must not hold the session cookie and must not call the API with `fetch`.

The shared Rust session crate is `crates/desktop-session`. This app uses keychain service `devspace-admin`. Do not copy session code into this folder. SSH and updates can land in this Rust core later. Installer logic belongs in `crates/installer`.

Do not design screens until the owner approves them. See `.agents/skills/add-admin-screen/SKILL.md`.

## Design direction (owner, 2026-12-25)

The final UI is not a sidebar dashboard. It should feel like opening a new operating system, with a gaming-like desktop in the background, and everything customizable and configurable. Charts use EvilCharts. Generate design mockup images and get the owner's approval, iterating until approved, before building the final UI. Until then keep this functional shell and its stubs.
