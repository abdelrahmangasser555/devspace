use crate::plan::{install_steps, InstallPlan};
use crate::progress::{ProgressEvent, ProgressSink, StepStatus};
use crate::ssh::{Host, RemoteExec};
use crate::InstallerError;

const K3S_CONFIG: &str = include_str!("../../../deploy/cluster/k3s/config.yaml");
const CONTAINERD_KATA_TMPL: &str =
    include_str!("../../../deploy/cluster/k3s/containerd-kata.toml.tmpl");

pub struct InstallOptions {
    pub dry_run: bool,
}

pub fn install_cluster<E: RemoteExec, P: ProgressSink>(
    plan: &InstallPlan,
    hosts: &[Host],
    exec: &mut E,
    progress: &mut P,
    options: &InstallOptions,
) -> Result<(), InstallerError> {
    let host_count = hosts.len();
    for (index, host) in hosts.iter().enumerate() {
        for step in install_steps() {
            run_step(
                plan,
                StepTarget {
                    host,
                    host_index: index + 1,
                    host_count,
                    step,
                },
                exec,
                progress,
                options,
            )?;
        }
    }
    Ok(())
}

fn emit<P: ProgressSink>(
    progress: &mut P,
    host: &Host,
    host_index: usize,
    host_count: usize,
    step: &str,
    status: StepStatus,
    detail: impl Into<String>,
) {
    progress.emit(ProgressEvent {
        host: host.name.clone(),
        host_index,
        host_count,
        step: step.to_string(),
        status,
        detail: detail.into(),
    });
}

struct StepTarget<'a> {
    host: &'a Host,
    host_index: usize,
    host_count: usize,
    step: &'a str,
}

fn run_step<E: RemoteExec, P: ProgressSink>(
    plan: &InstallPlan,
    target: StepTarget<'_>,
    exec: &mut E,
    progress: &mut P,
    options: &InstallOptions,
) -> Result<(), InstallerError> {
    let StepTarget {
        host,
        host_index,
        host_count,
        step,
    } = target;
    emit(
        progress,
        host,
        host_index,
        host_count,
        step,
        StepStatus::Start,
        "starting",
    );
    let (check, apply) = commands_for(plan, step);
    if options.dry_run {
        emit(
            progress,
            host,
            host_index,
            host_count,
            step,
            StepStatus::DryRun,
            format!("would check `{check}` then `{apply}`"),
        );
        return Ok(());
    }
    let checked = exec.run(host, &check)?;
    if checked.ok() && already_done(step, &checked.stdout) {
        emit(
            progress,
            host,
            host_index,
            host_count,
            step,
            StepStatus::Skip,
            "already installed",
        );
        return Ok(());
    }
    let applied = exec.run(host, &apply)?;
    if !applied.ok() {
        emit(
            progress,
            host,
            host_index,
            host_count,
            step,
            StepStatus::Error,
            applied.stderr.clone(),
        );
        return Err(InstallerError::Message(format!(
            "{} on {} failed: {}",
            step, host.name, applied.stderr
        )));
    }
    emit(
        progress,
        host,
        host_index,
        host_count,
        step,
        StepStatus::Done,
        "installed",
    );
    Ok(())
}

fn already_done(step: &str, stdout: &str) -> bool {
    let text = stdout.to_ascii_lowercase();
    match step {
        "probe" => text.contains("linux"),
        "k3s" => text.contains("k3s") && (text.contains("ready") || text.contains("running")),
        "kata" => text.contains("kata-ready"),
        "longhorn-prereqs" => text.contains("iscsi") && text.contains("nfs"),
        "longhorn" => text.contains("longhorn"),
        "images" => text.contains("present"),
        "node-agent" => text.contains("devspace-node-agent"),
        _ => false,
    }
}

fn shell_single_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\"'\"'"))
}

