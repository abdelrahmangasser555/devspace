use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct WindowBounds {
    pub width: f64,
    pub height: f64,
    pub x: Option<f64>,
    pub y: Option<f64>,
}

impl Default for WindowBounds {
    fn default() -> Self {
        Self {
            width: 1280.0,
            height: 840.0,
            x: None,
            y: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenExternalWindowInput {
    pub app_id: String,
    pub title: String,
    pub url: String,
    pub ticket: Option<String>,
    pub native_app_path: Option<String>,
    #[serde(default)]
    pub preferences: Option<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OpenExternalWindowResult {
    pub mode: String,
    pub label: String,
    pub focused: bool,
    pub created: bool,
}

pub fn launcher_window_label(app_id: &str) -> Result<String, String> {
    match app_id {
        "g3-code" => Ok("launcher-g3-code".to_string()),
        "openbot" => Ok("launcher-openbot".to_string()),
        _ => Err(format!("Unsupported launcher app id: {app_id}")),
    }
}

pub fn validate_external_url(raw: &str) -> Result<Url, String> {
    let parsed = Url::parse(raw).map_err(|err| format!("Invalid external URL: {err}"))?;
    let scheme = parsed.scheme();
    if scheme != "http" && scheme != "https" {
        return Err("External launcher URL must use http or https.".to_string());
    }
    for (key, _) in parsed.query_pairs() {
        let lower = key.to_ascii_lowercase();
        if lower.contains("token")
            || lower.contains("ticket")
            || lower.contains("secret")
            || lower.contains("auth")
        {
            return Err("External launcher URL must not contain credentials.".to_string());
        }
    }
    if let Some(frag) = parsed.fragment() {
        let lower = frag.to_ascii_lowercase();
        if lower.contains("token")
            || lower.contains("ticket")
            || lower.contains("dsh_")
            || lower.contains("dsp_")
        {
            return Err("External launcher URL fragment must not contain credentials.".to_string());
        }
    }
    Ok(parsed)
}

pub fn build_bootstrap_init_script(expected_origin: &str, ticket: &str) -> String {
    let origin_json =
        serde_json::to_string(expected_origin).unwrap_or_else(|_| String::from("\"\""));
    let ticket_json = serde_json::to_string(ticket).unwrap_or_else(|_| String::from("\"\""));
    format!(
        r#"(function() {{
  if (window.__devspaceBootstrapDone) return;
  window.__devspaceBootstrapDone = true;
  var expectedOrigin = {origin_json};
  var oneTimeTicket = {ticket_json};
  if (!oneTimeTicket || window.location.origin !== expectedOrigin) return;
  try {{
    fetch(expectedOrigin + "/devspace/bootstrap", {{
      method: "POST",
      credentials: "include",
      headers: {{
        "Content-Type": "application/json",
        "Authorization": "Bearer " + oneTimeTicket
      }},
      body: JSON.stringify({{ code: oneTimeTicket }})
    }}).catch(function() {{}});
  }} finally {{
    oneTimeTicket = "";
  }}
}})();"#
    )
}

pub fn bounds_file_path(base_dir: &Path) -> PathBuf {
    base_dir.join("launcher-window-bounds.json")
}

/// Phase 12: like `load_bounds`, but `None` when nothing was saved for this label,
/// so the main window keeps its configured default size on first launch.
pub fn load_saved_bounds(path: &Path, label: &str) -> Option<WindowBounds> {
    let raw = fs::read_to_string(path).ok()?;
    let map = serde_json::from_str::<HashMap<String, WindowBounds>>(raw.as_str()).ok()?;
    map.get(label).cloned()
}

pub fn load_bounds(path: &Path, label: &str) -> WindowBounds {
    let Ok(raw) = fs::read_to_string(path) else {
        return WindowBounds::default();
    };
    let Ok(map) = serde_json::from_str::<HashMap<String, WindowBounds>>(&raw) else {
        return WindowBounds::default();
    };
    map.get(label).cloned().unwrap_or_default()
}

pub fn save_bounds(path: &Path, label: &str, bounds: WindowBounds) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| format!("Failed to create config dir: {err}"))?;
    }
    let mut map = fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str::<HashMap<String, WindowBounds>>(&raw).ok())
        .unwrap_or_default();
    map.insert(label.to_string(), bounds);
    let encoded = serde_json::to_string_pretty(&map)
        .map_err(|err| format!("Failed to encode window bounds: {err}"))?;
    fs::write(path, encoded).map_err(|err| format!("Failed to write window bounds: {err}"))
}

