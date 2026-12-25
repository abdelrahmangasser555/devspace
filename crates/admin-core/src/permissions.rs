use crate::{PermissionGrant, PermissionsResponse};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AdminSection {
    pub id: &'static str,
    pub label: &'static str,
}

pub fn holds_permission(
    permissions: &PermissionsResponse,
    permission: &str,
    region_id: Option<&str>,
) -> bool {
    if permissions.is_owner {
        return true;
    }
    permissions
        .permissions
        .iter()
        .any(|grant| grant.permission == permission && grant_covers(grant, region_id))
}

fn grant_covers(grant: &PermissionGrant, region_id: Option<&str>) -> bool {
    match (grant.region_id.as_deref(), region_id) {
        (None, _) => true,
        (Some(_), None) => true,
        (Some(held), Some(needed)) => held == needed,
    }
}

pub fn holds_all_regions(permissions: &PermissionsResponse, permission: &str) -> bool {
    if permissions.is_owner {
        return true;
    }
    permissions
        .permissions
        .iter()
        .any(|grant| grant.permission == permission && grant.region_id.is_none())
}

pub fn visible_admin_sections(permissions: &PermissionsResponse) -> Vec<AdminSection> {
    let mut items = Vec::new();
    if holds_permission(permissions, "users.view", None) {
        items.push(AdminSection {
            id: "users",
            label: "Users",
        });
    }
    if holds_permission(permissions, "devbox.view", None) {
        items.push(AdminSection {
            id: "devbox",
            label: "Devbox access",
        });
    }
    if holds_permission(permissions, "features.view", None) {
        items.push(AdminSection {
            id: "features",
            label: "Features",
        });
    }
    if holds_permission(permissions, "releases.view", None) {
        items.push(AdminSection {
            id: "releases",
            label: "Releases",
        });
    }
    if holds_permission(permissions, "defaults.view", None) {
        items.push(AdminSection {
            id: "defaults",
            label: "Defaults",
        });
    }
    if holds_permission(permissions, "roles.view", None) {
        items.push(AdminSection {
            id: "roles",
            label: "Roles",
        });
    }
    items
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::PermissionGrant;

    fn scoped() -> PermissionsResponse {
        PermissionsResponse {
            is_owner: false,
            admin: true,
            devbox_enabled: true,
            region_id: Some("roushdy".into()),
            permissions: vec![
                PermissionGrant {
                    permission: "devbox.view".into(),
                    region_id: Some("roushdy".into()),
                },
                PermissionGrant {
                    permission: "features.view".into(),
                    region_id: Some("roushdy".into()),
                },
                PermissionGrant {
                    permission: "features.manage".into(),
                    region_id: Some("roushdy".into()),
                },
            ],
        }
    }

    #[test]
    fn roushdy_admin_sees_devbox_and_features_but_cannot_manage_global_features() {
        let access = scoped();
        assert!(holds_permission(&access, "devbox.view", Some("roushdy")));
        assert!(!holds_permission(&access, "devbox.view", Some("cairo")));
        assert!(!holds_all_regions(&access, "features.manage"));
        let sections = visible_admin_sections(&access);
        assert!(sections.iter().any(|item| item.id == "devbox"));
        assert!(sections.iter().any(|item| item.id == "features"));
        assert!(!sections.iter().any(|item| item.id == "users"));
    }

    #[test]
    fn owner_holds_every_section() {
        let owner = PermissionsResponse {
            is_owner: true,
            admin: true,
            devbox_enabled: true,
            region_id: Some("roushdy".into()),
            permissions: vec![],
        };
        assert!(holds_all_regions(&owner, "features.manage"));
        assert!(visible_admin_sections(&owner)
            .iter()
            .any(|item| item.id == "releases"));
    }
}
