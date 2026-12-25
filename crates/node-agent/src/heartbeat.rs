use serde::{Deserialize, Serialize};

use crate::metrics::{hostname, now_unix_ms, DeviceMetrics};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct NodeHeartbeat {
    pub hostname: String,
    pub ok: bool,
    pub collected_at_unix_ms: u64,
    pub cpu_percent: f64,
    pub memory_used_bytes: u64,
    pub memory_total_bytes: u64,
    pub disk_used_bytes: u64,
    pub disk_total_bytes: u64,
    pub gpu_count: usize,
    pub message: String,
}

pub fn heartbeat_from_metrics(
    metrics: &DeviceMetrics,
    ok: bool,
    message: impl Into<String>,
) -> NodeHeartbeat {
    let disk_used = metrics.disks.iter().map(|disk| disk.used_bytes).sum();
    let disk_total = metrics.disks.iter().map(|disk| disk.total_bytes).sum();
    NodeHeartbeat {
        hostname: if metrics.hostname.is_empty() {
            hostname()
        } else {
            metrics.hostname.clone()
        },
        ok,
        collected_at_unix_ms: now_unix_ms(),
        cpu_percent: metrics.cpu.usage_percent,
        memory_used_bytes: metrics.memory.used_bytes,
        memory_total_bytes: metrics.memory.total_bytes,
        disk_used_bytes: disk_used,
        disk_total_bytes: disk_total,
        gpu_count: metrics.gpus.len(),
        message: message.into(),
    }
}

pub fn health_ok(metrics: &DeviceMetrics) -> (bool, String) {
    if metrics.memory.total_bytes == 0 {
        return (false, "memory metrics unavailable".to_string());
    }
    let memory_ratio = metrics.memory.used_bytes as f64 / metrics.memory.total_bytes as f64;
    if memory_ratio >= 0.98 {
        return (false, "memory critically high".to_string());
    }
    for disk in &metrics.disks {
        if disk.total_bytes == 0 {
            continue;
        }
        let ratio = disk.used_bytes as f64 / disk.total_bytes as f64;
        if ratio >= 0.98 {
            return (false, format!("disk {} critically high", disk.mount));
        }
    }
    (true, "ok".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::metrics::{CpuMetrics, DiskMetrics, MemoryMetrics};

    fn sample(memory_used: u64, disk_used: u64) -> DeviceMetrics {
        DeviceMetrics {
            collected_at_unix_ms: 1,
            hostname: "pc-1".into(),
            cpu: CpuMetrics {
                usage_percent: 12.5,
                cores: 8,
            },
            memory: MemoryMetrics {
                total_bytes: 100,
                used_bytes: memory_used,
                available_bytes: 100 - memory_used,
            },
            disks: vec![DiskMetrics {
                mount: "/".into(),
                total_bytes: 100,
                used_bytes: disk_used,
                available_bytes: 100 - disk_used,
            }],
            gpus: vec![],
            network: vec![],
        }
    }

    #[test]
    fn heartbeat_summarises_metrics() {
        let metrics = sample(40, 20);
        let beat = heartbeat_from_metrics(&metrics, true, "ok");
        assert_eq!(beat.hostname, "pc-1");
        assert!(beat.ok);
        assert_eq!(beat.disk_used_bytes, 20);
        let (ok, _) = health_ok(&sample(99, 20));
        assert!(!ok);
    }
}
