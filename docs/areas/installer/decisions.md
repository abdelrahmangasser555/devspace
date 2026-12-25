# Decisions — installer

- SSH uses the system `ssh` client in batch mode. Tests use `MockSsh` and never need a real PC.
- Dry-run does not call SSH.
- Progress events name the host, the step, and whether the step started, skipped, finished, or was only planned.
- Longhorn V1 is installed from the upstream `v1.7.2` manifest. Replica count and RWO live in `deploy/cluster`.
