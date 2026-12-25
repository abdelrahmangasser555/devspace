use devspace_admin_core::{AdminCore, SessionTransport};
use devspace_desktop_session::{api_request as send_api_request, ApiResult, SessionStore};
use serde_json::Value;
use tauri::State;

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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(SessionStore::new(SERVICE, DEFAULT_API))
        .invoke_handler(tauri::generate_handler![
            get_api_base,
            set_api_base,
            api_request,
            admin_permissions,
            admin_list_features,
            admin_set_feature,
            admin_defaults,
            admin_list_releases
        ])
        .run(tauri::generate_context!())
        .expect("error while running DevSpace Admin");
}