fn merge_k3s_config_script() -> String {
    let desired = serde_json::to_string(K3S_CONFIG).unwrap_or_else(|_| "\"\"".into());
    format!(
        r#"sudo python3 - <<'PY'
from pathlib import Path
path = Path("/etc/rancher/k3s/config.yaml")
desired = {desired}
text = path.read_text() if path.exists() else ""
lines = text.splitlines()
out = []
skip_runtime = False
seen_mode = False
seen_label_key = False
seen_label_value = False
for line in lines:
    stripped = line.strip()
    if stripped.startswith("runtime-classes:"):
        skip_runtime = True
        continue
    if skip_runtime:
        if line.startswith(" ") or line.startswith("\t") or stripped == "":
            continue
        skip_runtime = False
    if stripped.startswith("write-kubeconfig-mode:"):
        out.append('write-kubeconfig-mode: "600"')
        seen_mode = True
        continue
    if stripped.startswith("node-label:"):
        seen_label_key = True
    if "devspace.io/runtime=kata" in stripped:
        seen_label_value = True
    out.append(line)
if not seen_mode:
    out.append('write-kubeconfig-mode: "600"')
if not seen_label_value:
    if not seen_label_key:
        out.append("node-label:")
    out.append('  - "devspace.io/runtime=kata"')
path.parent.mkdir(parents=True, exist_ok=True)
path.write_text(("\n".join(out).strip() + "\n") if out else desired)
PY"#
    )
}

fn kata_install_script(version: &str) -> String {
    format!(
        r#"set -euo pipefail
KATA_VERSION={version}
case "$(uname -m)" in
  x86_64) ARCH=amd64 ;;
  aarch64) ARCH=arm64 ;;
  s390x) ARCH=s390x ;;
  ppc64le) ARCH=ppc64le ;;
  *) echo "unsupported architecture: $(uname -m)" >&2; exit 1 ;;
esac
if ! command -v zstd >/dev/null 2>&1; then
  if command -v apt-get >/dev/null 2>&1; then
    sudo apt-get update
    sudo apt-get install -y zstd
  else
    echo "zstd is required to extract the Kata release tarball" >&2
    exit 1
  fi
fi
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
curl -fsSL -o "$TMP/kata-static.tar.zst" \
  "https://github.com/kata-containers/kata-containers/releases/download/${{KATA_VERSION}}/kata-static-${{KATA_VERSION}}-${{ARCH}}.tar.zst"
sudo tar --zstd -xf "$TMP/kata-static.tar.zst" -C /
test -d /opt/kata
CONF=/opt/kata/share/defaults/kata-containers/configuration.toml
if [ ! -e "$CONF" ]; then
  for cand in configuration-qemu.toml configuration-qemu-runtime-rs.toml; do
    if [ -f "/opt/kata/share/defaults/kata-containers/$cand" ]; then
      sudo ln -sfn "$cand" "$CONF"
      break
    fi
  done
fi
test -e "$CONF"
SHIM=""
for cand in /opt/kata/bin/containerd-shim-kata-v2 /opt/kata/runtime-rs/bin/containerd-shim-kata-v2; do
  if [ -x "$cand" ]; then
    SHIM=$cand
    break
  fi
done
test -n "$SHIM"
sudo ln -sfn "$SHIM" /usr/local/bin/containerd-shim-kata-v2
if [ -x /opt/kata/bin/kata-runtime ]; then
  sudo ln -sfn /opt/kata/bin/kata-runtime /usr/local/bin/kata-runtime
fi
sudo mkdir -p /etc/rancher/k3s /var/lib/rancher/k3s/agent/etc/containerd
{merge}
sudo tee /var/lib/rancher/k3s/agent/etc/containerd/config.toml.tmpl >/dev/null <<'EOF'
{tmpl}
EOF
sudo systemctl restart k3s
"#,
        version = shell_single_quote(version),
        merge = merge_k3s_config_script(),
        tmpl = CONTAINERD_KATA_TMPL.trim_end(),
    )
}

fn image_check_script(images: &[String]) -> String {
    if images.is_empty() {
        return "echo present".into();
    }
    let checks = images
        .iter()
        .map(|image| {
            format!(
                "sudo k3s ctr images ls -q | grep -F -- {} >/dev/null",
                shell_single_quote(image)
            )
        })
        .collect::<Vec<_>>()
        .join(" && ");
    format!("{checks} && echo present")
}

fn image_pull_script(images: &[String]) -> String {
    if images.is_empty() {
        return "echo present".into();
    }
    images
        .iter()
        .map(|image| {
            let quoted = shell_single_quote(image);
            format!(
                "if ! sudo k3s ctr images ls -q | grep -F -- {quoted} >/dev/null; then sudo k3s ctr images pull {quoted}; fi"
            )
        })
        .collect::<Vec<_>>()
        .join(" && ")
}

