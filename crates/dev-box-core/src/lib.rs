//! UI-free DevSpace dev-box core.
//!
//! Session cookies stay in [`devspace_desktop_session::SessionStore`]. This crate
//! owns the API client, sign-in and 2FA state machine, token actions, and usage
//! grouping so a later mobile app can reuse the same logic.

mod client;
mod core;
mod error;
mod http;
mod types;
mod usage;

pub use client::{
    confirm_two_factor, create_token, list_tokens, me, permissions, proxy_usage, revoke_token,
    setup_two_factor, sign_in, sign_out, usage_summary, verify_two_factor,
};
pub use core::{CoreSnapshot, DevBoxCore, SessionStatus};
pub use error::CoreError;
pub use types::{
    IssuedToken, MeResponse, MeUser, PermissionGrant, PermissionsResponse, ProviderSubscription,
    ProxyUsageResponse, SignInResponse, TokenRecord, TwoFactorConfirm, TwoFactorSetup, UsageMeter,
    UsageSummaryResponse,
};
pub use usage::{
    display_provider, group_usage_summary, remaining_from_used, subscriptions_from_proxy,
};

pub const KEYCHAIN_SERVICE: &str = "devspace-dev-box";
pub const DEFAULT_API: &str = "http://127.0.0.1:3001";
pub const DEFAULT_PROXY: &str = "http://127.0.0.1:8080";
