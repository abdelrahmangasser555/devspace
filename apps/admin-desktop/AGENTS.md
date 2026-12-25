# Admin desktop

Tauri 2 app: Rust core, React interface. Area (d) owns this folder.

The owner has not approved dashboard screens. Keep the shell: configurable API address, email/password and 2FA, signed-in user, and unstyled admin-control stubs.

Sign-in flow, permissions, and session state live in `@devspace/dashboard-core`. Admin control calls live in `@devspace/admin-core` and `crates/admin-core`. This app only renders that state. Reach data through `@devspace/api-client` with the Tauri transport, or through the Rust admin commands. The webview must not hold the session cookie and must not call the API with `fetch`.

The shared Rust session crate is `crates/desktop-session`. This app uses keychain service `devspace-admin`. Do not copy session code into this folder. SSH and updates can land in this Rust core later. Installer logic belongs in `crates/installer`.

Do not design screens until the owner approves them. See `.agents/skills/add-admin-screen/SKILL.md`.