fn commands_for(plan: &InstallPlan, step: &str) -> (String, String) {
    match step {
        "probe" => (
            "uname -s".into(),
            "uname -s && test -r /etc/os-release".into(),
        ),
        "k3s" => (
            "systemctl is-active k3s && k3s kubectl get nodes --no-headers".into(),
            format!(
                "sudo mkdir -p /etc/rancher/k3s && {merge} && curl -sfL https://get.k3s.io | INSTALL_K3S_CHANNEL={channel} sh -s - --write-kubeconfig-mode 600",
                merge = merge_k3s_config_script(),
                channel = plan.k3s_channel
            ),
        ),
        "kata" => (
            "test -d /opt/kata && test -e /opt/kata/share/defaults/kata-containers/configuration.toml && grep -q 'io.containerd.kata.v2' /var/lib/rancher/k3s/agent/etc/containerd/config.toml.tmpl && grep -q 'devspace.io/runtime=kata' /etc/rancher/k3s/config.yaml && echo kata-ready".into(),
            format!("bash -lc {}", shell_single_quote(&kata_install_script(&plan.kata_version))),
        ),
        "longhorn-prereqs" => (
            "dpkg -s open-iscsi nfs-common 2>/dev/null | grep -E 'Package:|Status:'".into(),
            "sudo apt-get update && sudo apt-get install -y open-iscsi nfs-common && sudo systemctl enable --now iscsid".into(),
        ),
        "longhorn" => (
            "k3s kubectl get ns longhorn-system --no-headers".into(),
            format!(
                "k3s kubectl apply -f https://raw.githubusercontent.com/longhorn/longhorn/{}/deploy/longhorn.yaml",
                plan.longhorn_version
            ),
        ),
        "images" => (image_check_script(&plan.images), image_pull_script(&plan.images)),
        "node-agent" => (
            "systemctl is-active devspace-node-agent && echo devspace-node-agent".into(),
            "sudo install -d /usr/local/bin /etc/devspace && echo 'node agent unit is applied by the operator after the binary is copied' && sudo tee /etc/systemd/system/devspace-node-agent.service >/dev/null <<'EOF'\n[Unit]\nDescription=DevSpace node agent\nAfter=network-online.target\n[Service]\nExecStart=/usr/local/bin/devspace-node-agent\nRestart=always\nEnvironmentFile=-/etc/devspace/node-agent.env\n[Install]\nWantedBy=multi-user.target\nEOF\nsudo systemctl daemon-reload && sudo systemctl enable devspace-node-agent".into(),
        ),
        _ => ("true".into(), "true".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plan::{default_images, InstallPlan};
    use crate::progress::CollectingProgress;
    use crate::ssh::{CommandOutput, Host, MockSsh};

    fn host(name: &str) -> Host {
        Host {
            name: name.into(),
            address: "10.0.0.11".into(),
            user: "ubuntu".into(),
            port: 22,
            identity_file: None,
        }
    }

    #[test]
    fn dry_run_reports_every_step_without_ssh() {
        let hosts = vec![host("pc-1"), host("pc-2")];
        let plan = InstallPlan::from_hosts(hosts.clone(), default_images());
        let mut ssh = MockSsh::new();
        let mut progress = CollectingProgress::default();
        install_cluster(
            &plan,
            &hosts,
            &mut ssh,
            &mut progress,
            &InstallOptions { dry_run: true },
        )
        .unwrap();
        assert!(ssh.commands.is_empty());
        assert!(progress
            .events
            .iter()
            .any(|event| event.step == "k3s" && event.status == StepStatus::DryRun));
        assert!(progress
            .events
            .iter()
            .any(|event| event.step == "kata" && event.host == "pc-2"));
        assert!(progress.events.iter().any(|event| event.step == "longhorn"));
        assert!(!progress
            .events
            .iter()
            .any(|event| event.step.contains("buildkit")));
        let kata = progress
            .events
            .iter()
            .find(|event| event.step == "kata" && event.status == StepStatus::DryRun)
            .unwrap();
        assert!(kata.detail.contains("kata-static"));
        assert!(kata.detail.contains("/opt/kata"));
        assert!(kata.detail.contains("config.toml.tmpl"));
        assert!(kata.detail.contains("devspace.io/runtime=kata"));
        assert!(!kata.detail.contains("apt-get install -y kata-containers"));
        assert!(!kata.detail.contains("|| true"));
        let k3s = progress
            .events
            .iter()
            .find(|event| event.step == "k3s" && event.status == StepStatus::DryRun)
            .unwrap();
        assert!(k3s.detail.contains("--write-kubeconfig-mode 600"));
        let images = progress
            .events
            .iter()
            .find(|event| event.step == "images" && event.status == StepStatus::DryRun)
            .unwrap();
        for image in default_images() {
            assert!(images.detail.contains(&image));
        }
        assert!(!images.detail.contains("grep -q ."));
    }

    #[test]
    fn second_run_skips_steps_that_are_already_installed() {
        let hosts = vec![host("pc-1")];
        let plan = InstallPlan::from_hosts(hosts.clone(), default_images());
        let mut ssh = MockSsh::new();
        ssh.reply("uname -s", CommandOutput::success("Linux\n"));
        ssh.reply(
            "systemctl is-active k3s",
            CommandOutput::success("active\nk3s-pc-1 Ready"),
        );
        ssh.reply("kata-ready", CommandOutput::success("kata-ready\n"));
        ssh.reply(
            "open-iscsi",
            CommandOutput::success("Package: open-iscsi\nPackage: nfs-common\n"),
        );
        ssh.reply(
            "longhorn-system",
            CommandOutput::success("longhorn-system Active"),
        );
        ssh.reply("k3s ctr images", CommandOutput::success("present"));
        ssh.reply(
            "devspace-node-agent",
            CommandOutput::success("active\ndevspace-node-agent"),
        );
        let mut progress = CollectingProgress::default();
        install_cluster(
            &plan,
            &hosts,
            &mut ssh,
            &mut progress,
            &InstallOptions { dry_run: false },
        )
        .unwrap();
        assert!(
            progress
                .events
                .iter()
                .filter(|event| event.status == StepStatus::Skip)
                .count()
                >= 6
        );
        assert!(!ssh
            .commands
            .iter()
            .any(|(_, command)| command.contains("get.k3s.io")));
        assert!(!ssh
            .commands
            .iter()
            .any(|(_, command)| command.contains("kata-static")));
    }

    #[test]
    fn first_run_applies_missing_stack() {
        let hosts = vec![host("pc-1")];
        let plan = InstallPlan::from_hosts(hosts.clone(), default_images());
        let mut ssh = MockSsh::new();
        ssh.reply("uname -s", CommandOutput::success("Linux\n"));
        ssh.reply(
            "systemctl is-active k3s",
            CommandOutput {
                status: 3,
                stdout: "inactive".into(),
                stderr: String::new(),
            },
        );
        let mut progress = CollectingProgress::default();
        install_cluster(
            &plan,
            &hosts,
            &mut ssh,
            &mut progress,
            &InstallOptions { dry_run: false },
        )
        .unwrap();
        assert!(ssh
            .commands
            .iter()
            .any(|(_, command)| command.contains("get.k3s.io")));
        assert!(ssh.commands.iter().any(|(_, command)| {
            command.contains("kata-static")
                && command.contains("/opt/kata")
                && command.contains("config.toml.tmpl")
                && command.contains("{{ template \"base\" . }}")
                && !command.contains("apt-get install -y kata-containers")
        }));
        assert!(progress
            .events
            .iter()
            .any(|event| event.step == "k3s" && event.status == StepStatus::Done));
    }

    #[test]
    fn kata_install_failure_stops_the_run() {
        let hosts = vec![host("pc-1")];
        let plan = InstallPlan::from_hosts(hosts.clone(), default_images());
        let mut ssh = MockSsh::new();
        ssh.reply("uname -s", CommandOutput::success("Linux\n"));
        ssh.reply(
            "systemctl is-active k3s",
            CommandOutput::success("active\nk3s-pc-1 Ready"),
        );
        ssh.reply(
            "kata-ready",
            CommandOutput {
                status: 1,
                stdout: String::new(),
                stderr: "missing".into(),
            },
        );
        ssh.reply(
            "kata-static",
            CommandOutput {
                status: 1,
                stdout: String::new(),
                stderr: "download failed".into(),
            },
        );
        let mut progress = CollectingProgress::default();
        let err = install_cluster(
            &plan,
            &hosts,
            &mut ssh,
            &mut progress,
            &InstallOptions { dry_run: false },
        )
        .unwrap_err();
        assert!(err.to_string().contains("kata"));
        assert!(progress
            .events
            .iter()
            .any(|event| event.step == "kata" && event.status == StepStatus::Error));
    }

    #[test]
    fn image_check_requires_every_workload_image() {
        let plan = InstallPlan::from_hosts(vec![host("pc-1")], default_images());
        let (check, apply) = commands_for(&plan, "images");
        for image in default_images() {
            assert!(check.contains(&image));
            assert!(apply.contains(&image));
        }
        assert!(!check.contains("grep -q ."));
        assert!(apply.contains("images pull"));
    }
}
