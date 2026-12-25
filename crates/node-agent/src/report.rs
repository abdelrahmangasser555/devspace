use serde::Serialize;
use std::sync::Arc;

use crate::heartbeat::{health_ok, heartbeat_from_metrics, NodeHeartbeat};
use crate::logs::LogLine;
use crate::metrics::DeviceMetrics;
use crate::{http_client, AgentError, AgentState};

#[derive(Debug, Clone)]
pub struct ReportConfig {
    pub api_url: String,
    pub server_id: String,
    pub node_token: String,
}

#[derive(Serialize)]
struct HeartbeatBody<'a> {
    heartbeat: &'a NodeHeartbeat,
    metrics: &'a DeviceMetrics,
}

#[derive(Serialize)]
struct LogsBody<'a> {
    lines: &'a [LogLine],
}

pub async fn report_once(
    config: &ReportConfig,
    state: &AgentState,
    after_seq: &mut u64,
) -> Result<(), AgentError> {
    let metrics = state.latest_metrics();
    let (ok, message) = health_ok(&metrics);
    let heartbeat = heartbeat_from_metrics(&metrics, ok, message);
    let client = http_client();
    let heartbeat_url = format!(
        "{}/v1/nodes/{}/heartbeat",
        config.api_url.trim_end_matches('/'),
        config.server_id
    );
    client
        .post(heartbeat_url)
        .bearer_auth(&config.node_token)
        .json(&HeartbeatBody {
            heartbeat: &heartbeat,
            metrics: &metrics,
        })
        .send()
        .await
        .map_err(|err| AgentError::Message(err.to_string()))?
        .error_for_status()
        .map_err(|err| AgentError::Message(err.to_string()))?;

    let lines = state.logs.since(*after_seq);
    if !lines.is_empty() {
        let logs_url = format!(
            "{}/v1/nodes/{}/logs",
            config.api_url.trim_end_matches('/'),
            config.server_id
        );
        client
            .post(logs_url)
            .bearer_auth(&config.node_token)
            .json(&LogsBody { lines: &lines })
            .send()
            .await
            .map_err(|err| AgentError::Message(err.to_string()))?
            .error_for_status()
            .map_err(|err| AgentError::Message(err.to_string()))?;
        if let Some(last) = lines.last() {
            *after_seq = last.seq;
        }
    }
    Ok(())
}

pub async fn report_loop(config: ReportConfig, state: Arc<AgentState>) {
    let mut after_seq = 0;
    loop {
        if let Err(err) = report_once(&config, &state, &mut after_seq).await {
            eprintln!("node agent report failed: {err}");
        }
        tokio::time::sleep(std::time::Duration::from_secs(5)).await;
    }
}

pub fn report_config_from_env() -> Option<ReportConfig> {
    let api_url = std::env::var("DEVSPACE_API_URL").ok()?;
    let server_id = std::env::var("DEVSPACE_SERVER_ID").ok()?;
    let node_token = std::env::var("DEVSPACE_NODE_TOKEN").ok()?;
    if api_url.is_empty() || server_id.is_empty() || node_token.is_empty() {
        return None;
    }
    Some(ReportConfig {
        api_url,
        server_id,
        node_token,
    })
}
