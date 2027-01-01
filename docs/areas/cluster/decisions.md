# Decisions — cluster

- User pods set `runtimeClassName: kata`. Cluster add-ons can stay on the default runtime.
- K3s keeps kubeconfig mode `600`. The containerd template starts from `{{ template "base" . }}` and registers the Kata runtime with `ConfigPath` under `/opt/kata`.
- The default StorageClass is Longhorn with `numberOfReplicas: "2"` and PVC access `ReadWriteOnce` for the home disk. `/workspaces` uses a separate Longhorn RWX StorageClass so both Kata pods can mount it.
- Only `pods/openbot.yaml` and `pods/t3code.yaml` are user workloads. Both templates take the same `NODE_NAME`, expose `/health`, and receive skills/brain/MCP env.
- BuildKit and per-user container pods are deferred and are not in this folder.
- Platform image tags come from the signed release manifest. Development templates may keep `:devspace`.
- Pod env holds `DEVSPACE_TOKEN` from a secret. Provider API keys are not listed.
- Overlays: laptop = `local-path` (no Longhorn, no snapshots); Roushdy = Longhorn RWX 2 replicas, 40 Gi, snapshot CronJob; VPS = Longhorn RWX 1 replica, 20 Gi.
- Per-user PVC quota is a `ResourceQuota` / `LimitRange` plus `user_workspaces.quota_bytes`. Doctor never deletes project folders.
- Control-plane Node services (API, MCP gateway, harnesses) run compiled JS with V8 heap caps. Manifests: `deploy/cluster/control-plane/`. Studio worker CMD is `node /app/dist/worker.js`, not tsx.
- One-command apply lives in `deploy/k3s` so `deploy/cluster` stays the Kata/Longhorn/on-demand-pod area. In-cluster Postgres uses a StatefulSet + PgBouncer; Neon is `DATABASE_MODE=external`. The migrate Job never seeds.
- Real G3 Code / Devsist images are the K3s default. The unstyled fixture stays for CI. The API proxies WebSocket and reconciles launcher Deployments on restart.
