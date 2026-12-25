//! UI-free admin control client and permission helpers.
//! Desktop and a later mobile app can share this crate. It has no Tauri or UI types.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub use client::{AdminCore, AdminError, AdminTransport, SessionTransport};
pub use permissions::{holds_all_regions, holds_permission, visible_admin_sections, AdminSection};

mod client;
mod permissions;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PermissionGrant {
    pub permission: String,
    pub region_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PermissionsResponse {
    pub is_owner: bool,
    pub admin: bool,
    pub devbox_enabled: bool,
    pub region_id: Option<String>,
    pub permissions: Vec<PermissionGrant>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MeUser {
    pub id: String,
    pub email: String,
    pub name: String,
    pub is_owner: bool,
    pub region_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MeResponse {
    pub user: MeUser,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FeatureSwitch {
    pub id: String,
    pub name: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FeatureList {
    pub features: Vec<FeatureSwitch>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserDevboxAccess {
    pub user_id: String,
    pub region_id: Option<String>,
    pub devbox_enabled: bool,
    pub apps: Vec<Value>,
    pub quotas: Vec<Value>,
}

pub fn json_body(value: Value) -> String {
    value.to_string()
}

pub fn feature_toggle_body(enabled: bool) -> String {
    json!({ "enabled": enabled }).to_string()
}
