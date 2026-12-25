use std::sync::Mutex;

use devspace_desktop_session::{normalize_api_base, SessionStore};
use serde::Serialize;

use crate::client;
use crate::error::CoreError;
use crate::types::{IssuedToken, MeUser, PermissionsResponse, ProviderSubscription, TokenRecord};
use crate::usage::{group_usage_summary, subscriptions_from_proxy};
use crate::{DEFAULT_API, DEFAULT_PROXY, KEYCHAIN_SERVICE};

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum SessionStatus {
    Loading,
    SignedOut,
    TwoFactor,
    Setup2fa,
    SignedIn,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CoreSnapshot {
    pub status: SessionStatus,
    pub api_base_url: String,
    pub proxy_base_url: String,
    pub user: Option<MeUser>,
    pub permissions: Option<PermissionsResponse>,
    pub setup_secret: Option<String>,
    pub setup_otpauth_url: Option<String>,
    pub recovery_codes: Option<Vec<String>>,
    pub tokens: Vec<TokenRecord>,
    pub subscriptions: Vec<ProviderSubscription>,
    pub issued_token: Option<IssuedToken>,
    pub error: Option<String>,
}

struct Inner {
    status: SessionStatus,
    user: Option<MeUser>,
    permissions: Option<PermissionsResponse>,
    challenge_token: Option<String>,
    setup_secret: Option<String>,
    setup_otpauth_url: Option<String>,
    recovery_codes: Option<Vec<String>>,
    tokens: Vec<TokenRecord>,
    subscriptions: Vec<ProviderSubscription>,
    issued_token: Option<IssuedToken>,
    error: Option<String>,
}

impl Inner {
    fn signed_out() -> Self {
        Self {
            status: SessionStatus::SignedOut,
            user: None,
            permissions: None,
            challenge_token: None,
            setup_secret: None,
            setup_otpauth_url: None,
            recovery_codes: None,
            tokens: Vec::new(),
            subscriptions: Vec::new(),
            issued_token: None,
            error: None,
        }
    }
}

pub struct DevBoxCore {
    store: SessionStore,
    proxy_base: Mutex<String>,
    inner: Mutex<Inner>,
}

impl DevBoxCore {
    pub fn new() -> Self {
        Self::with_store(
            SessionStore::new(KEYCHAIN_SERVICE, DEFAULT_API),
            DEFAULT_PROXY,
        )
    }

    pub fn in_memory() -> Self {
        Self::with_store(
            SessionStore::in_memory(KEYCHAIN_SERVICE, DEFAULT_API),
            DEFAULT_PROXY,
        )
    }

    pub fn with_store(store: SessionStore, proxy_base: impl Into<String>) -> Self {
        Self {
            store,
            proxy_base: Mutex::new(proxy_base.into()),
            inner: Mutex::new(Inner {
                status: SessionStatus::Loading,
                ..Inner::signed_out()
            }),
        }
    }

    pub fn store(&self) -> &SessionStore {
        &self.store
    }

    pub fn snapshot(&self) -> CoreSnapshot {
        let inner = self.inner.lock().expect("core lock");
        CoreSnapshot {
            status: inner.status,
            api_base_url: self.store.api_base(),
            proxy_base_url: self.proxy_base.lock().expect("proxy lock").clone(),
            user: inner.user.clone(),
            permissions: inner.permissions.clone(),
            setup_secret: inner.setup_secret.clone(),
            setup_otpauth_url: inner.setup_otpauth_url.clone(),
            recovery_codes: inner.recovery_codes.clone(),
            tokens: inner.tokens.clone(),
            subscriptions: inner.subscriptions.clone(),
            issued_token: inner.issued_token.clone(),
            error: inner.error.clone(),
        }
    }

    pub fn set_api_base(&self, url: &str) -> Result<CoreSnapshot, CoreError> {
        let previous = self.store.api_base();
        let saved = self.store.set_api_base(url).map_err(CoreError::from)?;
        if saved != previous {
            *self.inner.lock().expect("core lock") = Inner::signed_out();
        }
        Ok(self.snapshot())
    }

    pub fn set_proxy_base(&self, url: &str) -> Result<CoreSnapshot, CoreError> {
        let saved = normalize_api_base(url).map_err(CoreError::from)?;
        *self.proxy_base.lock().expect("proxy lock") = saved;
        Ok(self.snapshot())
    }

    pub async fn load(&self) -> CoreSnapshot {
        {
            let mut inner = self.inner.lock().expect("core lock");
            inner.status = SessionStatus::Loading;
            inner.error = None;
        }
        if self.load_session().await.is_err() {
            *self.inner.lock().expect("core lock") = Inner::signed_out();
        }
        self.snapshot()
    }

    pub async fn sign_in(&self, email: &str, password: &str) -> CoreSnapshot {
        self.clear_error();
        match client::sign_in(&self.store, email, password).await {
            Ok(crate::types::SignInResponse::TwoFactor(challenge)) => {
                let mut inner = self.inner.lock().expect("core lock");
                inner.status = SessionStatus::TwoFactor;
                inner.challenge_token = Some(challenge.challenge_token);
                inner.user = None;
                inner.permissions = None;
                inner.tokens.clear();
                inner.subscriptions.clear();
                inner.issued_token = None;
            }
            Ok(crate::types::SignInResponse::Success(_)) => {
                if let Err(error) = self.load_session().await {
                    self.set_error(error);
                    let mut inner = self.inner.lock().expect("core lock");
                    if inner.status != SessionStatus::Setup2fa {
                        inner.status = SessionStatus::SignedOut;
                    }
                }
            }
            Err(error) => {
                self.set_error(error);
                self.inner.lock().expect("core lock").status = SessionStatus::SignedOut;
            }
        }
        self.snapshot()
    }

    pub async fn verify_two_factor(&self, code: &str) -> CoreSnapshot {
        self.clear_error();
        let challenge = self
            .inner
            .lock()
            .expect("core lock")
            .challenge_token
            .clone();
        let Some(challenge) = challenge else {
            self.set_error(CoreError::Message(
                "No two-factor challenge is waiting.".into(),
            ));
            return self.snapshot();
        };
        let recovery = looks_like_recovery_code(code);
        let result = if recovery {
            client::verify_two_factor(&self.store, &challenge, None, Some(code)).await
        } else {
            client::verify_two_factor(&self.store, &challenge, Some(code), None).await
        };
        match result {
            Ok(()) => {
                if let Err(error) = self.load_session().await {
                    self.set_error(error);
                }
            }
            Err(error) => self.set_error(error),
        }
        self.snapshot()
    }

    pub async fn start_two_factor_setup(&self) -> CoreSnapshot {
        self.clear_error();
        match client::setup_two_factor(&self.store).await {
            Ok(setup) => {
                let mut inner = self.inner.lock().expect("core lock");
                inner.status = SessionStatus::Setup2fa;
                inner.setup_secret = Some(setup.secret);
                inner.setup_otpauth_url = Some(setup.otpauth_url);
            }
            Err(error) => self.set_error(error),
        }
        self.snapshot()
    }

    pub async fn confirm_two_factor_setup(&self, code: &str) -> CoreSnapshot {
        self.clear_error();
        match client::confirm_two_factor(&self.store, code).await {
            Ok(confirm) => {
                self.inner.lock().expect("core lock").recovery_codes = Some(confirm.recovery_codes);
                if let Err(error) = self.load_session().await {
                    self.set_error(error);
                }
            }
            Err(error) => self.set_error(error),
        }
        self.snapshot()
    }

    pub async fn sign_out(&self) -> CoreSnapshot {
        self.clear_error();
        if let Err(error) = client::sign_out(&self.store).await {
            let _ = self.store.set_cookie(None);
            self.set_error(error);
        }
        *self.inner.lock().expect("core lock") = Inner::signed_out();
        self.snapshot()
    }

    pub async fn refresh_dashboard(&self) -> CoreSnapshot {
        self.clear_error();
        self.inner.lock().expect("core lock").issued_token = None;
        if let Err(error) = self.load_dashboard_data().await {
            self.set_error(error);
        }
        self.snapshot()
    }

    pub async fn create_token(&self, name: &str) -> CoreSnapshot {
        self.clear_error();
        match client::create_token(&self.store, name).await {
            Ok(issued) => {
                self.inner.lock().expect("core lock").issued_token = Some(issued);
                if let Err(error) = self.load_tokens().await {
                    self.set_error(error);
                }
            }
            Err(error) => self.set_error(error),
        }
        self.snapshot()
    }

    pub async fn revoke_token(&self, id: &str) -> CoreSnapshot {
        self.clear_error();
        match client::revoke_token(&self.store, id).await {
            Ok(()) => {
                {
                    let mut inner = self.inner.lock().expect("core lock");
                    if inner
                        .issued_token
                        .as_ref()
                        .is_some_and(|issued| issued.id == id)
                    {
                        inner.issued_token = None;
                    }
                }
                if let Err(error) = self.load_tokens().await {
                    self.set_error(error);
                }
            }
            Err(error) => self.set_error(error),
        }
        self.snapshot()
    }

    pub async fn load_proxy_usage(
        &self,
        token: &str,
    ) -> Result<Vec<ProviderSubscription>, CoreError> {
        let proxy = self.proxy_base.lock().expect("proxy lock").clone();
        let usage = client::proxy_usage(&proxy, token).await?;
        Ok(subscriptions_from_proxy(&usage))
    }

    async fn load_session(&self) -> Result<(), CoreError> {
        let me = client::me(&self.store).await?;
        if me.user.two_factor_setup_required {
            let mut inner = self.inner.lock().expect("core lock");
            inner.status = SessionStatus::Setup2fa;
            inner.user = Some(me.user);
            inner.permissions = None;
            inner.challenge_token = None;
            inner.tokens.clear();
            inner.subscriptions.clear();
            return Ok(());
        }
        let permissions = client::permissions(&self.store).await?;
        {
            let mut inner = self.inner.lock().expect("core lock");
            inner.status = SessionStatus::SignedIn;
            inner.user = Some(me.user);
            inner.permissions = Some(permissions);
            inner.challenge_token = None;
            inner.setup_secret = None;
            inner.setup_otpauth_url = None;
        }
        self.load_dashboard_data().await
    }

    async fn load_dashboard_data(&self) -> Result<(), CoreError> {
        let enabled = self
            .inner
            .lock()
            .expect("core lock")
            .user
            .as_ref()
            .is_some_and(|user| user.devbox_enabled);
        if !enabled {
            let mut inner = self.inner.lock().expect("core lock");
            inner.tokens.clear();
            inner.subscriptions.clear();
            return Ok(());
        }
        self.load_tokens().await?;
        self.load_usage().await?;
        Ok(())
    }

    async fn load_tokens(&self) -> Result<(), CoreError> {
        let tokens = client::list_tokens(&self.store).await?;
        self.inner.lock().expect("core lock").tokens = tokens;
        Ok(())
    }

    async fn load_usage(&self) -> Result<(), CoreError> {
        let summary = client::usage_summary(&self.store).await?;
        self.inner.lock().expect("core lock").subscriptions = group_usage_summary(&summary);
        Ok(())
    }

    fn clear_error(&self) {
        self.inner.lock().expect("core lock").error = None;
    }

    fn set_error(&self, error: CoreError) {
        self.inner.lock().expect("core lock").error = Some(error.message().to_string());
    }
}

impl Default for DevBoxCore {
    fn default() -> Self {
        Self::new()
    }
}

fn looks_like_recovery_code(code: &str) -> bool {
    let trimmed = code.trim();
    trimmed.contains('-') || trimmed.len() > 8
}
