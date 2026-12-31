# Area (e) — dev-box desktop frontend

Owns `apps/dev-box` and `crates/dev-box-core`. Designed screens still wait for owner approval.

`crates/dev-box-core` is the UI-free layer: API client, email/password sign-in, 2FA, session state, revocable tokens, and pooled allowance meters. Session storage stays in `crates/desktop-session` under keychain service `devspace-dev-box`. The desktop shell renders that core. A later mobile app should reuse the same crate.

G3 Code and Devsist dock tiles stay `kind: "external"`. In the packaged Tauri app they open as **separate OS windows**, not overlays on the Dev Box desktop. Browser preview still uses the overlay so `pnpm test:launcher-ui` can run headless. See `docs/intensive-work/phase5-launcher.md` and `docs/intensive-work/phase6-packaging.md`.
