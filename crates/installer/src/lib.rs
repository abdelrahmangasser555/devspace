use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum InstallerError {
    #[error("{0}")]
    Message(String),
}

#[derive(Debug, Clone, Serialize)]
pub struct InstallPlan {
    pub hosts: Vec<String>,
}

pub fn installer_name() -> &'static str {
    "devspace-installer"
}

pub fn empty_plan() -> InstallPlan {
    InstallPlan { hosts: Vec::new() }
}

pub fn plan_json(plan: &InstallPlan) -> Result<String, InstallerError> {
    serde_json::to_string(plan).map_err(|err| InstallerError::Message(err.to_string()))
}

pub async fn ready() -> Result<(), InstallerError> {
    tokio::task::yield_now().await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn installer_runs_without_a_window() {
        assert_eq!(installer_name(), "devspace-installer");
        assert!(empty_plan().hosts.is_empty());
    }
}
