use base64::{engine::general_purpose::STANDARD, Engine as _};
use ed25519_dalek::{Signature, Verifier, VerifyingKey};

/// Verify an Ed25519 signature over the exact bytes that were signed
/// (canonical JSON for platform manifests). Empty signatures and
/// tampered bodies are rejected.
pub fn verify_ed25519(body: &[u8], signature_b64: &str, public_b64: &str) -> Result<(), String> {
    if signature_b64.trim().is_empty() {
        return Err("unsigned release manifest".into());
    }
    let sig_bytes = STANDARD
        .decode(signature_b64.trim())
        .map_err(|_| "invalid signature encoding".to_string())?;
    let pub_bytes = STANDARD
        .decode(public_b64.trim())
        .map_err(|_| "invalid public key encoding".to_string())?;
    let pub_arr: [u8; 32] = pub_bytes
        .try_into()
        .map_err(|_| "public key must be 32 bytes".to_string())?;
    let sig_arr: [u8; 64] = sig_bytes
        .try_into()
        .map_err(|_| "signature must be 64 bytes".to_string())?;
    let verifying = VerifyingKey::from_bytes(&pub_arr).map_err(|err| err.to_string())?;
    let signature = Signature::from_bytes(&sig_arr);
    verifying.verify(body, &signature).map_err(|_| {
        "release manifest signature is invalid or the body was tampered with".to_string()
    })
}

/// Env override for the Tauri updater endpoint. Must be `https://`.
/// HTTP (laptop loopback included) disables the plugin instead of panicking.
pub const UPDATER_ENDPOINT_ENV: &str = "DEVSPACE_UPDATER_ENDPOINT";

pub const DEFAULT_DEV_BOX_UPDATER_ENDPOINT: &str =
    "https://github.com/abdelrahmangasser555/devspace/releases/latest/download/latest.json";

pub const DEFAULT_ADMIN_UPDATER_ENDPOINT: &str =
    "https://github.com/abdelrahmangasser555/devspace/releases/latest/download/latest-admin.json";

/// Whether the Tauri updater plugin should be registered after rewriting config.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum UpdaterAttach {
    Enable,
    Disable { reason: String },
}

fn is_https_url(url: &str) -> bool {
    url.trim().to_ascii_lowercase().starts_with("https://")
}

fn set_endpoints(updater: &mut serde_json::Value, endpoints: Vec<String>) {
    if !updater.is_object() {
        *updater = serde_json::json!({});
    }
    if let Some(obj) = updater.as_object_mut() {
        obj.insert(
            "endpoints".into(),
            serde_json::Value::Array(
                endpoints
                    .into_iter()
                    .map(serde_json::Value::String)
                    .collect(),
            ),
        );
    }
}

