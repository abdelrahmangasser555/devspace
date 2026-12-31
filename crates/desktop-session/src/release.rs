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
}
