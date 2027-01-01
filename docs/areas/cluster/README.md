# Area (g) — cluster

Owns `deploy/cluster` and on-demand pods. The first version has no image build service and no separate pods for users' containers.

K3s runs Kata Containers. Longhorn V1 provides a 2-replica ReadWriteOnce home disk per user and a ReadWriteMany `/workspaces` volume shared by G3 Code and Devsist. OpenBot and T3 Code each have their own pod, created only when that app is open (API launcher), and both pods for one user are pinned to the same PC. Pods receive a revocable DevSpace token, never a pooled AI credential.

Container images for the laptop and later the cluster: `deploy/docker/` (api, mcp-gateway, cloud, ai-proxy, harness) plus `deploy/cluster/jobs/studio-worker.Dockerfile`. Tags are `ghcr.io/abdelrahmangasser555/devspace-<name>:<platformVersion>` in the signed platform manifest. Single-laptop compose: `deploy/compose.yml`.

Studio renders are **Jobs**, not always-on pods: `deploy/cluster/jobs/studio-render.yaml` plus deny-egress NetworkPolicy, a dispatch CronJob, and a reaper CronJob. Local/dev uses `STUDIO_EXECUTOR=local` (same worker CLI, no cluster). Tests use `STUDIO_EXECUTOR=inline`.

Kustomize overlays live under `deploy/cluster/overlays/{laptop,roushdy-cluster,vps}`. Laptop uses `local-path`; Roushdy and VPS use Longhorn RWX with a snapshot CronJob. Restore: `deploy/cluster/RESTORE.md`. Per-user layout is `@devspace/workspace`. Check overlays with `node deploy/cluster/kustomize-check.mjs`.

The operator-facing one-command host (`install-k3s.sh`, `pnpm deploy:k3s up`, in-cluster Postgres or Neon, Traefik Ingress) is `deploy/k3s`. See `docs/deploy/k3s.md`. Per-user G3 Code and Devsist images are built from the forks (`deploy/k3s/images/g3-code.Dockerfile`, `devsist.Dockerfile`); `LAUNCHER_K8S_USE_FIXTURE=0` in every overlay.

Control-plane Deployments (`deploy/cluster/control-plane/`) run compiled `node dist/index.js` with V8 flags from `deploy/node-runtime.env`. Compose: `deploy/compose.yaml`. Studio worker image builds `packages/studio-kit/dist/worker.js`.
