mod launcher_window;

use devspace_desktop_session::{api_request as send_api_request, ApiResult};
use devspace_dev_box_core::{CoreSnapshot, DevBoxCore, ProviderSubscription};
use launcher_window::{
    close_launcher_external_window, focus_launcher_external_window, open_launcher_external_window,
};
use tauri::State;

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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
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
            close_launcher_external_window
        ])
        .run(tauri::generate_context!())
        .expect("error while running DevSpace Dev Box");
}
