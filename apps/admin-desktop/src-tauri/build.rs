fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["get_api_base", "set_api_base", "api_request"]),
    ))
    .expect("failed to build Tauri application");
}
