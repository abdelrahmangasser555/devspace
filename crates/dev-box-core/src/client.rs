use devspace_desktop_session::SessionStore;
use serde_json::json;

use crate::error::CoreError;
use crate::http::{api_json, api_text, proxy_json};
use crate::types::{
    IssueTokenResponse, IssuedToken, MeResponse, PermissionsResponse, ProxyUsageResponse,
    SignInResponse, TokenListResponse, TokenRecord, TwoFactorConfirm, TwoFactorSetup,
    UsageSummaryResponse,
};

pub async fn sign_in(
    store: &SessionStore,
    email: &str,
    password: &str,
) -> Result<SignInResponse, CoreError> {
    let body = json!({ "email": email, "password": password }).to_string();
    let (status, text) = api_text(store, "/api/auth/sign-in/email", "POST", Some(body)).await?;
    if !(200..300).contains(&status) {
        return Err(crate::error::api_error(status, &text));
    }
    SignInResponse::parse(&text).map_err(CoreError::from)
}

pub async fn verify_two_factor(
    store: &SessionStore,
    challenge_token: &str,
    code: Option<&str>,
    recovery_code: Option<&str>,
) -> Result<(), CoreError> {
    let body = if let Some(recovery) = recovery_code {
        json!({ "challengeToken": challenge_token, "recoveryCode": recovery })
    } else {
        json!({ "challengeToken": challenge_token, "code": code.unwrap_or("") })
    };
    let _: serde_json::Value =
        api_json(store, "/v1/auth/2fa/verify", "POST", Some(body.to_string())).await?;
    Ok(())
}

pub async fn me(store: &SessionStore) -> Result<MeResponse, CoreError> {
    api_json(store, "/v1/me", "GET", None).await
}

pub async fn permissions(store: &SessionStore) -> Result<PermissionsResponse, CoreError> {
    api_json(store, "/v1/me/permissions", "GET", None).await
}

pub async fn setup_two_factor(store: &SessionStore) -> Result<TwoFactorSetup, CoreError> {
    api_json(store, "/v1/2fa/setup", "POST", Some("{}".into())).await
}

pub async fn confirm_two_factor(
    store: &SessionStore,
    code: &str,
) -> Result<TwoFactorConfirm, CoreError> {
    api_json(
        store,
        "/v1/2fa/confirm",
        "POST",
        Some(json!({ "code": code }).to_string()),
    )
    .await
}

pub async fn sign_out(store: &SessionStore) -> Result<(), CoreError> {
    let _: serde_json::Value =
        api_json(store, "/v1/auth/sign-out", "POST", Some("{}".into())).await?;
    store.set_cookie(None).map_err(CoreError::from)?;
    Ok(())
}

pub async fn list_tokens(store: &SessionStore) -> Result<Vec<TokenRecord>, CoreError> {
    let list: TokenListResponse = api_json(store, "/v1/tokens", "GET", None).await?;
    Ok(list.tokens)
}

pub async fn create_token(store: &SessionStore, name: &str) -> Result<IssuedToken, CoreError> {
    let issued: IssueTokenResponse = api_json(
        store,
        "/v1/tokens",
        "POST",
        Some(json!({ "name": name }).to_string()),
    )
    .await?;
    Ok(issued.token)
}

pub async fn revoke_token(store: &SessionStore, id: &str) -> Result<(), CoreError> {
    let path = format!("/v1/tokens/{id}/revoke");
    let _: serde_json::Value = api_json(store, &path, "POST", Some("{}".into())).await?;
    Ok(())
}

pub async fn usage_summary(store: &SessionStore) -> Result<UsageSummaryResponse, CoreError> {
    api_json(store, "/v1/usage-summary", "GET", None).await
}

pub async fn proxy_usage(proxy_base: &str, token: &str) -> Result<ProxyUsageResponse, CoreError> {
    proxy_json(proxy_base, "/v1/usage", token).await
}
