# Deploy DevSpace on K3s

One command to install the cluster, one command to run DevSpace. Local development without K3s is `pnpm dev:all`. Criteria: [`docs/intensive-work/phase14-k3s.md`](../intensive-work/phase14-k3s.md).

Never run `pnpm seed` against Neon or any shared database. The migrate Job only applies `packages/db` SQL and `create-admin`.

## Prerequisites

- Linux (laptop, Roushdy PC, or VPS). Root/sudo.
- Node 22 and pnpm 10 on the machine that runs `pnpm deploy:k3s` (image builds). A node that only **joins** the cluster does not need Node.
- Ports 80/443 free for Traefik. Kubernetes API on 6443.
- Copy [`.env.k3s.example`](../../.env.k3s.example) to `.env.k3s` and set `BETTER_AUTH_SECRET`:

```bash
cp .env.k3s.example .env.k3s
# openssl rand -base64 32
```

## Commands

```bash
sudo bash deploy/k3s/install-k3s.sh          # server; idempotent
pnpm deploy:k3s up                           # images, secrets, overlay, migrate, URLs
pnpm deploy:k3s status
pnpm deploy:k3s logs api
pnpm deploy:k3s down                         # keep Postgres PVC
pnpm deploy:k3s upgrade                      # new images + migrate Job
```

`up` uses `IMAGE_SOURCE=local` (Docker/nerdctl build, then `k3s ctr import` or `k3d image import`) or `IMAGE_SOURCE=ghcr` (pull `ghcr.io/abdelrahmangasser555/devspace-*:$IMAGE_TAG`). Empty `IMAGE_TAG` becomes the current git sha.

If this machine has no systemd (CI-style VM), the installer starts `k3s server` in the background, or falls back to **k3d** when Docker is present (`FORCE_K3D=1` forces that path).

Restricted kernels (no VXLAN, no iptables `multiport` hostport — typical cloud-agent VMs):

- Flannel uses `host-gw` instead of VXLAN.
- ServiceLB is disabled. Traefik runs with `hostNetwork` so Ingress still binds `:80` / `:443` on the node.
- `pnpm deploy:k3s up` also probes Traefik through `kubectl port-forward` if host `:80` is not yet bound.

## Laptop (single node, HTTP, in-cluster Postgres)

```bash
# .env.k3s
DEVSPACE_OVERLAY=laptop
DEVSPACE_DOMAIN=devspace.lan
DATABASE_MODE=in-cluster
IMAGE_SOURCE=local
TLS_MODE=off
CLIPROXY_URL=http://devspace-mock-cliproxy:8317
```

```bash
sudo bash deploy/k3s/install-k3s.sh
pnpm deploy:k3s up
# optional: DEVSPACE_WRITE_HOSTS=1 pnpm deploy:k3s up
```

Add the printed line to `/etc/hosts` (or enable `DEVSPACE_WRITE_HOSTS=1`):

```
<lan-ip> api.devspace.lan admin.devspace.lan box.devspace.lan proxy.devspace.lan mcp.devspace.lan cloud.devspace.lan
```

Open **http://admin.devspace.lan** and **http://box.devspace.lan**. Sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`. Native Tauri apps use **http://api.devspace.lan** as the API address.

Kata and Longhorn are **not** required on the laptop overlay. Opening G3 Code or Devsist scales a per-user Deployment 0→1 (`ds-g3-*` / `ds-ob-*`) with the user's `/workspaces` PVC. Idle stop scales it back to 0. Overlays default to the real fork images (`LAUNCHER_K8S_USE_FIXTURE=0`). Pin `DEVSPACE_G3_CODE_REF` / `DEVSPACE_DEVSIST_REF`. The unstyled fixture is only for CI (`LAUNCHER_K8S_USE_FIXTURE=1`). The API reverse-proxies HTTP and WebSocket and reconciles labelled Deployments on restart.

## Roushdy cluster (2+ PCs)

On the first PC:

```bash
# .env.k3s
DEVSPACE_OVERLAY=roushdy-cluster
DEVSPACE_DOMAIN=devspace.lan          # or a real LAN DNS zone
DATABASE_MODE=in-cluster              # self-hosted Postgres
IMAGE_SOURCE=ghcr
IMAGE_TAG=<git sha from GHCR>
TLS_MODE=off                          # or cert-manager with a public name
```

```bash
sudo bash deploy/k3s/install-k3s.sh --server --tls-san <first-pc-ip>
# Install Longhorn before user RWX volumes:
#   k3s kubectl apply -f https://raw.githubusercontent.com/longhorn/longhorn/v1.7.2/deploy/longhorn.yaml
pnpm deploy:k3s up
```

On each extra PC:

```bash
sudo bash deploy/k3s/install-k3s.sh --agent \
  --server-url https://<first-pc-ip>:6443 \
  --token "$(ssh first-pc sudo cat /var/lib/rancher/k3s/server/node-token)"
```