pub fn resolve_native_desktop_bin(app_id: &str, explicit: Option<&str>) -> Option<PathBuf> {
    let env_key = match app_id {
        "g3-code" => "DEVSPACE_G3_CODE_DESKTOP_BIN",
        "openbot" => "DEVSPACE_DEVSIST_DESKTOP_BIN",
        _ => return None,
    };
    let candidate = explicit
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            std::env::var(env_key)
                .ok()
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty())
                .map(PathBuf::from)
        })?;
    if candidate.is_file() {
        Some(candidate)
    } else {
        None
    }
}

fn write_temp_token_file(app_id: &str, ticket: &str) -> Result<PathBuf, String> {
    let dir = std::env::temp_dir().join(format!(
        "devspace-desktop-handoff-{app_id}-{}",
        std::process::id()
    ));
    fs::create_dir_all(&dir).map_err(|err| format!("Failed to create handoff dir: {err}"))?;
    let file = dir.join("token");
    fs::write(&file, ticket).map_err(|err| format!("Failed to write handoff token: {err}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&dir, fs::Permissions::from_mode(0o700));
        let _ = fs::set_permissions(&file, fs::Permissions::from_mode(0o600));
    }
    Ok(file)
}

pub(crate) fn bounds_store_path(app: &AppHandle) -> PathBuf {
    let base = app
        .path()
        .app_config_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("devspace-dev-box"));
    bounds_file_path(&base)
}

#[tauri::command]
pub fn open_launcher_external_window(
    app: AppHandle,
    input: OpenExternalWindowInput,
) -> Result<OpenExternalWindowResult, String> {
    let label = launcher_window_label(&input.app_id)?;
    let parsed_url = validate_external_url(&input.url)?;
    let origin = parsed_url.origin().ascii_serialization();

    // 1. Optional native desktop binary launch if configured on this machine
    if let Some(bin_path) =
        resolve_native_desktop_bin(&input.app_id, input.native_app_path.as_deref())
    {
        let mut cmd = Command::new(&bin_path);
        cmd.env("DEVSPACE_LAUNCHER_ORIGIN", &origin);
        cmd.env("DEVSPACE_APP_ID", &input.app_id);
        if let Some(ticket) = input
            .ticket
            .as_deref()
            .filter(|value| !value.trim().is_empty())
        {
            let token_file = write_temp_token_file(&input.app_id, ticket)?;
            cmd.env("DEVSPACE_TOKEN_FILE", token_file);
        }
        cmd.spawn()
            .map_err(|err| format!("Failed to launch native app: {err}"))?;
        crate::launcher_splash::close_splash(&app, &input.app_id);
        return Ok(OpenExternalWindowResult {
            mode: "native_binary".to_string(),
            label,
            focused: true,
            created: true,
        });
    }

    // 2. Single-instance focus for existing Tauri WebviewWindow
    if let Some(existing) = app.get_webview_window(&label) {
        crate::launcher_splash::close_splash(&app, &input.app_id);
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(OpenExternalWindowResult {
            mode: "webview_window".to_string(),
            label,
            focused: true,
            created: false,
        });
    }

    // 3. Create dedicated top-level WebviewWindow with persisted geometry & zero-URL-token bootstrap
    let store_path = bounds_store_path(&app);
    let saved = load_bounds(&store_path, &label);
    let mut builder = WebviewWindowBuilder::new(&app, &label, WebviewUrl::External(parsed_url))
        .title(&input.title)
        .inner_size(saved.width, saved.height)
        .resizable(true);
    if let (Some(x), Some(y)) = (saved.x, saved.y) {
        builder = builder.position(x, y);
    }
    if let Some(ticket) = input
        .ticket
        .as_deref()
        .filter(|value| !value.trim().is_empty())
    {
        builder = builder.initialization_script(build_bootstrap_init_script(&origin, ticket));
    }
    if let Some(preferences) = input.preferences.as_ref() {
        builder = builder.initialization_script(
            crate::launcher_splash::destination_preferences_script(&origin, preferences),
        );
    }
    builder = builder.background_color(tauri::window::Color(6, 7, 10, 255));
    let has_splash = crate::launcher_splash::has_splash(&app, &input.app_id);
    let revealed = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    if has_splash {
        let load_app = app.clone();
        let load_id = input.app_id.clone();
        let load_origin = origin.clone();
        let load_revealed = revealed.clone();
        builder = builder
            .visible(false)
            .on_page_load(move |_window, payload| {
                if payload.event() == tauri::webview::PageLoadEvent::Finished
                    && payload.url().origin().ascii_serialization() == load_origin
                {
                    crate::launcher_splash::reveal_app(&load_app, &load_id, &load_revealed);
                }
            });
    }
    let window = builder
        .build()
        .map_err(|err| format!("Failed to create external window: {err}"))?;
    if has_splash {
        let fallback_app = app.clone();
        let fallback_id = input.app_id.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_secs(3));
            crate::launcher_splash::reveal_app(&fallback_app, &fallback_id, &revealed);
        });
    } else {
        let _ = window.set_focus();
    }

    let app_for_events = app.clone();
    let app_id_for_events = input.app_id.clone();
    let label_for_events = label.clone();
    let store_for_events = store_path.clone();
    let window_for_events = window.clone();

    window.on_window_event(move |event| match event {
        WindowEvent::Focused(true) => {
            let _ = app_for_events.emit(
                "launcher-window-focused",
                serde_json::json!({ "appId": app_id_for_events }),
            );
        }
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
            if let (Ok(size), Ok(pos)) = (
                window_for_events.inner_size(),
                window_for_events.outer_position(),
            ) {
                let scale = window_for_events.scale_factor().unwrap_or(1.0);
                let bounds = WindowBounds {
                    width: f64::from(size.width) / scale,
                    height: f64::from(size.height) / scale,
                    x: Some(f64::from(pos.x) / scale),
                    y: Some(f64::from(pos.y) / scale),
                };
                let _ = save_bounds(&store_for_events, &label_for_events, bounds);
            }
        }
        WindowEvent::Destroyed => {
            let _ = app_for_events.emit(
                "launcher-window-closed",
                serde_json::json!({ "appId": app_id_for_events }),
            );
        }
        _ => {}
    });

    Ok(OpenExternalWindowResult {
        mode: "webview_window".to_string(),
        label,
        focused: true,
        created: true,
    })
}

