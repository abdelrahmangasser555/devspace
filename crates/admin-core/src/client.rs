use serde::de::DeserializeOwned;
use serde_json::Value;

use crate::{
    feature_toggle_body, json_body, FeatureList, MeResponse, PermissionsResponse, UserDevboxAccess,
};

#[derive(Debug)]
pub struct AdminError {
    pub status: u16,
    pub message: String,
}

impl std::fmt::Display for AdminError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.message)
    }
}

impl std::error::Error for AdminError {}

#[derive(Debug, Clone)]
pub struct AdminHttpResponse {
    pub status: u16,
    pub body: String,
}

pub trait AdminTransport: Send + Sync {
    fn request(
        &self,
        method: &str,
        path: &str,
        body: Option<String>,
    ) -> impl std::future::Future<Output = Result<AdminHttpResponse, String>> + Send;
}

pub struct SessionTransport<'a> {
    store: &'a devspace_desktop_session::SessionStore,
}

impl<'a> SessionTransport<'a> {
    pub fn new(store: &'a devspace_desktop_session::SessionStore) -> Self {
        Self { store }
    }
}

impl AdminTransport for SessionTransport<'_> {
    async fn request(
        &self,
        method: &str,
        path: &str,
        body: Option<String>,
    ) -> Result<AdminHttpResponse, String> {
        let result = devspace_desktop_session::api_request(self.store, path, method, body).await?;
        Ok(AdminHttpResponse {
            status: result.status,
            body: result.body,
        })
    }
}

pub struct AdminCore<T: AdminTransport> {
    transport: T,
}

impl<T: AdminTransport> AdminCore<T> {
    pub fn new(transport: T) -> Self {
        Self { transport }
    }

    pub async fn me(&self) -> Result<MeResponse, AdminError> {
        self.get_json("/v1/me").await
    }

    pub async fn permissions(&self) -> Result<PermissionsResponse, AdminError> {
        self.get_json("/v1/me/permissions").await
    }

    pub async fn list_features(&self) -> Result<FeatureList, AdminError> {
        self.get_json("/v1/admin/features").await
    }

    pub async fn set_feature(&self, feature_id: &str, enabled: bool) -> Result<Value, AdminError> {
        self.send_json(
            "PUT",
            &format!("/v1/admin/features/{feature_id}"),
            Some(feature_toggle_body(enabled)),
        )
        .await
    }

    pub async fn user_access(&self, user_id: &str) -> Result<UserDevboxAccess, AdminError> {
        self.get_json(&format!("/v1/admin/users/{user_id}/devbox-access"))
            .await
    }

    pub async fn set_user_apps(
        &self,
        user_id: &str,
        apps: Value,
    ) -> Result<UserDevboxAccess, AdminError> {
        self.send_json(
            "PUT",
            &format!("/v1/admin/users/{user_id}/apps"),
            Some(json_body(serde_json::json!({ "apps": apps }))),
        )
        .await
    }

    pub async fn set_user_channels(
        &self,
        user_id: &str,
        channels: Value,
    ) -> Result<UserDevboxAccess, AdminError> {
        self.send_json(
            "PUT",
            &format!("/v1/admin/users/{user_id}/channels"),
            Some(json_body(serde_json::json!({ "channels": channels }))),
        )
        .await
    }

    pub async fn set_user_quota(
        &self,
        user_id: &str,
        provider: &str,
        period: &str,
        limit_units: i64,
    ) -> Result<UserDevboxAccess, AdminError> {
        self.send_json(
            "PUT",
            &format!("/v1/admin/users/{user_id}/quotas"),
            Some(json_body(serde_json::json!({
                "provider": provider,
                "period": period,
                "limitUnits": limit_units
            }))),
        )
        .await
    }

    pub async fn list_releases(&self, app_id: &str, channel: &str) -> Result<Value, AdminError> {
        self.get_json(&format!(
            "/v1/admin/apps/{app_id}/releases?channel={channel}"
        ))
        .await
    }

    pub async fn register_release(
        &self,
        app_id: &str,
        version: &str,
        notes: &str,
        channel: &str,
    ) -> Result<Value, AdminError> {
        self.send_json(
            "POST",
            &format!("/v1/admin/apps/{app_id}/releases"),
            Some(json_body(serde_json::json!({
                "version": version,
                "notes": notes,
                "channel": channel
            }))),
        )
        .await
    }

    pub async fn rollback_release(&self, app_id: &str, channel: &str) -> Result<Value, AdminError> {
        self.send_json(
            "POST",
            &format!("/v1/admin/apps/{app_id}/rollback"),
            Some(json_body(serde_json::json!({ "channel": channel }))),
        )
        .await
    }

