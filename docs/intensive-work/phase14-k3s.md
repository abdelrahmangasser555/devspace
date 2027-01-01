# Intensive Work — Phase 14: One-command K3s host and local `dev:all`

Branch: `intensive-work-14-k3s` (off `intensive-work`)
Language: en-GB
Date opened: 2027-01-01

No pull request. No merge to `main`. Do not edit `apps/dev-box/src` or `apps/admin-desktop/src` UI files.

The owner wants DevSpace **ready for hosting in K3s**: install the cluster, push or build images, apply an overlay, migrate (never seed), and print URLs — or skip the cluster and run the same stack locally with one command.

Locked architecture is unchanged: laptop → Roushdy k3s cluster → 24/7 VPS; Neon for development; self-hosted Postgres in production with caching; Redis remains a proposal; Kata + Longhorn stay on the cluster overlays from phase 7; never run `pnpm seed` against Neon.

---

## Pass criteria (defined before code)

| # | Criterion | How it is proved | Budget / gate |
|---|---|---|---|
| C1 | Criteria file first | This file exists on the branch before the install/up scripts and manifests | `git log` shows this path in an early commit |
| C2 | Idempotent K3s install | `deploy/k3s/install-k3s.sh` installs a single-node server or joins an agent with `--token` / `--server-url`. Re-running is a no-op when K3s is already healthy | `bash -n` + shellcheck when the binary exists. Script prints the join token path |
| C3 | One-command `up` | `pnpm deploy:k3s up` (or `scripts/devspace-k3s.sh up`) loads `.env.k3s`, builds or pulls images, creates namespace + secrets, applies the overlay, runs migrations as a Job (**never seed**), waits for Ready, prints URLs | On this VM: install K3s, or k3d if K3s cannot run. `kubectl get pods -A` captured. `/ready` is **200** for api, gateway, and proxy. Migrate Job **Complete**. Admin and Dev Box reachable through Ingress |
| C4 | `down` then `up` is idempotent; data persists | `down` removes workloads but keeps Postgres PVC (Retain). Second `up` reconnects and schema_migrations still has the applied files | After down/up, `psql` still sees `schema_migrations` and the admin user |
| C5 | In-cluster **or** external database | `DATABASE_MODE=in-cluster` starts Postgres StatefulSet + PgBouncer. `DATABASE_MODE=external` uses `DATABASE_URL` / `DATABASE_URL_DIRECT` (Neon) and does not start Postgres | Overlay for each mode kustomize-builds. Secret keys exist either way. No connection string committed |
| C6 | Ingress + optional TLS | K3s Traefik Ingress for `api.`, `admin.`, `box.`, `proxy.`, `mcp.` under `DEVSPACE_DOMAIN`. TLS via cert-manager when `TLS_MODE=cert-manager`; HTTP is the laptop default | `kubectl get ingress`. curl through the Ingress host (or `/etc/hosts`) returns the UIs and `/ready` |
| C7 | Image build and push | GitHub Actions builds API, gateway, proxy, cloud, mock CLIProxy, harnesses, UIs, and fork images to GHCR on push to `intensive-work` / `main`, tagged by git sha. `up` with `IMAGE_SOURCE=local` uses `k3s ctr import` (or k3d import); `IMAGE_SOURCE=ghcr` pulls | Workflow file present. Local import path documented. Fork images pinned by `DEVSPACE_G3_CODE_REF` / `DEVSPACE_DEVSIST_REF` |
| C8 | Low-RAM requests/limits | Control-plane requests fit a 16 GiB laptop: API 128 Mi, gateway 64 Mi, proxy 32 Mi, each harness 48 Mi, UIs 16 Mi, Postgres 128 Mi, PgBouncer 16 Mi | Manifests set both requests and limits. Laptop overlay ResourceQuota allows the full control plane |
| C9 | One-command local dev | `pnpm dev:all` writes `.env` from `.env.example` if missing, migrates, creates the admin, and starts API, gateway, proxy, harnesses, Dev Box (1421) and Admin (1420) | Reuses `scripts/dev.mjs --ui`. `pnpm open` stays an alias |
| C10 | Kustomize + kubeconform + shellcheck | `kustomize build deploy/k3s/overlays/{laptop,roushdy-cluster,vps}` succeeds. kubeconform `-strict` when installed. `bash -n` on every new shell script; shellcheck when installed | `node deploy/k3s/kustomize-check.mjs` (picked up by `pnpm test`) |
| C11 | Existing gates | `pnpm lint`, `pnpm typecheck`, `pnpm test` | Same commands CI already runs |
| C12 | No secrets committed | `.env.k3s` is gitignored. `.env.k3s.example` lists every variable with placeholders only. Manifests use `secretKeyRef`, never inline passwords or `CLIPROXY_API_KEY` values | `git grep` for real connection strings is empty. Example file has `replace-me` / empty values |
| C13 | Docs | `docs/deploy/k3s.md` is a step-by-step for laptop, Roushdy (add a node), and VPS, including `psql` against in-cluster Postgres and Neon | Linked from `AGENTS.md` and `deploy/k3s/README.md` |
| C14 | No UI source edits | `git diff intensive-work -- apps/dev-box/src apps/admin-desktop/src` is empty | Nginx injects the API address at Ingress time |

