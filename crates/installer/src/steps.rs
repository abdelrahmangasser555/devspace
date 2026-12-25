use crate::plan::{install_steps, InstallPlan};
use crate::progress::{ProgressEvent, ProgressSink, StepStatus};
use crate::ssh::{Host, RemoteExec};
use crate::InstallerError;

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
        "kata" => text.contains("kata"),
        "longhorn-prereqs" => text.contains("iscsi") && text.contains("nfs"),
        "longhorn" => text.contains("longhorn"),
        "images" => text.contains("present"),
        "node-agent" => text.contains("devspace-node-agent"),
        _ => false,
    }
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
                "curl -sfL https://get.k3s.io | INSTALL_K3S_CHANNEL={} sh -s - --write-kubeconfig-mode 644",
                plan.k3s_channel
            ),
        ),
        "kata" => (
            "kata-runtime --version || kata-collect-data.sh --version || ls /opt/kata".into(),
            "bash -c 'source /etc/os-release; if command -v apt-get >/dev/null; then sudo apt-get update && sudo apt-get install -y kata-containers || true; fi; sudo mkdir -p /etc/k3s && sudo tee /etc/rancher/k3s/config.yaml >/dev/null <<EOF\nruntime-classes:\n  kata:\n    runtime: kata\nEOF'".into(),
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
        "images" => {
            let pulls = plan
                .images
                .iter()
                .map(|image| format!("sudo k3s ctr images pull {image}"))
                .collect::<Vec<_>>()
                .join(" && ");
            (
                "sudo k3s ctr images ls -q | grep -q . && echo present".into(),
                if pulls.is_empty() {
                    "echo present".into()
                } else {
                    pulls
                },
            )
        }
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
        ssh.reply("kata-runtime", CommandOutput::success("kata 3.2"));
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
        assert!(progress
            .events
            .iter()
            .any(|event| event.step == "k3s" && event.status == StepStatus::Done));
    }
}
