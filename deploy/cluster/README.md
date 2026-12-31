# Cluster files

K3s on each Linux PC, Kata Containers as the runtime, and Longhorn V1 for per-user disks.

The first version starts **two on-demand pods only**:

- OpenBot, when the user opens OpenBot
- T3 Code, when T3 Code is active

Both pods for one user are pinned to the same PC. Each pod holds CLI programs and a revocable DevSpace token. Real AI account credentials never enter a pod.

This folder does **not** include a BuildKit or image-build service, and it does not include separate pods for users' containers. Those stay deferred.

## Layout

- `k3s/config.yaml` — K3s node label for Kata and kubeconfig mode `600`
- `k3s/containerd-kata.toml.tmpl` — containerd template that keeps the K3s base and registers Kata
- `kata/runtimeclass.yaml` — `RuntimeClass` named `kata`
- `longhorn/storageclass.yaml` — Longhorn V1, 2 replicas, `ReadWriteOnce`
- `pods/openbot.yaml` and `pods/t3code.yaml` — on-demand pod templates
- `jobs/brain-digest.yaml` — once-a-day CronJob that POSTs `/internal/brain/digest/run`
- `render.mjs` — fill user id, pinned node, and token secret name

```bash
node deploy/cluster/render.mjs --user usr_123 --node roushdy-pc-1 --secret dsp-usr-123
```
