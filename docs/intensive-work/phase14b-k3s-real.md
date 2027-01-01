# Phase 14b — real G3 Code / Devsist on K3s

Close the fixture gap so per-user pods run the fork servers.

## What landed

1. **Real images.** `deploy/k3s/images/g3-code.Dockerfile` and `devsist.Dockerfile` are multi-stage: pack/bundle the server, copy prebuilt client assets, drop `devDependencies`. The client UI runs in the browser or Tauri. `LAUNCHER_K8S_USE_FIXTURE=0` in every overlay; the fixture is CI-only (`BUILD_LAUNCHER_FIXTURE=1`).
2. **WebSocket.** `apps/api/src/launcher/proxy.ts` reverse-proxies `Upgrade: websocket` through Ingress to the per-user ClusterIP (G3 Code RPC and Devsist live events). Real UIs bind assets and `/ws` at the origin root, so Ingress also serves `g3-code.<domain>` and `openbot.<domain>` as vhosts that rewrite onto the proxy.
3. **Restart safety.** `reconcileLauncherFromCluster` on API `onReady` adopts Deployments labelled `app.kubernetes.io/component=launcher` + `devspace.io/app` + user, resumes idle timers, and scales orphans to 0. Start inserts the `dsh_` ticket **before** `apply()` so G3 Code / Devsist can consume it during process start while waiting for Ready.

## Commands

```bash
DEVSPACE_G3_CODE_REF=cursor/devspace-launcher-integration-8c87 \
DEVSPACE_DEVSIST_REF=ea4a52c54676d94208d16059783b8ae7013e5949 \
pnpm deploy:k3s up

node scripts/k3s-launcher-e2e.mjs
node scripts/k3s-launcher-browser.mjs
```

Never `pnpm seed` on Neon.

## Pins

| App | Repo | Branch / ref |
|---|---|---|
| G3 Code | `abdelrahmangasser555/t3code` | `cursor/devspace-launcher-integration-8c87` (`ae73da99`) |
| Devsist | `abdelrahmangasser555/openbot` | `devspace-launcher-integration` @ `ea4a52c` or newer |

## Measured on this host (real images, K3s, Ingress :8000)

| App | Image | Cold start | Warm start | RSS (cgroup) |
|---|---:|---:|---:|---:|
| G3 Code | 1.39 GiB (`1394392326` B) | 5 342 ms | 5 313 ms | 230 MiB |
| Devsist | 304 MiB (`318357190` B) | 1 658 ms | 2 034 ms | 12 MiB |

Playwright through Ingress (`g3-code.devspace.lan` / `openbot.devspace.lan`): G3 Code `/ws` live snapshot (38 frames), Devsist UI + chat. Screenshots: `/opt/cursor/artifacts/g3-code-loaded.png`, `g3-code-thread-ws.png`, `devsist-loaded.png`, `devsist-chat-g3-threads.png`.
