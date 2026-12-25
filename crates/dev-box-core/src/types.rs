use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MeUser {
    pub id: String,
    pub email: String,
    pub name: String,
    pub disabled: bool,
    pub company_id: Option<String>,
    pub region_id: Option<String>,
    pub is_owner: bool,
    pub two_factor_enforced: bool,
    pub two_factor_enabled: bool,
    pub two_factor_setup_required: bool,
    pub devbox_enabled: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct MeResponse {
    pub user: MeUser,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PermissionGrant {
    pub permission: String,
    pub region_id: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PermissionsResponse {
    pub is_owner: bool,
    pub admin: bool,
    pub devbox_enabled: bool,
    pub region_id: Option<String>,
    pub permissions: Vec<PermissionGrant>,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SignInSuccess {
    pub ok: bool,
    #[serde(default)]
    pub two_factor_setup_required: bool,
    pub user: SignInUserId,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct SignInUserId {
    pub id: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SignInTwoFactor {
    pub two_factor_required: bool,
    pub challenge_token: String,
    #[serde(default)]
    pub methods: Vec<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum SignInResponse {
    Success(SignInSuccess),
    TwoFactor(SignInTwoFactor),
}

impl SignInResponse {
    pub fn parse(body: &str) -> Result<Self, String> {
        let value: serde_json::Value =
            serde_json::from_str(body).map_err(|err| format!("invalid sign-in response: {err}"))?;
        if value
            .get("twoFactorRequired")
            .and_then(serde_json::Value::as_bool)
            == Some(true)
        {
            let challenge = serde_json::from_value(value)
                .map_err(|err| format!("invalid two-factor challenge: {err}"))?;
            return Ok(Self::TwoFactor(challenge));
        }
        let success = serde_json::from_value(value)
            .map_err(|err| format!("invalid sign-in success: {err}"))?;
        Ok(Self::Success(success))
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TwoFactorSetup {
    pub secret: String,
    pub otpauth_url: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TwoFactorConfirm {
    pub ok: bool,
    pub recovery_codes: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct TokenRecord {
    pub id: String,
    pub name: String,
    pub token_prefix: String,
    pub created_at: Option<String>,
    pub last_used_at: Option<String>,
    pub revoked_at: Option<String>,
}

impl TokenRecord {
    pub fn revoked(&self) -> bool {
        self.revoked_at
            .as_ref()
            .is_some_and(|value| !value.is_empty())
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct TokenListResponse {
    pub tokens: Vec<TokenRecord>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct IssuedToken {
    pub id: String,
    pub name: String,
    pub token_prefix: String,
    pub secret: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct IssueTokenResponse {
    pub token: IssuedToken,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UsageMeter {
    pub provider: String,
    pub meter_id: String,
    pub kind: String,
    pub label: String,
    pub used_percent: f64,
    pub remaining_percent: f64,
    pub resets_at: Option<String>,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct UsageSummaryResponse {
    pub meters: Vec<UsageMeter>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProxyWindow {
    pub id: String,
    pub kind: String,
    pub label: String,
    pub used_percent: f64,
    #[serde(default)]
    pub resets_at: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProxyAccount {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub provider_instance_id: Option<String>,
    pub windows: Vec<ProxyWindow>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct ProxyUsageResponse {
    pub version: i64,
    pub accounts: Vec<ProxyAccount>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MeterView {
    pub meter_id: String,
    pub kind: String,
    pub label: String,
    pub used_percent: f64,
    pub remaining_percent: f64,
    pub resets_at: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProviderSubscription {
    pub provider: String,
    pub label: String,
    pub locked: bool,
    pub default_subscription: bool,
    pub remaining_percent: f64,
    pub meters: Vec<MeterView>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_password_success_and_two_factor_challenge() {
        let success = SignInResponse::parse(r#"{"ok":true,"user":{"id":"usr_1"}}"#).unwrap();
        match success {
            SignInResponse::Success(body) => assert_eq!(body.user.id, "usr_1"),
            SignInResponse::TwoFactor(_) => panic!("expected success"),
        }

        let challenge = SignInResponse::parse(
            r#"{"twoFactorRequired":true,"challengeToken":"chal_1","methods":["totp","recovery"]}"#,
        )
        .unwrap();
        match challenge {
            SignInResponse::TwoFactor(body) => {
                assert_eq!(body.challenge_token, "chal_1");
                assert!(body.two_factor_required);
            }
            SignInResponse::Success(_) => panic!("expected challenge"),
        }
    }

    #[test]
    fn parses_token_rows_from_the_api() {
        let list: TokenListResponse = serde_json::from_str(
            r#"{"tokens":[{"id":"tok_1","name":"cli","token_prefix":"dsp_ab","created_at":"2026-12-25T00:00:00.000Z","last_used_at":null,"revoked_at":null}]}"#,
        )
        .unwrap();
        assert_eq!(list.tokens[0].token_prefix, "dsp_ab");
        assert!(!list.tokens[0].revoked());
    }
}
