# Area (f) — installer

Owns `crates/installer`. The crate must stay testable without a window. SSH keys stay in the OS keychain, reached from the desktop Rust core when that work starts.

The command-line entry installs K3s, Kata Containers, Longhorn V1, workload images, and the node-agent unit over SSH. `--dry-run` prints every host and step and does not open SSH. A second run skips steps that are already present.
