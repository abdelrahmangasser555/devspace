# K3s one-command host

Install K3s (or join a node), then bring DevSpace up with one command. Step-by-step for the laptop, the Roushdy office cluster, and a VPS: [`docs/deploy/k3s.md`](../../docs/deploy/k3s.md). Pass criteria: [`docs/intensive-work/phase14-k3s.md`](../../docs/intensive-work/phase14-k3s.md).

```bash
cp .env.k3s.example .env.k3s
# set BETTER_AUTH_SECRET (openssl rand -base64 32) and overlay
sudo bash deploy/k3s/install-k3s.sh          # server; print join token
pnpm deploy:k3s up                           # build/pull, apply, migrate, print URLs
pnpm deploy:k3s status
pnpm deploy:k3s logs api
pnpm deploy:k3s down                         # keep Postgres PVC
```

Join a second PC:

```bash
sudo bash deploy/k3s/install-k3s.sh --agent \
  --server-url https://SERVER:6443 \
  --token "$(sudo cat /var/lib/rancher/k3s/server/node-token)"
```

This folder owns the **control plane** (API, proxy, gateway, harnesses, UIs, Postgres/PgBouncer, Ingress, migrate Job). Storage, Kata, Longhorn, and on-demand G3 Code / Devsist pod templates stay in `deploy/cluster`.
