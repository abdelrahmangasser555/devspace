# Decisions — cluster

- User pods set `runtimeClassName: kata`. Cluster add-ons can stay on the default runtime.
- K3s keeps kubeconfig mode `600`. The containerd template starts from `{{ template "base" . }}` and registers the Kata runtime with `ConfigPath` under `/opt/kata`.
- The default StorageClass is Longhorn with `numberOfReplicas: "2"` and PVC access `ReadWriteOnce`.
- Only `pods/openbot.yaml` and `pods/t3code.yaml` are user workloads. Both templates take the same `NODE_NAME`.
- BuildKit and per-user container pods are deferred and are not in this folder.
- Pod env holds `DEVSPACE_TOKEN` from a secret. Provider API keys are not listed.