#[tauri::command]
pub fn focus_launcher_external_window(app: AppHandle, app_id: String) -> Result<bool, String> {
    let label = launcher_window_label(&app_id)?;
    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(true);
    }
    Ok(crate::launcher_splash::focus_splash(&app, &app_id))
}

#[tauri::command]
pub fn close_launcher_external_window(app: AppHandle, app_id: String) -> Result<bool, String> {
    let label = launcher_window_label(&app_id)?;
    crate::launcher_splash::close_splash(&app, &app_id);
    if let Some(existing) = app.get_webview_window(&label) {
        existing
            .close()
            .map_err(|err| format!("Failed to close external window: {err}"))?;
        return Ok(true);
    }
    Ok(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_known_app_ids_to_labels() {
        assert_eq!(
            launcher_window_label("g3-code").unwrap(),
            "launcher-g3-code"
        );
        assert_eq!(
            launcher_window_label("openbot").unwrap(),
            "launcher-openbot"
        );
        assert!(launcher_window_label("unknown").is_err());
    }

    #[test]
    fn rejects_urls_containing_tokens_or_bad_schemes() {
        assert!(validate_external_url("http://127.0.0.1:3773/").is_ok());
        assert!(validate_external_url("https://g3.example.test/").is_ok());
        assert!(validate_external_url("file:///etc/passwd").is_err());
        assert!(validate_external_url("http://127.0.0.1:3773/?token=dsh_123").is_err());
        assert!(validate_external_url("http://127.0.0.1:3773/?ticket=abc").is_err());
        assert!(validate_external_url("http://127.0.0.1:3773/#dsh_secret").is_err());
    }

    #[test]
    fn bootstrap_script_targets_expected_origin_without_url_mutation() {
        let script = build_bootstrap_init_script("http://127.0.0.1:3773", "dsh_test_ticket");
        assert!(script.contains("http://127.0.0.1:3773"));
        assert!(script.contains("/devspace/bootstrap"));
        assert!(script.contains("Authorization"));
        assert!(!script.contains("location.href"));
        assert!(!script.contains("history.replaceState"));
    }

    #[test]
    fn persists_and_reloads_window_bounds() {
        let dir = std::env::temp_dir().join(format!("devspace-bounds-test-{}", std::process::id()));
        let file = bounds_file_path(&dir);
        let bounds = WindowBounds {
            width: 1440.0,
            height: 920.0,
            x: Some(120.0),
            y: Some(80.0),
        };
        save_bounds(&file, "launcher-g3-code", bounds.clone()).unwrap();
        let loaded = load_bounds(&file, "launcher-g3-code");
        assert_eq!(loaded, bounds);
        let fallback = load_bounds(&file, "launcher-openbot");
        assert_eq!(fallback, WindowBounds::default());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn resolves_only_existing_native_binary_path() {
        assert!(resolve_native_desktop_bin("g3-code", Some("/nonexistent/path/g3code")).is_none());
        let existing = std::env::current_exe().unwrap();
        let resolved = resolve_native_desktop_bin("g3-code", existing.to_str());
        assert_eq!(resolved, Some(existing));
    }
}
