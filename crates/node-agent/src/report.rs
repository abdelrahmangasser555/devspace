use serde::{Deserialize, Serialize};
use std::sync::Arc;

use crate::heartbeat::{health_ok, heartbeat_from_metrics, NodeHeartbeat};
use crate::logs::LogLine;
use crate::metrics::DeviceMetrics;
use crate::{http_client, AgentError, AgentState};

pub const LOG_BATCH_LIMIT: usize = 500;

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

#[derive(Debug, Default, Deserialize)]
struct HeartbeatResponse {
    #[serde(default, alias = "last_log_seq")]
    #[serde(rename = "lastLogSeq")]
    last_log_seq: Option<u64>,
}

#[derive(Debug, Default, Deserialize)]
struct LogsResponse {
    #[serde(default)]
    accepted: Option<usize>,
    #[serde(default, alias = "last_log_seq")]
    #[serde(rename = "lastLogSeq")]
    last_log_seq: Option<u64>,
}

pub fn log_chunks(lines: &[LogLine]) -> impl Iterator<Item = &[LogLine]> {
    lines.chunks(LOG_BATCH_LIMIT)
}

fn accepted_prefix(chunk: &[LogLine], accepted: Option<usize>) -> &[LogLine] {
    let count = accepted.unwrap_or(chunk.len()).min(chunk.len());
    &chunk[..count]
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
    let heartbeat_response = client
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
    let heartbeat_body = heartbeat_response
        .json::<HeartbeatResponse>()
        .await
        .unwrap_or_default();
    if let Some(last_log_seq) = heartbeat_body.last_log_seq {
        if *after_seq == 0 {
            state.logs.rebase_if_behind(last_log_seq);
        } else {
            state.logs.ensure_seq_after(last_log_seq);
        }
        if last_log_seq > *after_seq && state.logs.latest_seq() <= last_log_seq {
            *after_seq = last_log_seq;
        }
    }

    let lines = state.logs.since(*after_seq);
    if lines.is_empty() {
        return Ok(());
    }
    let logs_url = format!(
        "{}/v1/nodes/{}/logs",
        config.api_url.trim_end_matches('/'),
        config.server_id
    );
    for chunk in log_chunks(&lines) {
        let response = client
            .post(&logs_url)
            .bearer_auth(&config.node_token)
            .json(&LogsBody { lines: chunk })
            .send()
            .await
            .map_err(|err| AgentError::Message(err.to_string()))?
            .error_for_status()
            .map_err(|err| AgentError::Message(err.to_string()))?;
        let body = response.json::<LogsResponse>().await.unwrap_or_default();
        let accepted = accepted_prefix(chunk, body.accepted);
        if let Some(last) = accepted.last() {
            *after_seq = last.seq;
        } else {
            break;
        }
        if accepted.len() < chunk.len() {
            break;
        }
        if let Some(last_log_seq) = body.last_log_seq {
            state.logs.ensure_seq_after(last_log_seq);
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

#[cfg(test)]
mod tests {
    use super::*;

    fn line(seq: u64) -> LogLine {
        LogLine {
            seq,
            source: "agent".into(),
            level: "info".into(),
            message: format!("line {seq}"),
            logged_at_unix_ms: seq,
        }
    }

    #[test]
    fn log_batches_are_capped_at_500_lines() {
        let lines: Vec<LogLine> = (1..=1200).map(line).collect();
        let chunks: Vec<&[LogLine]> = log_chunks(&lines).collect();
        assert_eq!(chunks.len(), 3);
        assert_eq!(chunks[0].len(), 500);
        assert_eq!(chunks[1].len(), 500);
        assert_eq!(chunks[2].len(), 200);
        assert_eq!(accepted_prefix(chunks[0], Some(120)).len(), 120);
        assert_eq!(
            accepted_prefix(chunks[0], Some(120)).last().unwrap().seq,
            120
        );
    }
}
