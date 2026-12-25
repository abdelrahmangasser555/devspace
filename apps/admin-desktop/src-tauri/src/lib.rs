mod session;

use serde::Serialize;
use session::{cookie_from_set_cookie, SessionStore};
use tauri::State;

#[derive(Serialize)]
struct ApiResult {
    status: u16,
    body: String,
}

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
    if !path.starts_with('/') {
        return Err("API path must start with /".into());
    }
    let base = store.api_base();
    let url = format!("{base}{path}");
    let client = reqwest::Client::new();
    let mut request = match method.to_uppercase().as_str() {
        "GET" => client.get(&url),
        "POST" => client.post(&url),
        "PUT" => client.put(&url),
        "PATCH" => client.patch(&url),
        "DELETE" => client.delete(&url),
        other => return Err(format!("Unsupported method {other}")),
    };
    request = request.header("content-type", "application/json");
    if let Some(cookie) = store.cookie() {
        request = request.header("cookie", format!("better-auth.session_token={cookie}"));
    }
    if let Some(payload) = body {
        request = request.body(payload);
    }
    let response = request.send().await.map_err(|err| err.to_string())?;
    let status = response.status().as_u16();
    let set_cookies: Vec<String> = response
        .headers()
        .get_all(reqwest::header::SET_COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok().map(str::to_string))
        .collect();
    if let Some(cookie) = cookie_from_set_cookie(&set_cookies) {
        if cookie.is_empty() {
            store.set_cookie(None);
        } else {
            store.set_cookie(Some(cookie));
        }
    }
    let body = response.text().await.map_err(|err| err.to_string())?;
    Ok(ApiResult { status, body })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(SessionStore::new())
        .invoke_handler(tauri::generate_handler![
            get_api_base,
            set_api_base,
            api_request
        ])
        .run(tauri::generate_context!())
        .expect("error while running DevSpace Admin");
}
