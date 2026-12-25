use devspace_desktop_session::{api_request as send_api_request, ApiResult, SessionStore};
use tauri::State;

const SERVICE: &str = "devspace-dev-box";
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(SessionStore::new(SERVICE, DEFAULT_API))
        .invoke_handler(tauri::generate_handler![
            get_api_base,
            set_api_base,
            api_request
        ])
        .run(tauri::generate_context!())
        .expect("error while running DevSpace Dev Box");
}
