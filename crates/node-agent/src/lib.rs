use serde::Serialize;
use std::sync::{Arc, Mutex};
use thiserror::Error;

pub mod heartbeat;
pub mod http;
pub mod logs;
pub mod metrics;
pub mod report;

pub use heartbeat::{health_ok, heartbeat_from_metrics, NodeHeartbeat};
pub use logs::{LogLine, LogQuery, LogStore};
pub use metrics::{collect_metrics, DeviceMetrics};
pub use report::{report_config_from_env, ReportConfig};

#[derive(Debug, Error)]
pub enum AgentError {
    #[error("{0}")]
    Message(String),
}

#[derive(Debug)]
pub struct AgentState {
    metrics: Mutex<DeviceMetrics>,
    pub logs: LogStore,
}

impl AgentState {
    pub fn new(metrics: DeviceMetrics, logs: LogStore) -> Self {
        Self {
            metrics: Mutex::new(metrics),
            logs,
        }
    }

    pub fn latest_metrics(&self) -> DeviceMetrics {
        self.metrics.lock().expect("metrics").clone()
    }

    pub fn set_metrics(&self, metrics: DeviceMetrics) {
        *self.metrics.lock().expect("metrics") = metrics;
    }
}

pub fn agent_name() -> &'static str {
    "devspace-node-agent"
}

pub fn local_heartbeat(hostname: impl Into<String>) -> NodeHeartbeat {
    let (_metrics, times) = collect_metrics(None);
    let (metrics, _) = collect_metrics(Some(times));
    let mut beat = heartbeat_from_metrics(&metrics, true, "ok");
    beat.hostname = hostname.into();
    beat.ok = true;
    beat
}

pub fn http_client() -> reqwest::Client {
    reqwest::Client::new()
}

pub async fn run_agent() -> Result<(), AgentError> {
    let (metrics, _) = collect_metrics(None);
    let logs = LogStore::open_default();
    logs.push("agent", format!("{} starting", agent_name()));
    for path in logs::default_log_paths() {
        logs::read_existing_tail(&path, &logs, 200);
    }
    let state = Arc::new(AgentState::new(metrics, logs));
    let (shutdown_tx, shutdown_rx) = tokio::sync::watch::channel(false);
    let metrics_state = Arc::clone(&state);
    tokio::spawn(http::refresh_metrics_loop(metrics_state, shutdown_rx));

    let log_state = Arc::clone(&state);
    tokio::spawn(async move {
        let mut tails: Vec<logs::FileTail> = logs::default_log_paths()
            .into_iter()
            .map(logs::FileTail::open)
            .collect();
        loop {
            for tail in &mut tails {
                tail.poll(&log_state.logs);
            }
            tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        }
    });

    if let Some(config) = report_config_from_env() {
        let report_state = Arc::clone(&state);
        tokio::spawn(report::report_loop(config, report_state));
    }

    let bind = std::env::var("DEVSPACE_NODE_BIND").unwrap_or_else(|_| "127.0.0.1:9100".to_string());
    tokio::select! {
        result = http::serve_local(Arc::clone(&state), &bind) => result,
        _ = tokio::signal::ctrl_c() => {
            let _ = shutdown_tx.send(true);
            Ok(())
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct AgentStatus {
    pub name: &'static str,
    pub hostname: String,
}

pub fn status() -> AgentStatus {
    AgentStatus {
        name: agent_name(),
        hostname: metrics::hostname(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn agent_reports_a_local_heartbeat() {
        let beat = local_heartbeat("pc-1");
        assert_eq!(agent_name(), "devspace-node-agent");
        assert!(beat.ok);
        assert_eq!(beat.hostname, "pc-1");
        assert!(beat.memory_total_bytes > 0);
    }
}
