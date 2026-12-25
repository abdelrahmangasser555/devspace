use devspace_dev_box_core::{DevBoxCore, SessionStatus};

async fn api_up() -> bool {
    reqwest::Client::new()
        .get("http://127.0.0.1:3001/health")
        .send()
        .await
        .map(|response| response.status().is_success())
        .unwrap_or(false)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn live_api_sign_in_tokens_and_usage_summary() {
    if !api_up().await {
        eprintln!("skipping live API test; start apps/api on :3001 to run it");
        return;
    }

    let email = std::env::var("ADMIN_EMAIL").unwrap_or_else(|_| "admin@devspace.local".into());
    let password = std::env::var("ADMIN_PASSWORD").unwrap_or_else(|_| "change-me-admin".into());
    let core = DevBoxCore::in_memory();
    core.set_api_base("http://127.0.0.1:3001")
        .expect("default api");

    let signed_in = core.sign_in(&email, &password).await;
    if signed_in.status == SessionStatus::TwoFactor || signed_in.status == SessionStatus::Setup2fa {
        eprintln!("skipping live API test; admin account requires 2FA in this environment");
        return;
    }
    assert_eq!(
        signed_in.status,
        SessionStatus::SignedIn,
        "live sign-in failed: {:?}",
        signed_in.error
    );
    assert_eq!(
        signed_in.user.as_ref().map(|user| user.email.as_str()),
        Some(email.as_str())
    );

    if signed_in
        .user
        .as_ref()
        .is_some_and(|user| user.devbox_enabled)
    {
        let created = core.create_token("dev-box-core-live").await;
        let issued = created
            .issued_token
            .expect("live token issue should return the secret once");
        assert!(issued.secret.starts_with("dsp_"));
        assert!(created.tokens.iter().any(|token| token.id == issued.id));
        let revoked = core.revoke_token(&issued.id).await;
        assert!(revoked
            .tokens
            .iter()
            .any(|token| token.id == issued.id && token.revoked_at.is_some()));

        let refreshed = core.refresh_dashboard().await;
        assert!(
            refreshed.error.is_none(),
            "usage summary failed: {:?}",
            refreshed.error
        );
        assert!(refreshed
            .subscriptions
            .iter()
            .all(|item| item.locked && item.default_subscription));

        if let Ok(proxy) = reqwest::Client::new()
            .get("http://127.0.0.1:8080/health")
            .send()
            .await
        {
            if proxy.status().is_success() {
                let again = core.create_token("dev-box-core-proxy").await;
                let issued = again.issued_token.expect("proxy token");
                core.set_proxy_base("http://127.0.0.1:8080")
                    .expect("proxy base");
                let subscriptions = core
                    .load_proxy_usage(&issued.secret)
                    .await
                    .expect("live proxy usage");
                assert!(subscriptions.iter().all(|item| item.locked));
                let _ = core.revoke_token(&issued.id).await;
            }
        }
    }

    let signed_out = core.sign_out().await;
    assert_eq!(signed_out.status, SessionStatus::SignedOut);
}
