# Area (g) — cluster

Owns `deploy/cluster` and on-demand pods. The first version has no image build service and no separate pods for users' containers.

K3s runs Kata Containers. Longhorn V1 provides a 2-replica ReadWriteOnce home disk per user and a ReadWriteMany `/workspaces` volume shared by G3 Code and Devsist. OpenBot and T3 Code each have their own pod, created only when that app is open (API launcher), and both pods for one user are pinned to the same PC. Pods receive a revocable DevSpace token, never a pooled AI credential.

Studio renders are **Jobs**, not always-on pods: `deploy/cluster/jobs/studio-render.yaml` plus deny-egress NetworkPolicy, a dispatch CronJob, and a reaper CronJob. Local/dev uses `STUDIO_EXECUTOR=local` (same worker CLI, no cluster). Tests use `STUDIO_EXECUTOR=inline`.
