# Area (g) — cluster

Owns `deploy/cluster` and on-demand pods. The first version has no image build service and no separate pods for users' containers.

K3s runs Kata Containers. Longhorn V1 provides a 2-replica ReadWriteOnce disk per user. OpenBot and T3 Code each have their own pod, created only when that app is open, and both pods for one user are pinned to the same PC. Pods receive a revocable DevSpace token, never a pooled AI credential.
