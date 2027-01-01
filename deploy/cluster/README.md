# Cluster files

K3s on each Linux PC, Kata Containers as the runtime, and Longhorn V1 for per-user disks.

The first version starts **two on-demand pods only**:

- OpenBot, when the user opens OpenBot
- T3 Code, when T3 Code is active

Both pods for one user are pinned to the same PC. Each pod holds CLI programs and a revocable DevSpace token. Real AI account credentials never enter a pod. The API launcher (`LAUNCHER_EXECUTOR=local` on a laptop, `k8s` on the cluster with an injected applicator) starts a pod on first open and deletes it after idle timeout.

This folder does **not** include a BuildKit or image-build service, and it does not include separate pods for users' containers. Those stay deferred.

## Layout

- `k3s/config.yaml` — K3s node label for Kata and kubeconfig mode `600`
- `k3s/containerd-kata.toml.tmpl` — containerd template that keeps the K3s base and registers Kata
- `kata/runtimeclass.yaml` — `RuntimeClass` named `kata`
- `longhorn/storageclass.yaml` — Longhorn V1, 2 replicas, `ReadWriteOnce` (home disk)
- `longhorn/storageclass-rwx.yaml` — Longhorn RWX for the shared `/workspaces` volume
- `longhorn/workspaces-pvc.yaml` — per-user RWX PVC mounted at `/workspaces`
- `pods/openbot.yaml` and `pods/t3code.yaml` — on-demand pod templates (readiness `/health`, skills/brain/MCP env)
- `jobs/brain-digest.yaml` — once-a-day CronJob that POSTs `/internal/brain/digest/run`
- `jobs/studio-render.yaml` — on-demand Kata Job template for FFmpeg / deck / finance renders (no DevSpace token)
- `jobs/studio-worker.Dockerfile` — compiled worker (`node /app/dist/worker.js`) with ffmpeg, fonts-dejavu-core, libreoffice-impress (`soffice`), and Chromium for marp-cli PDF, Chromium also renders Mermaid diagrams to SVG, and poppler-utils (`pdftoppm`) renders PDF page thumbnails
- `control-plane/` — compiled API, MCP gateway, and harness Deployments (`node dist/index.js` + V8 heap caps)
- `jobs/studio-networkpolicy.yaml` — deny-all ingress and egress for `app: studio-render`
- `jobs/studio-dispatch.yaml` — minute CronJob that POSTs `/internal/studio/jobs/dispatch`
- `jobs/studio-reaper.yaml` — minute CronJob that POSTs `/internal/studio/jobs/reap`
- `render.mjs` — fill user id, pinned node, and token secret name
- `overlays/{laptop,roushdy-cluster,vps}` — kustomize overlays (local-path on a laptop, Longhorn RWX on Roushdy/VPS, PVC quotas, snapshot CronJob)
- One-command control plane (API, proxy, UIs, Postgres, Ingress, migrate): `deploy/k3s` / `pnpm deploy:k3s` — `docs/deploy/k3s.md`
- `RESTORE.md` — snapshot restore then `pnpm workspace:doctor -- --user usr_… --repair`
- `kustomize-check.mjs` — `kustomize build` + kubeconform when those binaries exist

```bash
node deploy/cluster/render.mjs --user usr_123 --node roushdy-pc-1 --secret dsp-usr-123
```
