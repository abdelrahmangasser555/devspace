use serde::{Deserialize, Serialize};

use crate::ssh::Host;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstallPlan {
    pub hosts: Vec<HostPlan>,
    pub images: Vec<String>,
    pub k3s_channel: String,
    pub kata_version: String,
    pub longhorn_version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HostPlan {
    pub name: String,
    pub address: String,
    pub user: String,
    pub port: u16,
}

impl InstallPlan {
    pub fn from_hosts(hosts: Vec<Host>, images: Vec<String>) -> Self {
        Self {
            hosts: hosts
                .into_iter()
                .map(|host| HostPlan {
                    name: host.name,
                    address: host.address,
                    user: host.user,
                    port: host.port,
                })
                .collect(),
            images,
            k3s_channel: "stable".into(),
            kata_version: "3.32.0".into(),
            longhorn_version: "v1.7.2".into(),
        }
    }
}

pub fn default_images() -> Vec<String> {
    vec![
        "docker.io/library/busybox:1.36".into(),
        "ghcr.io/abdelrahmangasser555/openbot:devspace".into(),
        "ghcr.io/abdelrahmangasser555/t3code:devspace".into(),
    ]
}

pub fn install_steps() -> &'static [&'static str] {
    &[
        "probe",
        "k3s",
        "kata",
        "longhorn-prereqs",
        "longhorn",
        "images",
        "node-agent",
    ]
}
