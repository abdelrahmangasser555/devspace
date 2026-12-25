mod common;

use std::sync::{Arc, Mutex};

use common::{MockResponse, MockServer};
use devspace_dev_box_core::{DevBoxCore, SessionStatus};
use serde_json::json;

const SESSION_COOKIE: &str =
    "better-auth.session_token=session-cookie-1; Path=/; HttpOnly; SameSite=Lax";

#[derive(Default)]
struct ContractState {
    signed_in: bool,
    two_factor_enabled: bool,
    setup_required: bool,
    tokens: Vec<serde_json::Value>,
    next_token: u32,
}

fn api_server(state: Arc<Mutex<ContractState>>) -> MockServer {
    MockServer::start(move |request| {
        let mut state = state.lock().expect("state lock");
        let cookie = request.headers.get("cookie").cloned().unwrap_or_default();
        let has_session = cookie.contains("better-auth.session_token=session-cookie-1");

        match (request.method.as_str(), request.path.as_str()) {
            ("POST", "/api/auth/sign-in/email") => {
                let body: serde_json::Value =
                    serde_json::from_str(&request.body).unwrap_or(json!({}));
                if body.get("email").and_then(|v| v.as_str()) != Some("dev@devspace.local")
                    || body.get("password").and_then(|v| v.as_str()) != Some("developer-pass")
                {
                    return MockResponse::json(401, r#"{"error":"Sign-in failed."}"#);
                }
                if state.two_factor_enabled {
                    return MockResponse::json(
                        200,
                        r#"{"twoFactorRequired":true,"challengeToken":"chal_1","methods":["totp","recovery"]}"#,
                    );
                }
                state.signed_in = true;
                if state.setup_required {
                    return MockResponse::json_cookie(
                        200,
                        r#"{"ok":true,"twoFactorSetupRequired":true,"user":{"id":"usr_dev"}}"#,
                        SESSION_COOKIE,
                    );
                }
                MockResponse::json_cookie(
                    200,
                    r#"{"ok":true,"user":{"id":"usr_dev"}}"#,
                    SESSION_COOKIE,
                )
            }
            ("POST", "/v1/auth/2fa/verify") => {
                let body: serde_json::Value =
                    serde_json::from_str(&request.body).unwrap_or(json!({}));
                if body.get("challengeToken").and_then(|v| v.as_str()) != Some("chal_1")
                    || body.get("code").and_then(|v| v.as_str()) != Some("123456")
                {
                    return MockResponse::json(401, r#"{"error":"Verification failed."}"#);
                }
                state.signed_in = true;
                MockResponse::json_cookie(
                    200,
                    r#"{"ok":true,"user":{"id":"usr_dev"}}"#,
                    SESSION_COOKIE,
                )
            }
            ("GET", "/v1/me") => {
                if !has_session {
                    return MockResponse::json(401, r#"{"error":"Sign in required."}"#);
                }
                MockResponse::json(
                    200,
                    json!({
                        "user": {
                            "id": "usr_dev",
                            "email": "dev@devspace.local",
                            "name": "Dev User",
                            "disabled": false,
                            "companyId": null,
                            "regionId": "local",
                            "isOwner": false,
                            "twoFactorEnforced": state.setup_required,
                            "twoFactorEnabled": !state.setup_required,
                            "twoFactorSetupRequired": state.setup_required,
                            "devboxEnabled": true
                        }
                    })
                    .to_string(),
                )
            }
            ("GET", "/v1/me/permissions") => {
                if !has_session {
                    return MockResponse::json(401, r#"{"error":"Sign in required."}"#);
                }
                if state.setup_required {
                    return MockResponse::json(
                        403,
                        r#"{"error":"Two-factor authentication setup is required.","code":"two_factor_setup_required"}"#,
                    );
                }
                MockResponse::json(
                    200,
                    r#"{"isOwner":false,"admin":false,"devboxEnabled":true,"regionId":"local","permissions":[]}"#,
                )
            }
            ("POST", "/v1/2fa/setup") => {
                if !has_session {
                    return MockResponse::json(401, r#"{"error":"Sign in required."}"#);
                }
                MockResponse::json(
                    200,
                    r#"{"secret":"JBSWY3DPEHPK3PXP","otpauthUrl":"otpauth://totp/DevSpace:dev@devspace.local?secret=JBSWY3DPEHPK3PXP"}"#,
                )
            }
            ("POST", "/v1/2fa/confirm") => {
                if !has_session {
                    return MockResponse::json(401, r#"{"error":"Sign in required."}"#);
                }
                let body: serde_json::Value =
                    serde_json::from_str(&request.body).unwrap_or(json!({}));
                if body.get("code").and_then(|v| v.as_str()) != Some("654321") {
                    return MockResponse::json(400, r#"{"error":"Verification failed."}"#);
                }
                state.setup_required = false;
                state.two_factor_enabled = true;
                MockResponse::json(
                    200,
                    r#"{"ok":true,"recoveryCodes":["aaaa-bbbb","cccc-dddd"]}"#,
                )
            }
            ("POST", "/v1/auth/sign-out") => {
                state.signed_in = false;
                MockResponse::json_cookie(
                    200,
                    r#"{"ok":true}"#,
                    "better-auth.session_token=; Path=/; HttpOnly; Max-Age=0",
                )
            }
            ("GET", "/v1/tokens") => {
                if !has_session {
                    return MockResponse::json(401, r#"{"error":"Sign in required."}"#);
                }
                MockResponse::json(200, json!({ "tokens": state.tokens }).to_string())
            }
            ("POST", "/v1/tokens") => {
                if !has_session {
                    return MockResponse::json(401, r#"{"error":"Sign in required."}"#);
                }
                let body: serde_json::Value =
                    serde_json::from_str(&request.body).unwrap_or(json!({}));
                let name = body
                    .get("name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("default");
                state.next_token += 1;
                let id = format!("tok_{}", state.next_token);
                let prefix = format!("dsp_{}", state.next_token);
                let secret = format!("dsp_secret_{}", state.next_token);
                state.tokens.insert(
                    0,
                    json!({
                        "id": id,
                        "name": name,
                        "token_prefix": prefix,
                        "created_at": "2026-12-25T00:00:00.000Z",
                        "last_used_at": null,
                        "revoked_at": null
                    }),
                );
                MockResponse::json(
                    200,
                    json!({
                        "token": {
                            "id": id,
                            "name": name,
                            "token_prefix": prefix,
                            "secret": secret
                        }
                    })
                    .to_string(),
                )
            }
            ("POST", path) if path.starts_with("/v1/tokens/") && path.ends_with("/revoke") => {
                if !has_session {
                    return MockResponse::json(401, r#"{"error":"Sign in required."}"#);
                }
                let id = path
                    .trim_start_matches("/v1/tokens/")
                    .trim_end_matches("/revoke");
                let mut found = false;
                for token in &mut state.tokens {
                    if token.get("id").and_then(|v| v.as_str()) == Some(id)
                        && token.get("revoked_at").map(|v| v.is_null()).unwrap_or(true)
                    {
                        token["revoked_at"] = json!("2026-12-25T01:00:00.000Z");
                        found = true;
                    }
                }
                if !found {
                    return MockResponse::json(404, r#"{"error":"Token not found."}"#);
                }
                MockResponse::json(200, r#"{"ok":true}"#)
            }
            ("GET", "/v1/usage-summary") => {
                if !has_session {
                    return MockResponse::json(401, r#"{"error":"Sign in required."}"#);
                }
                MockResponse::json(
                    200,
                    r#"{
                      "meters": [
                        {"provider":"claude","meterId":"claude-monthly","kind":"monthly","label":"Monthly","usedPercent":25.0,"remainingPercent":75.0,"resetsAt":null},
                        {"provider":"claude","meterId":"claude-weekly","kind":"weekly","label":"Weekly","usedPercent":10.0,"remainingPercent":90.0,"resetsAt":null},
                        {"provider":"codex","meterId":"codex-monthly","kind":"monthly","label":"Monthly","usedPercent":40.0,"remainingPercent":60.0,"resetsAt":null}
                      ]
                    }"#,
                )
            }
            _ => MockResponse::json(404, r#"{"error":"Not found."}"#),
        }
    })
}

fn proxy_server() -> MockServer {
    MockServer::start(|request| {
        if request.method != "GET" || request.path != "/v1/usage" {
            return MockResponse::json(404, r#"{"error":"Not found."}"#);
        }
        let auth = request
            .headers
            .get("authorization")
            .cloned()
            .unwrap_or_default();
        if auth != "Bearer dsp_secret_1" {
            return MockResponse::json(
                401,
                r#"{"type":"error","error":{"type":"invalid_token","message":"A valid DevSpace token is required."}}"#,
            );
        }
        if request.headers.contains_key("cookie") {
            return MockResponse::json(
                500,
                r#"{"error":"session cookie must not be sent to the proxy"}"#,
            );
        }
        MockResponse::json(
            200,
            r#"{
              "version": 1,
              "accounts": [
                {
                  "id": "claude",
                  "label": "Claude",
                  "providerInstanceId": "devspace-claude",
                  "windows": [
                    {"id":"claude-monthly","kind":"monthly","label":"Monthly","usedPercent":25.0}
                  ]
                },
                {
                  "id": "codex",
                  "label": "Codex",
                  "providerInstanceId": "devspace-codex",
                  "windows": [
                    {"id":"codex-monthly","kind":"monthly","label":"Monthly","usedPercent":40.0}
                  ]
                }
              ]
            }"#,
        )
    })
}

async fn signed_in_core(api: &MockServer) -> DevBoxCore {
    let core = DevBoxCore::in_memory();
    core.set_api_base(&api.base).expect("api base");
    let snapshot = core.sign_in("dev@devspace.local", "developer-pass").await;
    assert_eq!(snapshot.status, SessionStatus::SignedIn, "{snapshot:?}");
    core
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn password_sign_in_loads_user_tokens_and_locked_subscriptions() {
    let api = api_server(Arc::new(Mutex::new(ContractState::default())));
    let core = signed_in_core(&api).await;
    let snapshot = core.snapshot();
    assert_eq!(
        snapshot.user.as_ref().map(|user| user.email.as_str()),
        Some("dev@devspace.local")
    );
    assert_eq!(snapshot.subscriptions.len(), 2);
    assert!(snapshot
        .subscriptions
        .iter()
        .all(|item| item.locked && item.default_subscription));
    let claude = snapshot
        .subscriptions
        .iter()
        .find(|item| item.provider == "claude")
        .expect("claude subscription");
    assert_eq!(claude.meters.len(), 2);
    assert_eq!(claude.remaining_percent, 75.0);
    let requests = api.requests();
    assert!(requests
        .iter()
        .any(|request| request.path == "/api/auth/sign-in/email"));
    assert!(requests
        .iter()
        .any(|request| request.path == "/v1/usage-summary"));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn two_factor_challenge_stays_in_the_core_until_verified() {
    let api = api_server(Arc::new(Mutex::new(ContractState {
        two_factor_enabled: true,
        ..ContractState::default()
    })));
    let core = DevBoxCore::in_memory();
    core.set_api_base(&api.base).expect("api base");
    let challenged = core.sign_in("dev@devspace.local", "developer-pass").await;
    assert_eq!(challenged.status, SessionStatus::TwoFactor);
    assert!(challenged.user.is_none());
    let verified = core.verify_two_factor("123456").await;
    assert_eq!(verified.status, SessionStatus::SignedIn, "{verified:?}");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn required_two_factor_setup_then_confirm_unlocks_the_dashboard() {
    let api = api_server(Arc::new(Mutex::new(ContractState {
        setup_required: true,
        ..ContractState::default()
    })));
    let core = DevBoxCore::in_memory();
    core.set_api_base(&api.base).expect("api base");
    let setup = core.sign_in("dev@devspace.local", "developer-pass").await;
    assert_eq!(setup.status, SessionStatus::Setup2fa, "{setup:?}");
    let started = core.start_two_factor_setup().await;
    assert_eq!(started.setup_secret.as_deref(), Some("JBSWY3DPEHPK3PXP"));
    let confirmed = core.confirm_two_factor_setup("654321").await;
    assert_eq!(confirmed.status, SessionStatus::SignedIn, "{confirmed:?}");
    assert_eq!(confirmed.recovery_codes.as_ref().map(Vec::len), Some(2));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn tokens_can_be_created_listed_and_revoked() {
    let api = api_server(Arc::new(Mutex::new(ContractState::default())));
    let core = signed_in_core(&api).await;
    let created = core.create_token("cli").await;
    let issued = created.issued_token.expect("secret returned once");
    assert_eq!(issued.secret, "dsp_secret_1");
    assert_eq!(created.tokens.len(), 1);
    assert_eq!(created.tokens[0].name, "cli");
    assert!(!created.tokens[0].revoked());
    let revoked = core.revoke_token(&issued.id).await;
    assert!(revoked.tokens[0].revoked());
    assert!(revoked.issued_token.is_none());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn proxy_usage_uses_a_bearer_token_and_never_the_session_cookie() {
    let api = api_server(Arc::new(Mutex::new(ContractState::default())));
    let proxy = proxy_server();
    let core = signed_in_core(&api).await;
    core.set_proxy_base(&proxy.base).expect("proxy base");
    let created = core.create_token("proxy").await;
    let secret = created.issued_token.expect("issued").secret;
    let subscriptions = core.load_proxy_usage(&secret).await.expect("proxy usage");
    assert_eq!(subscriptions.len(), 2);
    assert!(subscriptions.iter().all(|item| item.locked));
    assert_eq!(
        subscriptions
            .iter()
            .find(|item| item.provider == "claude")
            .map(|item| item.remaining_percent),
        Some(75.0)
    );
    let proxy_requests = proxy.requests();
    assert_eq!(proxy_requests.len(), 1);
    assert_eq!(
        proxy_requests[0]
            .headers
            .get("authorization")
            .map(String::as_str),
        Some("Bearer dsp_secret_1")
    );
    assert!(!proxy_requests[0].headers.contains_key("cookie"));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn changing_the_api_address_clears_the_session() {
    let api = api_server(Arc::new(Mutex::new(ContractState::default())));
    let core = signed_in_core(&api).await;
    let cleared = core
        .set_api_base("http://127.0.0.1:3999")
        .expect("new api base");
    assert_eq!(cleared.status, SessionStatus::SignedOut);
    assert!(core.store().cookie_for_current_api().is_none());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn sign_out_clears_dashboard_state() {
    let api = api_server(Arc::new(Mutex::new(ContractState::default())));
    let core = signed_in_core(&api).await;
    let signed_out = core.sign_out().await;
    assert_eq!(signed_out.status, SessionStatus::SignedOut);
    assert!(signed_out.user.is_none());
    assert!(signed_out.tokens.is_empty());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn failed_sign_in_keeps_the_user_signed_out() {
    let api = api_server(Arc::new(Mutex::new(ContractState::default())));
    let core = DevBoxCore::in_memory();
    core.set_api_base(&api.base).expect("api base");
    let snapshot = core.sign_in("dev@devspace.local", "wrong").await;
    assert_eq!(snapshot.status, SessionStatus::SignedOut);
    assert_eq!(snapshot.error.as_deref(), Some("Sign-in failed."));
}
