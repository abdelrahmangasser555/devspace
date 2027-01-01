mod launcher_splash;
mod launcher_window;

use devspace_desktop_session::{api_request as send_api_request, ApiResult};
use devspace_dev_box_core::{CoreSnapshot, DevBoxCore, ProviderSubscription};
use launcher_window::{
    close_launcher_external_window, focus_launcher_external_window, open_launcher_external_window,
};
use tauri::{Emitter, Manager, State};

#[tauri::command]
fn get_api_base(core: State<DevBoxCore>) -> String {
    core.store().api_base()
}

#[tauri::command]
fn set_api_base(core: State<DevBoxCore>, url: String) -> Result<String, String> {
    core.set_api_base(&url)
        .map(|snapshot| snapshot.api_base_url)
        .map_err(|err| err.to_string())
}

#[tauri::command]
fn get_proxy_base(core: State<DevBoxCore>) -> String {
    core.snapshot().proxy_base_url
}

#[tauri::command]
fn set_proxy_base(core: State<DevBoxCore>, url: String) -> Result<String, String> {
    core.set_proxy_base(&url)
        .map(|snapshot| snapshot.proxy_base_url)
        .map_err(|err| err.to_string())
}

#[tauri::command]
async fn api_request(
    core: State<'_, DevBoxCore>,
    path: String,
    method: String,
    body: Option<String>,
) -> Result<ApiResult, String> {
    send_api_request(core.store(), &path, &method, body).await
}

#[tauri::command]
fn core_snapshot(core: State<DevBoxCore>) -> CoreSnapshot {
    core.snapshot()
}

#[tauri::command]
async fn core_load(core: State<'_, DevBoxCore>) -> Result<CoreSnapshot, String> {
    Ok(core.load().await)
}

#[tauri::command]
async fn core_sign_in(
    core: State<'_, DevBoxCore>,
    email: String,
    password: String,
) -> Result<CoreSnapshot, String> {
    Ok(core.sign_in(&email, &password).await)
}

#[tauri::command]
async fn core_verify_two_factor(
    core: State<'_, DevBoxCore>,
    code: String,
) -> Result<CoreSnapshot, String> {
    Ok(core.verify_two_factor(&code).await)
}

#[tauri::command]
async fn core_start_two_factor_setup(core: State<'_, DevBoxCore>) -> Result<CoreSnapshot, String> {
    Ok(core.start_two_factor_setup().await)
}

#[tauri::command]
async fn core_confirm_two_factor_setup(
    core: State<'_, DevBoxCore>,
    code: String,
) -> Result<CoreSnapshot, String> {
    Ok(core.confirm_two_factor_setup(&code).await)
}

#[tauri::command]
async fn core_sign_out(core: State<'_, DevBoxCore>) -> Result<CoreSnapshot, String> {
    Ok(core.sign_out().await)
}

#[tauri::command]
async fn core_refresh_dashboard(core: State<'_, DevBoxCore>) -> Result<CoreSnapshot, String> {
    Ok(core.refresh_dashboard().await)
}

#[tauri::command]
async fn core_create_token(
    core: State<'_, DevBoxCore>,
    name: String,
) -> Result<CoreSnapshot, String> {
    Ok(core.create_token(&name).await)
}

#[tauri::command]
async fn core_revoke_token(
    core: State<'_, DevBoxCore>,
    id: String,
) -> Result<CoreSnapshot, String> {
    Ok(core.revoke_token(&id).await)
}

#[tauri::command]
async fn core_load_proxy_usage(
    core: State<'_, DevBoxCore>,
    token: String,
) -> Result<Vec<ProviderSubscription>, String> {
    core.load_proxy_usage(&token)
        .await
        .map_err(|err| err.to_string())
}

fn emit_deep_link(app: &tauri::AppHandle, raw: &str) {
    let _ = app.emit("devspace-deep-link", raw);
}

#[tauri::command]
fn verify_release_signature(
    body: String,
    signature_b64: String,
    public_b64: String,
) -> Result<(), String> {
    devspace_desktop_session::release::verify_ed25519(body.as_bytes(), &signature_b64, &public_b64)
}

