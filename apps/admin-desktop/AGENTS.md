# Admin desktop

Tauri 2 app: Rust core, React interface. The owner has not approved dashboard screens. Keep the shell: configurable API address, email/password and 2FA, signed-in user, empty permission-driven navigation.

Rust owns the session cookie and, later, the OS keychain, SSH, and updates. The webview must not hold the session cookie and must not call the API with `fetch`. Use `@devspace/api-client` with the Tauri transport.

Do not add installer logic here. That belongs in `crates/installer`. Do not design screens until the owner approves them. See `.agents/skills/add-admin-screen/SKILL.md`.
