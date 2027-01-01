fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "get_api_base",
            "set_api_base",
            "get_proxy_base",
            "set_proxy_base",
            "api_request",
            "core_snapshot",
            "core_load",
            "core_sign_in",
            "core_verify_two_factor",
            "core_start_two_factor_setup",
            "core_confirm_two_factor_setup",
            "core_sign_out",
            "core_refresh_dashboard",
            "core_create_token",
            "core_revoke_token",
            "core_load_proxy_usage",
            "open_launcher_external_window",
            "focus_launcher_external_window",
            "close_launcher_external_window",
            "launcher_splash_window",
            "verify_release_signature",
        ]),
    ))
    .expect("failed to build Tauri application");
}