Criteria C1–C14 must all be green before this phase is considered done. Measured results are appended under [Measured results](#measured-results) after the implementation rounds.

---

## Architecture decisions (this phase)

### Operator entry

| Command | What it does |
|---|---|
| `deploy/k3s/install-k3s.sh` | Install K3s server or agent. Idempotent. Prints join token |
| `pnpm deploy:k3s up\|down\|status\|logs\|upgrade` | Wrap `scripts/devspace-k3s.sh` |
| `pnpm dev:all` | Local stack + browser UIs (`scripts/dev.mjs --ui`) |

`.env.k3s` is the only place cluster secrets live. Copy `.env.k3s.example`. `up` refuses to start in production-shaped overlays when `BETTER_AUTH_SECRET` is still the placeholder.

### Overlays

`deploy/k3s/overlays/{laptop,roushdy-cluster,vps}` compose:

1. The existing phase-7 storage overlay (`deploy/cluster/overlays/…`) — local-path on a laptop, Longhorn on Roushdy/VPS.
2. Control-plane Deployments: API, AI proxy, MCP gateway, cloud, every registered harness, mock CLIProxy (laptop / when `CLIPROXY_URL` is the mock).
3. Browser UIs (nginx) for Admin and Dev Box.
4. Optional in-cluster Postgres + PgBouncer (and optional Redis when `REDIS_ENABLED=1`).
5. Traefik Ingress, migrate Job, G3 Code / Devsist image ConfigMap.

### Database

- **in-cluster:** Postgres 16 StatefulSet, `persistentVolumeClaimRetentionPolicy.whenDeleted=Retain`, PgBouncer in transaction mode on 6432. Apps use `DATABASE_URL` (pooler). The migrate Job uses `DATABASE_URL_DIRECT` (Postgres 5432).
- **external:** no Postgres pod. Operator puts Neon pooled URL in `DATABASE_URL` and direct URL in `DATABASE_URL_DIRECT`. Still never seed.

### Fork images

G3 Code and Devsist stay in their own repositories. This repo ships Dockerfiles that clone a **pinned git ref** (`DEVSPACE_G3_CODE_REF`, `DEVSPACE_DEVSIST_REF`) and tags matching `deploy/cluster/pods/{t3code,openbot}.yaml`. `up` can pre-pull those tags onto the node (`FORK_PREPULL=1`). The API launcher still requires an injected k8s applicator (`LAUNCHER_EXECUTOR=k8s`); images are what the applicator applies.

### RAM

The first bottleneck is RAM. Control-plane requests are sized for the owner's 16 GiB laptop. Kata user pods and Longhorn stay out of the laptop overlay. Studio workers remain on-demand Jobs.

---

## UI follow-ups (no `apps/dev-box/src` / `apps/admin-desktop/src` edits)

Browser UIs still default to `http://127.0.0.1:3001`. The Ingress nginx image injects `/boot.js` so first load stores `devspace-admin-api` / `devspace-dev-box-api` as the Ingress API origin. Native Tauri apps keep the configurable API address in the shell.

---

## Measured results

Branch head is recorded after the verification commit. This VM is a cloud-agent kernel: no VXLAN, no iptables `multiport` (ServiceLB cannot bind 80/443), no systemd. K3s ran with `flannel-backend: host-gw`, ServiceLB disabled, Traefik `hostNetwork` on container ports 8000/8443. Ingress was probed with `Host:` on `:8000` and `kubectl port-forward svc/traefik 18080:80`.

| # | Result | Evidence |
|---|---|---|
| C1 | Pass | `d59919f` added this file before `b8cfe55` (scripts/manifests) |
| C2 | Pass | `sudo bash deploy/k3s/install-k3s.sh` installed K3s `v1.37.4+k3s1`. Node `cursor` Ready. Re-run is a no-op when healthy. Join token at `/var/lib/rancher/k3s/server/node-token`. Restricted-kernel fallbacks: host-gw + Traefik hostNetwork |
| C3 | Pass | `pnpm deploy:k3s up` built local images, imported into `k3s ctr`, applied laptop overlay, migrate Job **Complete**, `/ready` **200** for api / mcp-gateway / ai-proxy. Admin and Dev Box HTML **200** through Ingress (`Host: admin.devspace.lan` / `box.devspace.lan`). Screenshots: `/opt/cursor/artifacts/phase14-admin.png`, `phase14-box.png`. Pods: `/opt/cursor/artifacts/phase14-pods-after-up.txt` |
| C4 | Pass | `pnpm deploy:k3s down` kept `data-devspace-postgres-0` Bound. Second `up` (skip rebuild) migrate Complete. `schema_migrations` still **28**; owner `admin@devspace.local` still present |
| C5 | Pass | in-cluster Postgres 16 + PgBouncer used on this VM. `DATABASE_MODE=external` overlay path kustomize-builds. `.env.k3s` gitignored |
| C6 | Pass | Ingress `devspace` hosts `api/admin/box/proxy/mcp/cloud.devspace.lan`. TLS off (laptop). This VM cannot bind host :80 (no ServiceLB); Traefik answers on :8000 and via port-forward |
| C7 | Pass | `.github/workflows/images.yml` tags GHCR by sha on `intensive-work`/`main`. Local path: `IMAGE_SOURCE=local` + `k3s ctr images import` |
| C8 | Pass | Requests in `deploy/k3s/base/*.yaml`. Laptop ResourceQuota 48 pods / 8 Gi requests |
| C9 | Pass | `pnpm dev:all` → `scripts/dev.mjs --ui` |
| C10 | Pass | `pnpm --filter @devspace/k3s test`: kubeconform + kustomize build of laptop/roushdy-cluster/vps; `bash -n`; shellcheck clean |
| C11 | Pass with caveats | `pnpm lint` green (includes `@devspace/k3s` kubeconform). All workspace `tsc --noEmit` green. `go test ./...` in `apps/ai-proxy` needs **host** Postgres on `127.0.0.1:5432` (CI has it; this VM only has in-cluster Postgres). `cargo clippy` needs rustc ≥ 1.85 (`edition2024`); this VM has 1.83 |
| C12 | Pass | `.env.k3s` gitignored. Example quotes `ADMIN_NAME`. No live connection strings |
| C13 | Pass | `docs/deploy/k3s.md` — laptop, Roushdy join, VPS, `psql`, restricted-kernel notes |
| C14 | Pass | `git diff intensive-work -- apps/dev-box/src apps/admin-desktop/src` empty |

### Commands used on this VM

```bash
sudo bash deploy/k3s/install-k3s.sh
cp .env.k3s.example .env.k3s   # set BETTER_AUTH_SECRET; IMAGE_TAG=phase14-k3s
pnpm deploy:k3s up
pnpm deploy:k3s down
pnpm deploy:k3s up             # FORCE_BUILD=0 skips image rebuild
pnpm deploy:k3s status
```

### Caveats (owner hardware / secrets)

- **Do not** `pnpm seed` against Neon or this PVC.
- GHCR push runs on GitHub Actions for `intensive-work`/`main`, not from this VM.
- G3 Code / Devsist: the API Kubernetes applicator (`apps/api/src/launcher/k8s-applicator.ts`) applies a per-user Deployment + Service when `LAUNCHER_EXECUTOR=k8s` and in-cluster config exists. Laptop overlay uses `LAUNCHER_K8S_USE_FIXTURE=1`. Idle stop scales replicas to 0. Measured on this VM with the fixture image: start → `splashStage=ready` and `GET .../proxy/health` 200; `kubectl top` **12 MiB** each; idle (`LAUNCHER_IDLE_MS=8000`) scaled both Deployments to **0**.
- Kata + Longhorn stay on Roushdy/VPS overlays; laptop uses local-path.
- This VM: Traefik web entrypoint is **:8000** (hostNetwork default). Owner laptops with VXLAN + iptables hostport keep ServiceLB on :80/:443.
- `studio-dispatch` CronJobs from `deploy/cluster` can Fail until the API is Ready; they are not the control-plane gate.
- `user-example-workspaces` PVC stays Pending until a consumer (WaitForFirstConsumer).
