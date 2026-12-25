# Decisions — installer

- SSH uses the system `ssh` client in batch mode. Tests use `MockSsh` and never need a real PC.
- Dry-run does not call SSH.
- Progress events name the host, the step, and whether the step started, skipped, finished, or was only planned.
- Longhorn V1 is installed from the upstream `v1.7.2` manifest. Replica count and RWO live in `deploy/cluster`.
- Kata is installed from the official `kata-static` release tarball into `/opt/kata`. A failed download or extract stops the install.
- The installer merges `/etc/rancher/k3s/config.yaml` so `node-label: devspace.io/runtime=kata` and `write-kubeconfig-mode: "600"` stay in place, then writes the K3s containerd template and restarts `k3s`.
- Image pre-pull checks each required image name. A host with only K3s system images still pulls OpenBot, T3 Code, and the other planned images.
