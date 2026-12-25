# Dev-box desktop

Tauri 2 app for the person who uses the devbox. Rust core, React interface. Area (e) owns this folder.

The owner has not approved dashboard screens. Keep the shell: configurable API address, email/password and 2FA, signed-in user, empty permission-driven navigation.

Sign-in flow, permissions, and session state live in `@devspace/dashboard-core`. This app only renders that state. Reach data through `@devspace/api-client` with the Tauri transport. The webview must not hold the session cookie and must not call the API with `fetch`.

The shared Rust session crate is `crates/desktop-session`. This app uses keychain service `devspace-dev-box`. Do not copy session code into this folder.

Do not design screens until the owner approves them.