The join token file is `/var/lib/rancher/k3s/server/node-token`. Re-running the agent install is a no-op when K3s is already up.

Longhorn RWX `/workspaces` and snapshot CronJobs come from `deploy/cluster/overlays/roushdy-cluster`. Restore: `deploy/cluster/RESTORE.md`.

## VPS (24/7)

```bash
DEVSPACE_OVERLAY=vps
DEVSPACE_DOMAIN=devspace.example.com
DATABASE_MODE=in-cluster              # or external Neon
IMAGE_SOURCE=ghcr
TLS_MODE=cert-manager
TLS_ACME_EMAIL=you@example.com
```

Install cert-manager once, then `pnpm deploy:k3s up`:

```bash
kubectl apply -f https://github.com/cert-manager/cert-manager/releases/download/v1.16.2/cert-manager.yaml
```

Point DNS A records for `api`, `admin`, `box`, `proxy`, `mcp`, and `cloud` at the VPS. The VPS overlay uses Longhorn with **1 replica**.

## Database

### In-cluster

Postgres 16 StatefulSet (`devspace-postgres`) plus PgBouncer (`devspace-pgbouncer:6432`, transaction mode). Apps use the pooler. The migrate Job uses port 5432 directly.

`down` deletes the StatefulSet but **keeps** the PVC (`persistentVolumeClaimRetentionPolicy.whenDeleted=Retain`). The next `up` attaches to the same data.

Port-forward and `psql`:

```bash
kubectl -n devspace port-forward svc/devspace-postgres 5432:5432
# password: grep POSTGRES_PASSWORD .env.k3s
psql "postgres://devspace:${POSTGRES_PASSWORD}@127.0.0.1:5432/devspace"
```

Useful checks:

```sql
SELECT id FROM schema_migrations ORDER BY id;
SELECT email, role, "isOwner" FROM "user";
```

### External (Neon)

```bash
DATABASE_MODE=external
DATABASE_URL=postgres://USER:PASSWORD@HOST-pooler.example:5432/DB?sslmode=verify-full
DATABASE_URL_DIRECT=postgres://USER:PASSWORD@HOST.example:5432/DB?sslmode=verify-full
```

`up` will not start Postgres or PgBouncer. Connect with the Neon SQL editor or:

```bash
psql "$DATABASE_URL_DIRECT"
```

Still never seed.

Optional Redis: `REDIS_ENABLED=1` (proposal; API uses in-process LRU when `REDIS_URL` is empty).

## G3 Code and Devsist images

Pod templates: `deploy/cluster/pods/t3code.yaml` and `openbot.yaml`. Dockerfiles clone the public forks at a git ref:

```bash
docker build -f deploy/k3s/images/g3-code.Dockerfile --build-arg GIT_REF=<sha> \
  -t ghcr.io/abdelrahmangasser555/t3code:devspace .
docker build -f deploy/k3s/images/devsist.Dockerfile --build-arg GIT_REF=<sha> \
  -t ghcr.io/abdelrahmangasser555/openbot:devspace .
```

Set `DEVSPACE_G3_CODE_REF` / `DEVSPACE_DEVSIST_REF` (defaults from `docs/releases/compatibility.json`). `FORK_PREPULL=1` runs a DaemonSet that pulls those tags onto every node.

In-cluster, `LAUNCHER_EXECUTOR=k8s` and the API ServiceAccount (`deploy/k3s/base/launcher-rbac.yaml`) apply a per-user Deployment + Service. The local-process launcher remains the default outside Kubernetes. Idle stop scales replicas to 0 and keeps the workspace PVC. Browser traffic reaches the pod through `GET/POST /v1/launcher/apps/:appId/proxy`.

## Local development (no cluster)

```bash
cp .env.example .env          # created automatically if missing
pnpm dev:all                  # API, proxy, gateway, harnesses, Admin :1420, Dev Box :1421
```

Same as `pnpm open`. Uses local Postgres from `.env`, not `.env.k3s`.

## Troubleshooting

| Symptom | Check |
|---|---|
| Ingress 404 | `/etc/hosts` or DNS for `*.devspace.lan`; `kubectl -n devspace get ingress` |
| API `/ready` 503 | Postgres/PgBouncer pods; `pnpm deploy:k3s logs api` |
| Migrate Job failed | `pnpm deploy:k3s logs migrate`; `DATABASE_URL_DIRECT` reachable |
| Images missing | `IMAGE_SOURCE=local` needs Docker; or set `IMAGE_SOURCE=ghcr` and a pushed sha |
| Quota exceeded | Laptop overlay allows 48 pods / 8 Gi requests; lower harness replicas if you edited them |
| Traefik ServiceLB Pending | Kernel missing `xt_multiport`. Re-run `install-k3s.sh` — it disables ServiceLB and sets Traefik `hostNetwork` |
| `failed to create vxlan device` | Re-run `install-k3s.sh`; it sets `flannel-backend: host-gw` |
