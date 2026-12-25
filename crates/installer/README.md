# Cluster installer

Runs from the operator laptop. Connects over SSH to N Linux PCs and installs the cluster stack idempotently: K3s, Kata Containers, Longhorn V1 prerequisites and control plane, workload images, and the node-agent systemd unit.

The crate is testable without a window. Dry-run prints every host and step and does not open SSH. SSH keys stay on the operator machine; the later desktop app should read them from the OS keychain.

Kata comes from the official release tarball into `/opt/kata`. The installer registers that runtime with K3s containerd, keeps the `devspace.io/runtime=kata` node label, writes kubeconfig mode `600`, and pulls each missing workload image by name. A failed Kata install stops the run.

```bash
cargo run -p devspace-installer -- plan --hosts pc-1=10.0.0.11,pc-2=10.0.0.12
cargo run -p devspace-installer -- install --hosts pc-1=10.0.0.11 --user ubuntu --dry-run
```

The installer does not own identity, permissions, or pooled AI credentials.