    pub async fn defaults(&self, region_id: Option<&str>) -> Result<Value, AdminError> {
        let path = match region_id {
            Some(id) => format!("/v1/admin/devbox-defaults?regionId={id}"),
            None => "/v1/admin/devbox-defaults".to_string(),
        };
        self.get_json(&path).await
    }

    pub async fn set_defaults(&self, body: Value) -> Result<Value, AdminError> {
        self.send_json("PUT", "/v1/admin/devbox-defaults", Some(json_body(body)))
            .await
    }

    pub async fn migrate_region(
        &self,
        user_id: &str,
        to_region_id: &str,
        reason: &str,
    ) -> Result<Value, AdminError> {
        self.send_json(
            "POST",
            &format!("/v1/admin/users/{user_id}/region-migrations"),
            Some(json_body(serde_json::json!({
                "toRegionId": to_region_id,
                "reason": reason
            }))),
        )
        .await
    }

    pub async fn list_migrations(&self, user_id: &str) -> Result<Value, AdminError> {
        self.get_json(&format!("/v1/admin/users/{user_id}/region-migrations"))
            .await
    }

    async fn get_json<R: DeserializeOwned>(&self, path: &str) -> Result<R, AdminError> {
        self.send_json("GET", path, None).await
    }

    async fn send_json<R: DeserializeOwned>(
        &self,
        method: &str,
        path: &str,
        body: Option<String>,
    ) -> Result<R, AdminError> {
        let response = self
            .transport
            .request(method, path, body)
            .await
            .map_err(|message| AdminError { status: 0, message })?;
        if !(200..300).contains(&response.status) {
            let message = serde_json::from_str::<Value>(&response.body)
                .ok()
                .and_then(|value| {
                    value
                        .get("error")
                        .and_then(|item| item.as_str())
                        .map(str::to_string)
                })
                .unwrap_or_else(|| format!("Request failed ({})", response.status));
            return Err(AdminError {
                status: response.status,
                message,
            });
        }
        serde_json::from_str(&response.body).map_err(|err| AdminError {
            status: response.status,
            message: err.to_string(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    struct FakeTransport {
        calls: Mutex<Vec<(String, String)>>,
        status: u16,
        body: String,
    }

    impl AdminTransport for FakeTransport {
        async fn request(
            &self,
            method: &str,
            path: &str,
            _body: Option<String>,
        ) -> Result<AdminHttpResponse, String> {
            self.calls
                .lock()
                .expect("calls")
                .push((method.to_string(), path.to_string()));
            Ok(AdminHttpResponse {
                status: self.status,
                body: self.body.clone(),
            })
        }
    }

    #[tokio::test]
    async fn lists_features_through_the_admin_api() {
        let transport = FakeTransport {
            calls: Mutex::new(Vec::new()),
            status: 200,
            body: r#"{"features":[{"id":"t3code","name":"T3 Code","enabled":true}]}"#.into(),
        };
        let core = AdminCore::new(transport);
        let listed = core.list_features().await.expect("features");
        assert_eq!(listed.features[0].id, "t3code");
    }

    #[tokio::test]
    async fn permission_errors_keep_the_api_status() {
        let transport = FakeTransport {
            calls: Mutex::new(Vec::new()),
            status: 403,
            body: r#"{"error":"You do not have permission to do that."}"#.into(),
        };
        let core = AdminCore::new(transport);
        let error = core.list_features().await.expect_err("forbidden");
        assert_eq!(error.status, 403);
        assert!(error.message.contains("permission"));
    }

    #[tokio::test]
    async fn loads_identity_and_permissions() {
        struct SeqTransport {
            step: Mutex<u8>,
        }
        impl AdminTransport for SeqTransport {
            async fn request(
                &self,
                _method: &str,
                path: &str,
                _body: Option<String>,
            ) -> Result<AdminHttpResponse, String> {
                let mut step = self.step.lock().expect("step");
                *step += 1;
                if path == "/v1/me" {
                    Ok(AdminHttpResponse {
                        status: 200,
                        body: r#"{"user":{"id":"usr_1","email":"a@b.c","name":"A","isOwner":true,"regionId":"roushdy"}}"#.into(),
                    })
                } else {
                    Ok(AdminHttpResponse {
                        status: 200,
                        body: r#"{"isOwner":true,"admin":true,"devboxEnabled":true,"regionId":"roushdy","permissions":[]}"#.into(),
                    })
                }
            }
        }
        let core = AdminCore::new(SeqTransport {
            step: Mutex::new(0),
        });
        let me = core.me().await.expect("me");
        assert!(me.user.is_owner);
        let permissions = core.permissions().await.expect("permissions");
        assert!(permissions.admin);
    }
}
