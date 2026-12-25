use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct NodeHeartbeat {
    pub hostname: String,
    pub ok: bool,
}

pub fn agent_name() -> &'static str {
    "devspace-node-agent"
}

pub fn local_heartbeat(hostname: impl Into<String>) -> NodeHeartbeat {
    NodeHeartbeat {
        hostname: hostname.into(),
        ok: true,
    }
}

pub fn http_client() -> reqwest::Client {
    reqwest::Client::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn skeleton_reports_a_local_heartbeat() {
        let beat = local_heartbeat("pc-1");
        assert_eq!(agent_name(), "devspace-node-agent");
        assert!(beat.ok);
        assert_eq!(beat.hostname, "pc-1");
    }
}