/// Register the updater plugin only when every endpoint is HTTPS.
/// HTTP (including laptop `http://127.0.0.1:3001`) is stripped and logged.
fn attach_updater<R: tauri::Runtime>(
    builder: tauri::Builder<R>,
    context: &mut tauri::Context<R>,
    default_https: &str,
) -> tauri::Builder<R> {
    let env = std::env::var(devspace_desktop_session::release::UPDATER_ENDPOINT_ENV).ok();
    let decision = {
        let updater = context
            .config_mut()
            .plugins
            .0
            .entry("updater".to_string())
            .or_insert_with(|| serde_json::json!({}));
        devspace_desktop_session::release::prepare_updater_config(
            updater,
            env.as_deref(),
            default_https,
        )
    };
    match decision {
        devspace_desktop_session::release::UpdaterAttach::Enable => {
            builder.plugin(tauri_plugin_updater::Builder::new().build())
        }
        devspace_desktop_session::release::UpdaterAttach::Disable { reason } => {
            eprintln!("devspace: {reason}");
            builder
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut context = tauri::generate_context!();
    let builder = attach_updater(
        tauri::Builder::default()
            .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
                if let Some(url) = argv.iter().find(|arg| arg.starts_with("devspace://")) {
                    emit_deep_link(app, url);
                }
            }))
            .plugin(tauri_plugin_deep_link::init())
            .plugin(tauri_plugin_process::init()),
        &mut context,
        devspace_desktop_session::release::DEFAULT_DEV_BOX_UPDATER_ENDPOINT,
    );
    builder
        .setup(|app| {
            restore_main_window_bounds(app.handle());
            #[cfg(desktop)]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                let handle = app.handle().clone();
                let _ = app.deep_link().on_open_url(move |event| {
                    if let Some(url) = event.urls().first() {
                        emit_deep_link(&handle, url.as_ref());
                    }
                });
            }
            Ok(())
        })
        .manage(DevBoxCore::new())
        .invoke_handler(tauri::generate_handler![
            get_api_base,
            set_api_base,
            get_proxy_base,
            set_proxy_base,
            api_request,
            core_snapshot,
            core_load,
            core_sign_in,
            core_verify_two_factor,
            core_start_two_factor_setup,
            core_confirm_two_factor_setup,
            core_sign_out,
            core_refresh_dashboard,
            core_create_token,
            core_revoke_token,
            core_load_proxy_usage,
            open_launcher_external_window,
            focus_launcher_external_window,
            close_launcher_external_window,
            launcher_splash::launcher_splash_window,
            verify_release_signature
        ])
        .run(context)
        .expect("error while running DevSpace Dev Box");
}

/// Phase 12: remember the main window's size and position between launches.
const MAIN_BOUNDS_LABEL: &str = "main";

fn main_bounds_path(app: &tauri::AppHandle) -> std::path::PathBuf {
    let base = app
        .path()
        .app_config_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("devspace-dev-box"));
    launcher_window::bounds_file_path(&base)
}

fn current_bounds(window: &tauri::WebviewWindow) -> Option<launcher_window::WindowBounds> {
    if window.is_minimized().unwrap_or(false) {
        return None;
    }
    let scale = window.scale_factor().unwrap_or(1.0);
    let size = window.inner_size().ok()?;
    let pos = window.outer_position().ok()?;
    if size.width == 0 || size.height == 0 {
        return None;
    }
    Some(launcher_window::WindowBounds {
        width: f64::from(size.width) / scale,
        height: f64::from(size.height) / scale,
        x: Some(f64::from(pos.x) / scale),
        y: Some(f64::from(pos.y) / scale),
    })
}

fn restore_main_window_bounds(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let path = main_bounds_path(app);
    if let Some(saved) = launcher_window::load_saved_bounds(&path, MAIN_BOUNDS_LABEL) {
        if saved.width >= 400.0 && saved.height >= 300.0 {
            let _ = window.set_size(tauri::LogicalSize::new(saved.width, saved.height));
        }
        if let (Some(x), Some(y)) = (saved.x, saved.y) {
            if x > -10000.0 && y > -10000.0 {
                let _ = window.set_position(tauri::LogicalPosition::new(x, y));
            }
        }
    }
    let tracked = window.clone();
    window.on_window_event(move |event| {
        if matches!(
            event,
            tauri::WindowEvent::Moved(_)
                | tauri::WindowEvent::Resized(_)
                | tauri::WindowEvent::CloseRequested { .. }
                | tauri::WindowEvent::Destroyed
        ) {
            if let Some(bounds) = current_bounds(&tracked) {
                let _ = launcher_window::save_bounds(&path, MAIN_BOUNDS_LABEL, bounds);
            }
        }
    });
}
