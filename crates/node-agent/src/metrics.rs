use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CpuMetrics {
    pub usage_percent: f64,
    pub cores: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MemoryMetrics {
    pub total_bytes: u64,
    pub used_bytes: u64,
    pub available_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DiskMetrics {
    pub mount: String,
    pub total_bytes: u64,
    pub used_bytes: u64,
    pub available_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct GpuMetrics {
    pub name: String,
    pub usage_percent: Option<f64>,
    pub memory_used_bytes: Option<u64>,
    pub memory_total_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct NetworkInterfaceMetrics {
    pub name: String,
    pub rx_bytes: u64,
    pub tx_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DeviceMetrics {
    pub collected_at_unix_ms: u64,
    pub hostname: String,
    pub cpu: CpuMetrics,
    pub memory: MemoryMetrics,
    pub disks: Vec<DiskMetrics>,
    pub gpus: Vec<GpuMetrics>,
    pub network: Vec<NetworkInterfaceMetrics>,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct CpuTimes {
    pub idle: u64,
    pub total: u64,
}

pub fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

pub fn hostname() -> String {
    fs::read_to_string("/etc/hostname")
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .or_else(|| std::env::var("HOSTNAME").ok())
        .unwrap_or_else(|| "unknown".to_string())
}

pub fn parse_cpu_times(stat: &str) -> Option<CpuTimes> {
    let line = stat.lines().find(|line| line.starts_with("cpu "))?;
    let values: Vec<u64> = line
        .split_whitespace()
        .skip(1)
        .filter_map(|part| part.parse().ok())
        .collect();
    if values.len() < 4 {
        return None;
    }
    let idle = values[3] + values.get(4).copied().unwrap_or(0);
    let total = values.iter().sum();
    Some(CpuTimes { idle, total })
}

pub fn cpu_usage_percent(previous: CpuTimes, current: CpuTimes) -> f64 {
    let total_delta = current.total.saturating_sub(previous.total);
    let idle_delta = current.idle.saturating_sub(previous.idle);
    if total_delta == 0 {
        return 0.0;
    }
    let busy = total_delta.saturating_sub(idle_delta) as f64;
    ((busy / total_delta as f64) * 1000.0).round() / 10.0
}

pub fn cpu_cores(stat: &str) -> usize {
    stat.lines()
        .filter(|line| {
            line.starts_with("cpu")
                && line
                    .as_bytes()
                    .get(3)
                    .is_some_and(|byte| byte.is_ascii_digit())
        })
        .count()
        .max(1)
}

pub fn parse_meminfo(meminfo: &str) -> MemoryMetrics {
    let mut total_kb = 0_u64;
    let mut available_kb = 0_u64;
    let mut free_kb = 0_u64;
    for line in meminfo.lines() {
        let mut parts = line.split_whitespace();
        let key = parts.next().unwrap_or("");
        let value = parts
            .next()
            .and_then(|item| item.parse::<u64>().ok())
            .unwrap_or(0);
        match key {
            "MemTotal:" => total_kb = value,
            "MemAvailable:" => available_kb = value,
            "MemFree:" => free_kb = value,
            _ => {}
        }
    }
    if available_kb == 0 {
        available_kb = free_kb;
    }
    let total_bytes = total_kb.saturating_mul(1024);
    let available_bytes = available_kb.saturating_mul(1024);
    MemoryMetrics {
        total_bytes,
        used_bytes: total_bytes.saturating_sub(available_bytes),
        available_bytes,
    }
}

pub fn parse_disk_df(df_output: &str) -> Vec<DiskMetrics> {
    let mut disks = Vec::new();
    for line in df_output.lines().skip(1) {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() < 6 {
            continue;
        }
        let mount = parts[5..].join(" ");
        if !(mount == "/" || mount.starts_with("/var") || mount.starts_with("/home")) {
            continue;
        }
        let total_bytes = parts[1].parse::<u64>().unwrap_or(0);
        let used_bytes = parts[2].parse::<u64>().unwrap_or(0);
        let available_bytes = parts[3].parse::<u64>().unwrap_or(0);
        disks.push(DiskMetrics {
            mount,
            total_bytes,
            used_bytes,
            available_bytes,
        });
    }
    disks
}

pub fn parse_network_dev(netdev: &str) -> Vec<NetworkInterfaceMetrics> {
    let mut interfaces = Vec::new();
    for line in netdev.lines().skip(2) {
        let Some((name, rest)) = line.split_once(':') else {
            continue;
        };
        let name = name.trim();
        if name.is_empty() || name == "lo" {
            continue;
        }
        let values: Vec<u64> = rest
            .split_whitespace()
            .filter_map(|part| part.parse().ok())
            .collect();
        if values.len() < 9 {
            continue;
        }
        interfaces.push(NetworkInterfaceMetrics {
            name: name.to_string(),
            rx_bytes: values[0],
            tx_bytes: values[8],
        });
    }
    interfaces
}

pub fn parse_nvidia_smi(output: &str) -> Vec<GpuMetrics> {
    output
        .lines()
        .filter(|line| !line.trim().is_empty())
        .filter_map(|line| {
            let parts: Vec<&str> = line.split(',').map(str::trim).collect();
            if parts.len() < 4 {
                return None;
            }
            Some(GpuMetrics {
                name: parts[0].to_string(),
                usage_percent: parts[1].parse().ok(),
                memory_used_bytes: parts[2].parse::<u64>().ok().map(|mib| mib * 1024 * 1024),
                memory_total_bytes: parts[3].parse::<u64>().ok().map(|mib| mib * 1024 * 1024),
            })
        })
        .collect()
}

fn read_to_string(path: impl AsRef<Path>) -> String {
    fs::read_to_string(path).unwrap_or_default()
}

fn disk_snapshot() -> Vec<DiskMetrics> {
    let output = Command::new("df")
        .args(["-B1", "--output=source,size,used,avail,pcent,target"])
        .output();
    match output {
        Ok(result) if result.status.success() => {
            parse_disk_df(&String::from_utf8_lossy(&result.stdout))
        }
        _ => Vec::new(),
    }
}

fn gpu_snapshot() -> Vec<GpuMetrics> {
    let output = Command::new("nvidia-smi")
        .args([
            "--query-gpu=name,utilization.gpu,memory.used,memory.total",
            "--format=csv,noheader,nounits",
        ])
        .output();
    match output {
        Ok(result) if result.status.success() => {
            parse_nvidia_smi(&String::from_utf8_lossy(&result.stdout))
        }
        _ => Vec::new(),
    }
}

pub fn collect_metrics(previous_cpu: Option<CpuTimes>) -> (DeviceMetrics, CpuTimes) {
    let stat = read_to_string("/proc/stat");
    let current_cpu = parse_cpu_times(&stat).unwrap_or_default();
    let usage = previous_cpu
        .map(|previous| cpu_usage_percent(previous, current_cpu))
        .unwrap_or(0.0);
    let metrics = DeviceMetrics {
        collected_at_unix_ms: now_unix_ms(),
        hostname: hostname(),
        cpu: CpuMetrics {
            usage_percent: usage,
            cores: cpu_cores(&stat),
        },
        memory: parse_meminfo(&read_to_string("/proc/meminfo")),
        disks: disk_snapshot(),
        gpus: gpu_snapshot(),
        network: parse_network_dev(&read_to_string("/proc/net/dev")),
    };
    (metrics, current_cpu)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_cpu_times_and_usage() {
        let first = parse_cpu_times("cpu  100 0 50 850 0 0 0 0 0 0\ncpu0 50 0 25 425\n").unwrap();
        let second = parse_cpu_times("cpu  150 0 70 880 0 0 0 0 0 0\ncpu0 80 0 40 430\n").unwrap();
        assert_eq!(first.idle, 850);
        assert_eq!(cpu_cores("cpu  1 2 3 4\ncpu0 1 2 3 4\ncpu1 1 2 3 4\n"), 2);
        let usage = cpu_usage_percent(first, second);
        assert!(usage > 0.0 && usage <= 100.0);
    }

    #[test]
    fn parses_memory_disk_network_and_gpu() {
        let memory = parse_meminfo("MemTotal: 1000 kB\nMemFree: 100 kB\nMemAvailable: 400 kB\n");
        assert_eq!(memory.total_bytes, 1000 * 1024);
        assert_eq!(memory.available_bytes, 400 * 1024);
        assert_eq!(memory.used_bytes, 600 * 1024);

        let disks = parse_disk_df(
            "Filesystem 1B-blocks Used Available Use% Mounted\n/dev/sda1 1000 400 600 40% /\n/dev/sdb1 50 10 40 20% /mnt/data\n",
        );
        assert_eq!(disks.len(), 1);
        assert_eq!(disks[0].mount, "/");
        assert_eq!(disks[0].used_bytes, 400);

        let network = parse_network_dev(
            "Inter-|   Receive                                                |  Transmit\n face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed\n  eth0: 100 1 0 0 0 0 0 0 200 2 0 0 0 0 0 0\n    lo: 9 1 0 0 0 0 0 0 9 1 0 0 0 0 0 0\n",
        );
        assert_eq!(network.len(), 1);
        assert_eq!(network[0].name, "eth0");
        assert_eq!(network[0].rx_bytes, 100);
        assert_eq!(network[0].tx_bytes, 200);

        let gpus = parse_nvidia_smi("NVIDIA RTX 4090, 12, 1024, 24576\n");
        assert_eq!(gpus[0].name, "NVIDIA RTX 4090");
        assert_eq!(gpus[0].memory_total_bytes, Some(24576 * 1024 * 1024));
    }

    #[test]
    fn live_collect_reads_this_machine() {
        let (first, times) = collect_metrics(None);
        let (second, _) = collect_metrics(Some(times));
        assert!(!first.hostname.is_empty());
        assert!(first.memory.total_bytes > 0);
        assert!(second.cpu.cores >= 1);
        assert!(second.cpu.usage_percent >= 0.0);
    }
}
