//! Isolated native-window module for G3 Code and Devsist (phase 6).
//!
//! Commands: `open_external_app_window`, `focus_external_app_window`,
//! `close_external_app_window`. Loopback HTTP(S) origins only.
//!
//! Branch `intensive-work-05c-external-windows` owns an alternate implementation
//! (`launcher-bridge.ts` / src-tauri commands). Keep **this file** the only
//! Tauri window surface on this branch so a merge can pick one.

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use url::Url;

const EXTERNAL_LABELS: [&str; 2] = ["g3-code", "openbot"];

fn allowed_external_url(raw: &str) -> Result<Url, String> {
    let parsed = Url::parse(raw).map_err(|err| err.to_string())?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("only http(s) origins can open outside the Dev Box".into());
    }
    match parsed.host_str() {
        Some("127.0.0.1" | "localhost" | "[::1]" | "::1") => Ok(parsed),
        _ => Err("external app windows may only load loopback origins".into()),
    }
}

fn require_label(label: &str) -> Result<(), String> {
    if EXTERNAL_LABELS.contains(&label) {
        Ok(())
    } else {
        Err("unknown external app".into())
    }
}

#[tauri::command]
pub fn open_external_app_window(
    app: AppHandle,
    label: String,
    title: String,
    url: String,
) -> Result<(), String> {
    require_label(&label)?;
    let parsed = allowed_external_url(&url)?;
    if let Some(existing) = app.get_webview_window(&label) {
        existing.set_focus().map_err(|err| err.to_string())?;
        let href = serde_json::to_string(parsed.as_str()).map_err(|err| err.to_string())?;
        existing
            .eval(format!("window.location.replace({href})"))
            .map_err(|err| err.to_string())?;
        return Ok(());
    }
    WebviewWindowBuilder::new(&app, &label, WebviewUrl::External(parsed))
        .title(title)
        .inner_size(1280.0, 840.0)
        .build()
        .map_err(|err| err.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn focus_external_app_window(app: AppHandle, label: String) -> Result<(), String> {
    require_label(&label)?;
    if let Some(existing) = app.get_webview_window(&label) {
        existing.set_focus().map_err(|err| err.to_string())?;
        existing.unminimize().map_err(|err| err.to_string())?;
        return Ok(());
    }
    Err("that app is not open".into())
}

#[tauri::command]
pub fn close_external_app_window(app: AppHandle, label: String) -> Result<(), String> {
    require_label(&label)?;
    if let Some(existing) = app.get_webview_window(&label) {
        existing.close().map_err(|err| err.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::allowed_external_url;

    #[test]
    fn loopback_http_is_allowed() {
        allowed_external_url("http://127.0.0.1:3773/").expect("loopback");
    }

    #[test]
    fn public_host_is_rejected() {
        assert!(allowed_external_url("https://example.com/").is_err());
    }
}
