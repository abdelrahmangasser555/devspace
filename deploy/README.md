# Deploy

Local development uses `deploy/mock-cliproxy`, a stand-in for CLIProxyAPI. No real AI account is required. `pnpm dev` runs Node services with tsx.

Production-shaped local run is compiled JS (`node dist/index.js`) with V8 heap caps from `deploy/node-runtime.env`:

```bash
pnpm node:build
docker compose -f deploy/compose.yaml up --build
```

`deploy/cluster` holds the K3s, Kata Containers, Longhorn V1, and on-demand OpenBot / T3 Code pod files. Control-plane Deployments (`deploy/cluster/control-plane/`) run the compiled API, MCP gateway, and harness images. The first version has no image-build service and no separate pods for users' containers.

One-command cluster install and `up` live in `deploy/k3s` (`pnpm deploy:k3s`). See `docs/deploy/k3s.md`.
