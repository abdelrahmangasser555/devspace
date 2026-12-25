use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::fs::{self, File};
use std::io::{BufRead, BufReader, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use crate::metrics::now_unix_ms;

const DEFAULT_CAPACITY: usize = 5_000;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LogLine {
    pub seq: u64,
    pub source: String,
    pub level: String,
    pub message: String,
    pub logged_at_unix_ms: u64,
}

#[derive(Debug, Clone, Default)]
pub struct LogQuery {
    pub source: Option<String>,
    pub level: Option<String>,
    pub contains: Option<String>,
    pub since_unix_ms: Option<u64>,
    pub until_unix_ms: Option<u64>,
    pub after_seq: Option<u64>,
    pub limit: usize,
}

#[derive(Debug, Clone)]
pub struct LogStore {
    inner: Arc<Mutex<LogStoreInner>>,
}

#[derive(Debug)]
struct LogStoreInner {
    next_seq: u64,
    lines: VecDeque<LogLine>,
    capacity: usize,
}

impl Default for LogStore {
    fn default() -> Self {
        Self::with_capacity(DEFAULT_CAPACITY)
    }
}

impl LogStore {
    pub fn with_capacity(capacity: usize) -> Self {
        Self {
            inner: Arc::new(Mutex::new(LogStoreInner {
                next_seq: 1,
                lines: VecDeque::new(),
                capacity: capacity.max(1),
            })),
        }
    }

    pub fn push(&self, source: impl Into<String>, message: impl Into<String>) -> LogLine {
        let message = message.into();
        let line = {
            let mut inner = self.inner.lock().expect("log store");
            let seq = inner.next_seq;
            inner.next_seq += 1;
            let line = LogLine {
                seq,
                source: source.into(),
                level: infer_level(&message),
                message,
                logged_at_unix_ms: now_unix_ms(),
            };
            inner.lines.push_back(line.clone());
            while inner.lines.len() > inner.capacity {
                inner.lines.pop_front();
            }
            line
        };
        line
    }

    pub fn query(&self, query: &LogQuery) -> Vec<LogLine> {
        let inner = self.inner.lock().expect("log store");
        let limit = if query.limit == 0 { 200 } else { query.limit };
        inner
            .lines
            .iter()
            .filter(|line| matches_query(line, query))
            .rev()
            .take(limit)
            .cloned()
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect()
    }

    pub fn since(&self, after_seq: u64) -> Vec<LogLine> {
        let inner = self.inner.lock().expect("log store");
        inner
            .lines
            .iter()
            .filter(|line| line.seq > after_seq)
            .cloned()
            .collect()
    }

    pub fn latest_seq(&self) -> u64 {
        let inner = self.inner.lock().expect("log store");
        inner.next_seq.saturating_sub(1)
    }
}

pub fn infer_level(message: &str) -> String {
    let lower = message.to_ascii_lowercase();
    if lower.contains("error") || lower.contains("fatal") || lower.contains("panic") {
        "error".to_string()
    } else if lower.contains("warn") {
        "warn".to_string()
    } else if lower.contains("debug") {
        "debug".to_string()
    } else {
        "info".to_string()
    }
}

fn matches_query(line: &LogLine, query: &LogQuery) -> bool {
    if let Some(source) = &query.source {
        if &line.source != source {
            return false;
        }
    }
    if let Some(level) = &query.level {
        if &line.level != level {
            return false;
        }
    }
    if let Some(contains) = &query.contains {
        if !line
            .message
            .to_ascii_lowercase()
            .contains(&contains.to_ascii_lowercase())
        {
            return false;
        }
    }
    if let Some(since) = query.since_unix_ms {
        if line.logged_at_unix_ms < since {
            return false;
        }
    }
    if let Some(until) = query.until_unix_ms {
        if line.logged_at_unix_ms > until {
            return false;
        }
    }
    if let Some(after) = query.after_seq {
        if line.seq <= after {
            return false;
        }
    }
    true
}

pub fn default_log_paths() -> Vec<PathBuf> {
    let mut paths = Vec::new();
    if let Ok(extra) = std::env::var("DEVSPACE_LOG_PATHS") {
        for part in extra.split(':').filter(|item| !item.is_empty()) {
            paths.push(PathBuf::from(part));
        }
    }
    for candidate in [
        "/var/log/syslog",
        "/var/log/messages",
        "/var/log/devspace/node-agent.log",
    ] {
        let path = PathBuf::from(candidate);
        if path.exists() && !paths.contains(&path) {
            paths.push(path);
        }
    }
    paths
}

pub fn read_existing_tail(path: &Path, store: &LogStore, max_lines: usize) {
    let Ok(file) = File::open(path) else {
        return;
    };
    let reader = BufReader::new(file);
    let source = path.display().to_string();
    let mut lines: Vec<String> = reader.lines().map_while(Result::ok).collect();
    if lines.len() > max_lines {
        lines = lines.split_off(lines.len() - max_lines);
    }
    for line in lines {
        if !line.trim().is_empty() {
            store.push(source.clone(), line);
        }
    }
}

pub struct FileTail {
    path: PathBuf,
    offset: u64,
}

impl FileTail {
    pub fn open(path: PathBuf) -> Self {
        let offset = fs::metadata(&path).map(|meta| meta.len()).unwrap_or(0);
        Self { path, offset }
    }

    pub fn poll(&mut self, store: &LogStore) -> usize {
        let Ok(mut file) = File::open(&self.path) else {
            return 0;
        };
        let len = file.metadata().map(|meta| meta.len()).unwrap_or(0);
        if len < self.offset {
            self.offset = 0;
        }
        if file.seek(SeekFrom::Start(self.offset)).is_err() {
            return 0;
        }
        let mut reader = BufReader::new(file);
        let source = self.path.display().to_string();
        let mut added = 0;
        let mut buf = String::new();
        loop {
            buf.clear();
            match reader.read_line(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    self.offset += n as u64;
                    let message = buf.trim_end_matches(['\n', '\r']).to_string();
                    if !message.is_empty() {
                        store.push(source.clone(), message);
                        added += 1;
                    }
                }
                Err(_) => break,
            }
        }
        added
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn query_filters_and_live_tail_follow_new_lines() {
        let store = LogStore::with_capacity(10);
        store.push("syslog", "boot complete");
        store.push("syslog", "disk warning: low space");
        store.push("agent", "heartbeat error");
        let warnings = store.query(&LogQuery {
            level: Some("warn".into()),
            limit: 10,
            ..LogQuery::default()
        });
        assert_eq!(warnings.len(), 1);
        let errors = store.query(&LogQuery {
            contains: Some("error".into()),
            limit: 10,
            ..LogQuery::default()
        });
        assert_eq!(errors.len(), 1);
        assert_eq!(store.since(1).len(), 2);
    }

    #[test]
    fn file_tail_reads_appended_lines() {
        let dir = std::env::temp_dir().join(format!("devspace-logs-{}", now_unix_ms()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("node.log");
        fs::write(&path, "first\n").unwrap();
        let store = LogStore::default();
        read_existing_tail(&path, &store, 10);
        let mut tail = FileTail::open(path.clone());
        let mut file = fs::OpenOptions::new().append(true).open(&path).unwrap();
        writeln!(file, "second error").unwrap();
        file.flush().unwrap();
        assert_eq!(tail.poll(&store), 1);
        let found = store.query(&LogQuery {
            contains: Some("second".into()),
            limit: 10,
            ..LogQuery::default()
        });
        assert_eq!(found.len(), 1);
        let _ = fs::remove_dir_all(dir);
    }
}
