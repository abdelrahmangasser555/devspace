use devspace_desktop_session::{api_request, normalize_api_base, SessionStore};
use serde::de::DeserializeOwned;

use crate::error::{api_error, CoreError};

pub async fn api_text(
    store: &SessionStore,
    path: &str,
    method: &str,
    body: Option<String>,
) -> Result<(u16, String), CoreError> {
    let result = api_request(store, path, method, body)
        .await
        .map_err(CoreError::from)?;
    Ok((result.status, result.body))
}

pub async fn api_json<T: DeserializeOwned>(
    store: &SessionStore,
    path: &str,
    method: &str,
    body: Option<String>,
) -> Result<T, CoreError> {
    let (status, text) = api_text(store, path, method, body).await?;
    if !(200..300).contains(&status) {
        return Err(api_error(status, &text));
    }
    if text.trim().is_empty() {
        return serde_json::from_str("null").map_err(|err| CoreError::Message(err.to_string()));
    }
    serde_json::from_str(&text)
        .map_err(|err| CoreError::Message(format!("invalid API response for {path}: {err}")))
}

pub async fn proxy_get(
    proxy_base: &str,
    path: &str,
    token: &str,
) -> Result<(u16, String), CoreError> {
    if !path.starts_with('/') {
        return Err(CoreError::Message("API path must start with /".into()));
    }
    let base = normalize_api_base(proxy_base).map_err(CoreError::from)?;
    let url = format!("{base}{path}");
    let client = reqwest::Client::new();
    let response = client
        .get(&url)
        .header("authorization", format!("Bearer {token}"))
        .send()
        .await
        .map_err(|err| CoreError::Message(err.to_string()))?;
    let status = response.status().as_u16();
    let body = response
        .text()
        .await
        .map_err(|err| CoreError::Message(err.to_string()))?;
    Ok((status, body))
}

pub async fn proxy_json<T: DeserializeOwned>(
    proxy_base: &str,
    path: &str,
    token: &str,
) -> Result<T, CoreError> {
    let (status, text) = proxy_get(proxy_base, path, token).await?;
    if !(200..300).contains(&status) {
        return Err(api_error(status, &text));
    }
    serde_json::from_str(&text)
        .map_err(|err| CoreError::Message(format!("invalid proxy response for {path}: {err}")))
}
