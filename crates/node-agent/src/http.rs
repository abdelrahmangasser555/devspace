use serde::Deserialize;
use serde_json::json;
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::watch;

use crate::heartbeat::{health_ok, heartbeat_from_metrics};
use crate::logs::{LogQuery, LogStore};
use crate::metrics::{collect_metrics, CpuTimes};
use crate::AgentState;

#[derive(Debug, Deserialize)]
struct LogQueryParams {
    source: Option<String>,
    level: Option<String>,
    q: Option<String>,
    since: Option<u64>,
    until: Option<u64>,
    after: Option<u64>,
    limit: Option<usize>,
}

pub async fn serve_local(state: Arc<AgentState>, bind: &str) -> Result<(), crate::AgentError> {
    let listener = TcpListener::bind(bind)
        .await
        .map_err(|err| crate::AgentError::Message(err.to_string()))?;
    loop {
        let (stream, _) = listener
            .accept()
            .await
            .map_err(|err| crate::AgentError::Message(err.to_string()))?;
        let state = Arc::clone(&state);
        tokio::spawn(async move {
            let _ = handle_client(stream, state).await;
        });
    }
}

async fn handle_client(mut stream: TcpStream, state: Arc<AgentState>) -> std::io::Result<()> {
    let mut buf = vec![0_u8; 8192];
    let n = stream.read(&mut buf).await?;
    if n == 0 {
        return Ok(());
    }
    let request = String::from_utf8_lossy(&buf[..n]);
    let mut lines = request.lines();
    let start = lines.next().unwrap_or("");
    let mut parts = start.split_whitespace();
    let method = parts.next().unwrap_or("GET");
    let target = parts.next().unwrap_or("/");
    if method != "GET" {
        write_response(
            &mut stream,
            405,
            "application/json",
            r#"{"error":"method"}"#,
        )
        .await?;
        return Ok(());
    }
    let (path, query) = split_target(target);
    match path {
        "/health" => {
            let metrics = state.latest_metrics();
            let (ok, message) = health_ok(&metrics);
            let beat = heartbeat_from_metrics(&metrics, ok, message);
            write_json(&mut stream, 200, &beat).await?;
        }
        "/metrics" => {
            write_json(&mut stream, 200, &state.latest_metrics()).await?;
        }
        "/logs" => {
            let params = parse_log_query(query);
            let lines = state.logs.query(&params);
            write_json(&mut stream, 200, &json!({ "lines": lines })).await?;
        }
        "/logs/live" => {
            stream_logs(&mut stream, state.logs.clone(), query).await?;
        }
        _ => {
            write_response(
                &mut stream,
                404,
                "application/json",
                r#"{"error":"not found"}"#,
            )
            .await?;
        }
    }
    Ok(())
}

async fn stream_logs(stream: &mut TcpStream, logs: LogStore, query: &str) -> std::io::Result<()> {
    let params = parse_log_query(query);
    let mut after = params.after_seq.unwrap_or_else(|| logs.latest_seq());
    let header = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n";
    stream.write_all(header.as_bytes()).await?;
    for _ in 0..30 {
        let lines = logs.since(after);
        for line in lines {
            after = line.seq;
            let payload = serde_json::to_string(&line).unwrap_or_else(|_| "{}".to_string());
            stream
                .write_all(format!("data: {payload}\n\n").as_bytes())
                .await?;
        }
        stream.flush().await?;
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    }
    Ok(())
}

fn split_target(target: &str) -> (&str, &str) {
    match target.split_once('?') {
        Some((path, query)) => (path, query),
        None => (target, ""),
    }
}

fn parse_log_query(query: &str) -> LogQuery {
    let mut params = LogQueryParams {
        source: None,
        level: None,
        q: None,
        since: None,
        until: None,
        after: None,
        limit: None,
    };
    for pair in query.split('&').filter(|item| !item.is_empty()) {
        let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
        let value = urlencoding_decode(value);
        match key {
            "source" => params.source = Some(value),
            "level" => params.level = Some(value),
            "q" => params.q = Some(value),
            "since" => params.since = value.parse().ok(),
            "until" => params.until = value.parse().ok(),
            "after" => params.after = value.parse().ok(),
            "limit" => params.limit = value.parse().ok(),
            _ => {}
        }
    }
    LogQuery {
        source: params.source,
        level: params.level,
        contains: params.q,
        since_unix_ms: params.since,
        until_unix_ms: params.until,
        after_seq: params.after,
        limit: params.limit.unwrap_or(200),
    }
}

fn urlencoding_decode(value: &str) -> String {
    let mut out = String::new();
    let bytes = value.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len() => {
                let hex = &value[i + 1..i + 3];
                if let Ok(parsed) = u8::from_str_radix(hex, 16) {
                    out.push(parsed as char);
                    i += 3;
                } else {
                    out.push('%');
                    i += 1;
                }
            }
            other => {
                out.push(other as char);
                i += 1;
            }
        }
    }
    out
}

async fn write_json<T: serde::Serialize>(
    stream: &mut TcpStream,
    status: u16,
    body: &T,
) -> std::io::Result<()> {
    let payload = serde_json::to_string(body).unwrap_or_else(|_| "{}".to_string());
    write_response(stream, status, "application/json", &payload).await
}

async fn write_response(
    stream: &mut TcpStream,
    status: u16,
    content_type: &str,
    body: &str,
) -> std::io::Result<()> {
    let reason = match status {
        200 => "OK",
        404 => "Not Found",
        405 => "Method Not Allowed",
        _ => "Error",
    };
    let response = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(response.as_bytes()).await
}

pub async fn refresh_metrics_loop(state: Arc<AgentState>, mut shutdown: watch::Receiver<bool>) {
    let mut previous: Option<CpuTimes> = None;
    loop {
        let (metrics, times) = collect_metrics(previous);
        previous = Some(times);
        state.set_metrics(metrics);
        tokio::select! {
            _ = shutdown.changed() => {
                if *shutdown.borrow() {
                    break;
                }
            }
            _ = tokio::time::sleep(std::time::Duration::from_secs(2)) => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::logs::LogStore;
    use crate::metrics::{collect_metrics, DeviceMetrics};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpStream;

    #[tokio::test]
    async fn local_http_serves_health_metrics_and_logs() {
        let (metrics, _) = collect_metrics(None);
        let state = Arc::new(AgentState::new(metrics, LogStore::default()));
        state.logs.push("agent", "ready");
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let serve_state = Arc::clone(&state);
        tokio::spawn(async move {
            loop {
                let (stream, _) = listener.accept().await.unwrap();
                let state = Arc::clone(&serve_state);
                tokio::spawn(async move {
                    let _ = handle_client(stream, state).await;
                });
            }
        });

        let health = http_get(addr, "/health").await;
        assert!(health.contains("\"ok\":"));
        let metrics_body = http_get(addr, "/metrics").await;
        assert!(metrics_body.contains("cpu"));
        let logs = http_get(addr, "/logs?q=ready").await;
        assert!(logs.contains("ready"));
        let _: DeviceMetrics =
            serde_json::from_str(metrics_body.split("\r\n\r\n").nth(1).unwrap()).unwrap();
    }

    async fn http_get(addr: std::net::SocketAddr, path: &str) -> String {
        let mut stream = TcpStream::connect(addr).await.unwrap();
        stream
            .write_all(format!("GET {path} HTTP/1.1\r\nHost: localhost\r\n\r\n").as_bytes())
            .await
            .unwrap();
        let mut buf = vec![0_u8; 16384];
        let n = stream.read(&mut buf).await.unwrap();
        String::from_utf8_lossy(&buf[..n]).to_string()
    }
}
