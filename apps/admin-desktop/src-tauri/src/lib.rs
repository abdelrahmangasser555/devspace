use devspace_admin_core::{AdminCore, SessionTransport};
use devspace_desktop_session::{api_request as send_api_request, ApiResult, SessionStore};
use serde_json::Value;
use tauri::{Emitter, Manager, State};

const SERVICE: &str = "devspace-admin";
const DEFAULT_API: &str = "http://127.0.0.1:3001";

#[tauri::command]
fn get_api_base(store: State<SessionStore>) -> String {
    store.api_base()
}

#[tauri::command]
fn set_api_base(store: State<SessionStore>, url: String) -> Result<String, String> {
    store.set_api_base(&url)
}

#[tauri::command]
async fn api_request(
    store: State<'_, SessionStore>,
    path: String,
    method: String,
    body: Option<String>,
) -> Result<ApiResult, String> {
    send_api_request(&store, &path, &method, body).await
}

fn core(store: &SessionStore) -> AdminCore<SessionTransport<'_>> {
    AdminCore::new(SessionTransport::new(store))
}

#[tauri::command]
async fn admin_permissions(store: State<'_, SessionStore>) -> Result<Value, String> {
    let permissions = core(&store)
        .permissions()
        .await
        .map_err(|err| err.to_string())?;
    serde_json::to_value(permissions).map_err(|err| err.to_string())
}

#[tauri::command]
async fn admin_list_features(store: State<'_, SessionStore>) -> Result<Value, String> {
    let features = core(&store)
        .list_features()
        .await
        .map_err(|err| err.to_string())?;
    serde_json::to_value(features).map_err(|err| err.to_string())
}

#[tauri::command]
async fn admin_set_feature(
    store: State<'_, SessionStore>,
    feature_id: String,
    enabled: bool,
) -> Result<Value, String> {
    core(&store)
        .set_feature(&feature_id, enabled)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
async fn admin_defaults(store: State<'_, SessionStore>) -> Result<Value, String> {
    core(&store)
        .defaults(None)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
async fn admin_list_releases(
    store: State<'_, SessionStore>,
    app_id: String,
) -> Result<Value, String> {
    core(&store)
        .list_releases(&app_id, "stable")
        .await
        .map_err(|err| err.to_string())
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
                if let Some(url) = argv.iter().find(|arg| arg.starts_with("devspace-admin://")) {
                    let _ = app.emit("devspace-deep-link", url);
                }
            }))
            .plugin(tauri_plugin_deep_link::init())
            .plugin(tauri_plugin_process::init()),
        &mut context,
        devspace_desktop_session::release::DEFAULT_ADMIN_UPDATER_ENDPOINT,
    );
    builder
        .setup(|app| {
            #[cfg(desktop)]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                let handle = app.handle().clone();
                let _ = app.deep_link().on_open_url(move |event| {
                    if let Some(url) = event.urls().first() {
                        let _ = handle.emit("devspace-deep-link", url.as_str());
                    }
                });
            }
            Ok(())
        })
        .manage(SessionStore::new(SERVICE, DEFAULT_API))
        .invoke_handler(tauri::generate_handler![
            get_api_base,
            set_api_base,
            api_request,
            admin_permissions,
            admin_list_features,
            admin_set_feature,
            admin_defaults,
            admin_list_releases,
            verify_release_signature
        ])
        .run(context)
        .expect("error while running DevSpace Admin");
}
