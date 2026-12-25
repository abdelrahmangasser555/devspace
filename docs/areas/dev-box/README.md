# Area (e) — dev-box desktop frontend

Owns `apps/dev-box` and `crates/dev-box-core`. Designed screens still wait for owner approval.

`crates/dev-box-core` is the UI-free layer: API client, email/password sign-in, 2FA, session state, revocable tokens, and pooled allowance meters. Session storage stays in `crates/desktop-session` under keychain service `devspace-dev-box`. The desktop shell renders that core. A later mobile app should reuse the same crate.