/// Rewrite `plugins.updater` JSON so HTTP endpoints never reach the plugin.
///
/// The Tauri updater plugin panics in release builds when an endpoint is not
/// HTTPS (`The configured updater endpoint must use a secure protocol like https`).
/// Laptop/LAN updates must use HTTPS (a cert from the local CA on Roushdy, or
/// GitHub Releases). An `http://` value — including `http://127.0.0.1:3001` —
/// disables the updater with a reason instead of crashing.
pub fn prepare_updater_config(
    updater: &mut serde_json::Value,
    env_endpoint: Option<&str>,
    default_https: &str,
) -> UpdaterAttach {
    let env = env_endpoint
        .map(str::trim)
        .filter(|value| !value.is_empty());
    if let Some(raw) = env {
        if raw.eq_ignore_ascii_case("off")
            || raw.eq_ignore_ascii_case("disable")
            || raw.eq_ignore_ascii_case("none")
        {
            set_endpoints(updater, Vec::new());
            return UpdaterAttach::Disable {
                reason: format!(
                    "updater disabled: {UPDATER_ENDPOINT_ENV}={raw}. Set an https:// URL (self-signed via a local CA for Roushdy LAN, or GitHub Releases)."
                ),
            };
        }
        if !is_https_url(raw) {
            set_endpoints(updater, Vec::new());
            return UpdaterAttach::Disable {
                reason: format!(
                    "updater disabled: endpoint must be HTTPS (self-signed via a local CA for Roushdy LAN, or GitHub Releases). HTTP is not used. Got {raw}"
                ),
            };
        }
        set_endpoints(updater, vec![raw.to_string()]);
        return UpdaterAttach::Enable;
    }

    let mut requested = Vec::new();
    if let Some(existing) = updater.get("endpoints").and_then(|value| value.as_array()) {
        for item in existing {
            if let Some(url) = item.as_str() {
                requested.push(url.to_string());
            }
        }
    }
    if requested.is_empty() {
        requested.push(default_https.to_string());
    }

    let mut https = Vec::new();
    let mut rejected = Vec::new();
    for url in requested {
        if is_https_url(&url) {
            https.push(url);
        } else {
            rejected.push(url);
        }
    }
    if https.is_empty() {
        set_endpoints(updater, Vec::new());
        return UpdaterAttach::Disable {
            reason: format!(
                "updater disabled: endpoint must be HTTPS (self-signed via a local CA for Roushdy LAN, or GitHub Releases). HTTP is not used. Got {}",
                rejected.join(", ")
            ),
        };
    }
    set_endpoints(updater, https);
    UpdaterAttach::Enable
}

