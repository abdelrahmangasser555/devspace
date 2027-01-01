fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "get_api_base",
            "set_api_base",
            "api_request",
            "admin_permissions",
            "admin_list_features",
            "admin_set_feature",
            "admin_defaults",
            "admin_list_releases",
            "verify_release_signature",
        ]),
    ))
    .expect("failed to build Tauri application");
}
