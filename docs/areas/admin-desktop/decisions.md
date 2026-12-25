# Decisions — admin desktop frontend

- Designed screens still wait for owner approval. The signed-in shell now shows unstyled admin-control stubs only.
- UI-free logic lives in `@devspace/admin-core` and `crates/admin-core`. A later admin mobile app can reuse those packages.
- The React stub loads data through `@devspace/admin-core` and `@devspace/api-client` with the Tauri transport. The webview still does not hold the session cookie.
- Rust commands call `crates/admin-core`, which uses `crates/desktop-session` for the API address and cookie.