/// Tauri updater JSON must carry a minisign signature per platform artefact.
pub fn refuse_unsigned_tauri_update(json: &str) -> Result<(), String> {
    let value: serde_json::Value =
        serde_json::from_str(json).map_err(|err| format!("invalid updater payload: {err}"))?;
    let platforms = value
        .get("platforms")
        .and_then(|item| item.as_object())
        .ok_or_else(|| "updater payload is missing platforms".to_string())?;
    if platforms.is_empty() {
        return Err("updater payload has no platforms".into());
    }
    for (name, platform) in platforms {
        let signature = platform
            .get("signature")
            .and_then(|item| item.as_str())
            .unwrap_or("");
        if signature.trim().is_empty() {
            return Err(format!("unsigned updater artefact for {name}"));
        }
        let url = platform
            .get("url")
            .and_then(|item| item.as_str())
            .unwrap_or("");
        if url.trim().is_empty() {
            return Err(format!("updater artefact for {name} is missing a url"));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::verify_ed25519;

    const BODY: &[u8] = b"hello-devspace";
    const PUB: &str = "oHrWoR4CFJFk8/Dh9X5E72vvmSGuAWQCel9Ez5VaGww=";
    const SIG: &str =
        "IR2NplbjFr5aoEzky1eVrtcg6wawvf4jB72l7YhQwLgmC8U8oiwewZXIsfiG2ESsJ/k0r0xJk5BZI71NYiExBA==";

    #[test]
    fn valid_signature_is_accepted() {
        verify_ed25519(BODY, SIG, PUB).expect("valid vector");
    }

    #[test]
    fn unsigned_is_refused() {
        let err = verify_ed25519(BODY, "", PUB).expect_err("empty");
        assert!(err.contains("unsigned"), "{err}");
    }

    #[test]
    fn tampered_body_is_refused() {
        let err = verify_ed25519(b"hello-devspace!", SIG, PUB).expect_err("tamper");
        assert!(err.contains("tampered") || err.contains("invalid"), "{err}");
    }

    #[test]
    fn wrong_key_is_refused() {
        let err = verify_ed25519(BODY, SIG, "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")
            .expect_err("wrong key");
        assert!(!err.is_empty());
    }

    #[test]
    fn updater_json_without_signatures_is_refused() {
        let unsigned = r#"{"version":"0.1.0","notes":"","pub_date":"2026-12-31T00:00:00Z","platforms":{"linux-x86_64":{"signature":"","url":"https://example.invalid/app.AppImage"}}}"#;
        let err = super::refuse_unsigned_tauri_update(unsigned).expect_err("unsigned");
        assert!(err.contains("unsigned"), "{err}");
    }

    #[test]
    fn updater_json_with_signatures_is_accepted() {
        let signed = r#"{"version":"0.1.0","notes":"","pub_date":"2026-12-31T00:00:00Z","platforms":{"linux-x86_64":{"signature":"minisign","url":"https://example.invalid/app.AppImage"}}}"#;
        super::refuse_unsigned_tauri_update(signed).expect("signed");
    }

    fn endpoints_of(value: &serde_json::Value) -> Vec<&str> {
        value
            .get("endpoints")
            .and_then(|item| item.as_array())
            .map(|items| items.iter().filter_map(|item| item.as_str()).collect())
            .unwrap_or_default()
    }

    #[test]
    fn http_env_disables_updater_and_clears_endpoints() {
        let mut config = serde_json::json!({
            "pubkey": "placeholder",
            "endpoints": ["https://github.com/example/latest.json"]
        });
        let decision = super::prepare_updater_config(
            &mut config,
            Some("http://127.0.0.1:3001/v1/releases/tauri/linux/x86_64/0.1.0"),
            super::DEFAULT_DEV_BOX_UPDATER_ENDPOINT,
        );
        match decision {
            super::UpdaterAttach::Disable { reason } => {
                assert!(reason.contains("HTTPS"), "{reason}");
                assert!(reason.contains("http://127.0.0.1:3001"), "{reason}");
            }
            other => panic!("expected disable, got {other:?}"),
        }
        assert!(endpoints_of(&config).is_empty());
    }

    #[test]
    fn https_env_overrides_configured_endpoint() {
        let mut config = serde_json::json!({
            "endpoints": ["https://github.com/example/latest.json"]
        });
        let decision = super::prepare_updater_config(
            &mut config,
            Some("https://releases.devspace.lan/latest.json"),
            super::DEFAULT_DEV_BOX_UPDATER_ENDPOINT,
        );
        assert_eq!(decision, super::UpdaterAttach::Enable);
        assert_eq!(
            endpoints_of(&config),
            vec!["https://releases.devspace.lan/latest.json"]
        );
    }

    #[test]
    fn http_in_config_without_env_disables_updater() {
        let mut config = serde_json::json!({
            "endpoints": ["http://127.0.0.1:3001/v1/releases/tauri/linux/x86_64/0.1.0"]
        });
        let decision = super::prepare_updater_config(
            &mut config,
            None,
            super::DEFAULT_DEV_BOX_UPDATER_ENDPOINT,
        );
        assert!(matches!(decision, super::UpdaterAttach::Disable { .. }));
        assert!(endpoints_of(&config).is_empty());
    }

    #[test]
    fn mixed_config_keeps_only_https() {
        let mut config = serde_json::json!({
            "endpoints": [
                "http://127.0.0.1:3001/v1/releases/tauri/linux/x86_64/0.1.0",
                "https://github.com/abdelrahmangasser555/devspace/releases/latest/download/latest.json"
            ]
        });
        let decision = super::prepare_updater_config(
            &mut config,
            None,
            super::DEFAULT_DEV_BOX_UPDATER_ENDPOINT,
        );
        assert_eq!(decision, super::UpdaterAttach::Enable);
        assert_eq!(
            endpoints_of(&config),
            vec!["https://github.com/abdelrahmangasser555/devspace/releases/latest/download/latest.json"]
        );
    }

    #[test]
    fn off_env_disables_updater() {
        let mut config =
            serde_json::json!({ "endpoints": [super::DEFAULT_DEV_BOX_UPDATER_ENDPOINT] });
        let decision = super::prepare_updater_config(
            &mut config,
            Some("off"),
            super::DEFAULT_DEV_BOX_UPDATER_ENDPOINT,
        );
        assert!(matches!(decision, super::UpdaterAttach::Disable { .. }));
    }
}
