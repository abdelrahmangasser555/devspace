use serde::Serialize;
use thiserror::Error;

pub mod plan;
pub mod progress;
pub mod ssh;
pub mod steps;

pub use plan::{default_images, install_steps, InstallPlan};
pub use progress::{CollectingProgress, PrintingProgress, ProgressEvent, ProgressSink, StepStatus};
pub use ssh::{Host, MockSsh, OpenSsh, RemoteExec};
pub use steps::{install_cluster, InstallOptions};

#[derive(Debug, Error)]
pub enum InstallerError {
    #[error("{0}")]
    Message(String),
}

pub fn installer_name() -> &'static str {
    "devspace-installer"
}

pub fn empty_plan() -> InstallPlan {
    InstallPlan::from_hosts(Vec::new(), Vec::new())
}

pub fn plan_json(plan: &InstallPlan) -> Result<String, InstallerError> {
    serde_json::to_string(plan).map_err(|err| InstallerError::Message(err.to_string()))
}

pub async fn ready() -> Result<(), InstallerError> {
    tokio::task::yield_now().await;
    Ok(())
}

pub fn parse_hosts(spec: &str, user: &str, port: u16, identity_file: Option<String>) -> Vec<Host> {
    spec.split(',')
        .map(str::trim)
        .filter(|item| !item.is_empty())
        .map(|item| {
            let (name, address) = item.split_once('=').unwrap_or((item, item));
            Host {
                name: name.to_string(),
                address: address.to_string(),
                user: user.to_string(),
                port,
                identity_file: identity_file.clone(),
            }
        })
        .collect()
}

#[derive(Debug, Clone, Serialize)]
pub struct InstallerStatus {
    pub name: &'static str,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn installer_runs_without_a_window() {
        assert_eq!(installer_name(), "devspace-installer");
        assert!(empty_plan().hosts.is_empty());
        let hosts = parse_hosts("pc-1=10.0.0.11,pc-2=10.0.0.12", "ubuntu", 22, None);
        assert_eq!(hosts.len(), 2);
        assert_eq!(hosts[1].address, "10.0.0.12");
    }
}
