# Phase 5d — Real External Apps (G3 Code & Devsist) & Canonical Bootstrap Alignment

## Canonical Launcher Bootstrap Contract

DevSpace and both external app forks (G3 Code / `t3code` and Devsist / `openbot`) now implement one canonical, zero-URL-token bootstrap contract:

| Property | Canonical Contract |
|---|---|
| Endpoint | `POST /devspace/bootstrap` (`GET /devspace/bootstrap` returns `405 Method Not Allowed`) |
| Inputs accepted | `application/x-www-form-urlencoded` (`code=` or `ticket=`, optional `open=` JSON, optional `next=`), `application/json` (`{ code }` or `{ ticket }`), or `Authorization: Bearer <ticket>` header |
| Query string | `token`, `ticket`, and `code` query parameters are rejected (`400`) on every route |
| Origin / Referer check | Checked against the app's own loopback origin and `DEVSPACE_FRAME_ANCESTORS` (plus `DEVELOPER_ORIGIN` / `ADMIN_ORIGIN`); mismatches return `403` |
| Session cookie | `HttpOnly; SameSite=Lax; Path=/` (`SameSite=Strict` prevents the browser from sending the newly set cookie on the immediate top-level redirect navigation after a cross-origin form POST from Dev Box, leaving the user signed out) |
| Redirect status | `303 See Other` to `Location: /` (or validated relative `next`) |
| Health & deep links | `GET /health` (ready gate), `GET /open` and `POST /open` (folder / chat deep links), `DEVSPACE_TOKEN_FILE` mode `0600` |
| Window titles | `G3 Code — DevSpace` and `Devsist — DevSpace` |

## Fork Changes Pushed to PR Branches

- **G3 Code (`abdelrahmangasser555/t3code`, PR #2, branch `cursor/devspace-launcher-integration-8c87`):**
  - Switched bootstrap session cookie from `SameSite=Strict` to `SameSite=Lax` and redirect from `302` to `303`.
  - Accepted `code` / `ticket` in form-urlencoded and JSON bodies plus `Authorization: Bearer` fallback and optional `open` payload on `POST /devspace/bootstrap`.
  - Allowed `Origin` / `Referer` matching `DEVSPACE_FRAME_ANCESTORS` on `POST /devspace/bootstrap`.
  - Updated DevSpace HTML & document title to `G3 Code — DevSpace`.
  - Verified with `pnpm --filter @t3tools/web build`, `pnpm --filter t3 build:bundle`, and `pnpm --filter t3 exec vp test run src/devspace/` (7/7 test files, 41/41 tests).
- **Devsist (`abdelrahmangasser555/openbot`, PR #4, branch `devspace-launcher-integration`):**
  - Switched `DevsistSession` cookie from `SameSite=Strict` to `SameSite=Lax`.
  - Added `Referer` origin fallback, `GET /devspace/bootstrap -> 405`, `ticket` / `Authorization: Bearer` fallback, and `open` payload support on `POST /devspace/bootstrap`.
  - Updated window title to `Devsist — DevSpace` and added `overflow-wrap: anywhere` to the sidebar so long user IDs wrap cleanly.
  - Verified with `bunx vitest run src/main/devspace/` (5/5 test files, 33/33 tests).

## DevSpace Integration Changes

- `apps/dev-box/src/launcher-bridge.ts`, `apps/dev-box/src-tauri/src/launcher_window.rs`, `apps/api/src/launcher/fixture-app.mjs`, `apps/api/src/launcher.test.ts`: migrated from `/bootstrap` to `/devspace/bootstrap` with `code` field.
- `apps/api/src/launcher/apps.ts`:
  - `resolveLauncherApp("g3-code")` now detects compiled `apps/server/dist/bin.mjs` and spawns `node --max-old-space-size=384 --max-semi-space-size=8 apps/server/dist/bin.mjs devspace start`.
  - `spawnEnv` defaults `DEVSPACE_API_URL` to `http://127.0.0.1:<API_PORT>` when unset so real apps can always call `POST /internal/launcher/handoff/consume`.
  - `frameAncestors()` includes `DEVBOX_PORT` origins when set.
- `apps/api/src/launcher/ram.ts` & `apps/api/src/launcher/supervisor.ts`: sum full process-tree RSS via `/proc/<pid>/task/*/children` (so shell-wrapped runtimes like `bun` report real ~41 MB RSS instead of the 2 MB wrapper) and spawn detached process groups on Unix so `stop` / idle-stop signal the entire process group.
- `scripts/launcher-ui-test.mjs`: extended with optional REAL mode (`DEVSPACE_LAUNCHER_REAL=1`).

## Running `test:launcher-ui` in REAL Mode

```bash
DEVSPACE_LAUNCHER_FIXTURE=0 \
DEVSPACE_G3_CODE_DIR=/path/to/t3code \
DEVSPACE_DEVSIST_DIR=/path/to/openbot \
DEVBOX_URL=http://127.0.0.1:1471 \
DEVSPACE_API_URL=http://127.0.0.1:3405 \
DEVSPACE_LAUNCHER_REAL=1 \
DEVSPACE_VERIFY_IDLE_STOP=1 \
pnpm test:launcher-ui
```

Optional media capture: pass `DEVSPACE_REAL_MEDIA_DIR=/workspace/devspace-intensive-media/real-apps`.

## Real End-to-End Measurements (2026-12-31, API :3405, Dev Box :1471)

| App | Mode | Cold open | Warm reopen | Idle RSS | Cookie | Title | Deep link | Idle stop |
|---|---|---:|---:|---:|---|---|---|---|
| **G3 Code** | `repo-built` (`apps/server/dist/bin.mjs devspace start`) | **3,386 ms** | **392 ms** | **405 MB** (process tree) | `t3_session_*` `HttpOnly; SameSite=Lax` | `G3 Code — DevSpace` | Explorer `/workspaces` | Verified |
| **Devsist** | `repo-dev` (`bun run scripts/devspace/serve.ts`) | **788 ms** | **245 ms** | **40 MB** (process tree) | `DevsistSession` `HttpOnly; SameSite=Lax` | `Devsist — DevSpace` | Brain `brain-today` | Verified (`LAUNCHER_IDLE_MS=10000`) |

## Media Artefacts

Stored in `/workspace/devspace-intensive-media/real-apps/`:
- `g3-code-real.mp4`, `g3-code-real.png`, `g3-code-workspaces.png`
- `devsist-real.mp4`, `devsist-real.png`, `devsist-briefing.png`, `devsist-brain-chat.png`

## Gate notes

- Launcher unit tests C1, C4 and C8 failed only when the shell still had `DEVSPACE_LAUNCHER_FIXTURE=0` plus `DEVSPACE_G3_CODE_DIR` / `DEVSPACE_DEVSIST_DIR` from a real-app run, so the tests launched the real apps instead of the fixture. In a clean environment all 16 launcher tests pass.
- Two MCP tests fail only when the sandbox `GATEWAY_INTERNAL_SECRET` is inherited, because the tests set their own secret with `??=`. Unsetting it makes them pass.
- `test:launcher-ui` crash recovery waited only 10 × 350 ms. With restart backoff (200 ms doubling, max 5 restarts) the fixture was not yet marked crashed. The loop now allows 40 attempts.
