# Intensive Work — Phase 5: Native G3 Code and Devsist launcher (backend)

Branch: `intensive-work-05-launcher` (off `intensive-work` @ `829a099`)
Language: en-GB
Date opened: 2026-12-31

No styled dock or window UI. No visual design. No changes to the `t3code` or `openbot` forks. One launcher service so the later Dev Box dock can start, stop, and embed G3 Code and Devsist as first-class native-feeling apps, per user, with zero cost when unused.

Research (this branch, before code):

- Dock tiles `g3-code` and `openbot` are already `kind: "external"` in `apps/dev-box/src/desktop-apps.tsx`. Quick Launch widgets call `openApp("g3-code")` / `openApp("openbot")`. The shared shell records launched external ids; it does not spawn a process.
- `GET /v1/devbox/connections` currently returns `bridges[].status = "unavailable"` with detail *"Native launcher is not wired yet"*.
- Explorer still prints a notice that G3 Code opens as a native app once the launcher is wired.
- Cluster templates `deploy/cluster/pods/t3code.yaml` and `pods/openbot.yaml` are on-demand Kata pods with a `DEVSPACE_TOKEN` secret, `/home/devspace` RWO disk, 512 Mi request / 2 Gi limit. They do not yet mount `/workspaces`, expose readiness, or set skills/brain/MCP env.
- Decision #1: managed native windows via Tauri. Decision #2: shared Longhorn RWX `/workspaces`. This phase is the API, supervisor, contracts, typed client, and cluster plumbing those windows will call. Styled windows stay a later pass.

---

## Pass criteria (defined before code)

| # | Criterion | How it is proved | Budget / gate |
|---|---|---|---|
| C1 | Cold start to ready, per app | API test starts the local fixture (stand-in for G3 Code on **3773** / Devsist on **3198** when free, else an allocated loopback port). Times wall from `POST /start` until `state = ready` and `GET /health` 200 | **&lt; 3 s** each. Measured and recorded below |
| C2 | Warm reopen | With the app already `ready`, 20 `POST /start` calls (and a status poll) reuse the same session | **&lt; 300 ms** p95. Same `session.id` and `pid` |
| C3 | Idle stop, zero cost unused | Start, then wait past `LAUNCHER_IDLE_MS` with no touch. Inspect process list / supervisor snapshot | **0** child processes for that user+app. `state = stopped`. Idle RAM of the launcher with no sessions: **0** extra app processes, **0** `setInterval` pollers |
| C4 | No duplicate instances under 20 concurrent opens | 20 parallel `POST /start` for the same user+app | Exactly **1** pid / session. All 20 responses share that session |
| C5 | Crash detection and restart with backoff | Fixture `POST /crash` (or kill). Supervisor restarts with exponential backoff, then marks `crashed` after the cap | Restart delays **≥** configured backoff. After max restarts: `state = crashed`, no tight loop. Recorded delays |
| C6 | Flood / rate-limit / DB pool | Tight loop of thousands of start/status calls as user A; user B lists apps. Inspect pool | Flooding user gets **429**. Other-user list p95 **&lt; 50 ms**. `pool.waitingCount === 0`, `totalCount ≤ 10` |
| C7 | Security | Token scope/expiry, cross-user, leakage, path confinement | **401** without session. **404** on another user’s session id. Expired / consumed ticket **401**. Ticket never in query, `Location`, or log lines. Deep-link `../` **400**. Fixture env token file mode **0600** |
| C8 | Readiness before the UI is told to show a window | `POST /start` does not return `ready` until the probe succeeds. Starting clients poll `GET /status` (backoff) or `GET /events` (SSE) | Response `state` is `starting` until probe; then `ready` with `origin` + `embedUrl` (no secret in the URL) |
| C9 | Logs tail + version | `GET /logs?lines=` returns a ring buffer. `GET /status` includes `version` from the release channel / env | Logs do not contain `dsh_` / `dsp_` secrets. Version string present |
| C10 | RAM per running app and idle | Sample child `VmRSS` (Linux) after ready; sample again with both apps stopped | Running fixture RSS recorded (MiB). Idle: **0** app processes. API heap increase with supervisor empty **&lt; 20 MiB** |
| C11 | Skills / brain / MCP wiring | Spawned env (and cluster templates) include skills, brain, workspace, and MCP gateway paths | Local env and rendered YAML contain `/workspaces/.devspace/skills`, `/workspaces/.devspace/brain`, MCP gateway URL. Start/stop posts `POST /v1/brain/events` (`g3_session` / `harness`) with an idempotency key |
| C12 | CI gates still pass | `pnpm lint`, `typecheck`, `test`, `test:skills-ui`, `test:brain-ui`, `test:studio-ui`, `test:ui-a11y`, `perf:check` | Same commands CI already runs. New tests live in workspace `test` scripts so `scripts/ci-areas.sh` picks them up |

Criteria C1–C12 must all be green before this phase is considered done. Measured results are appended in [Measured results](#measured-results) after the implementation rounds.

---

## Architecture decisions

### What this phase builds (and what it does not)

**Builds:** launcher supervisor in `apps/api`, contracts, typed client, Postgres rows, local process spawn, cluster templates, short-lived handoff tickets, deep-link confinement, SSE/poll status, flood/security/perf tests.

**Does not build:** styled Dev Box windows, Tauri `WebviewWindow` chrome, mockups. A later UI pass consumes the client below. The only HTML is an **unstyled fixture** used in tests and local/dev when the real G3 Code / Devsist binaries are not on `PATH`.

**Does not modify forks.** Required fork work is listed at the bottom.

### App ids

Canonical ids match the dock: `g3-code` and `openbot`. Aliases `t3code` → `g3-code`, `devsist` → `openbot`. Admin release rows already accept both `g3-code` and `t3code`.

| App | Default local port | Cluster pod | Health |
|---|---|---|---|
| G3 Code | 3773 | `t3code-USER_ID` | `GET /health` → 200 `{ ok: true }` |
| Devsist | 3198 | `openbot-USER_ID` | same (account API remains 3198 when that port is free) |

If the preferred port is taken, allocate an ephemeral `127.0.0.1` port. Cluster pods keep the preferred port inside the pod; the later native shell forwards localhost.

### Local / cluster executors

`LAUNCHER_EXECUTOR` (same idea as `STUDIO_EXECUTOR`):

| Value | When | What happens |
|---|---|---|
| `local` | laptop / CI | Spawn a child. Prefer `DEVSPACE_G3_CODE_BIN` / `DEVSPACE_DEVSIST_BIN` when set and executable. Otherwise spawn the unstyled fixture (`apps/api/src/launcher/fixture-app.mjs`). `cwd` is the user’s workspace root (`$DEVSPACE_WORKSPACE_ROOT/<userId>/workspaces`, virtual `/workspaces`) |
| `k8s` | cluster | Render `deploy/cluster/pods/*.yaml` and apply through an injected applicator. The API process does **not** shell out to `kubectl` by default (fail closed, same as studio). Idle stop deletes the on-demand pod |
| `inline` | unit tests that must not spawn | Mark ready without a child. Crash/idle/RAM tests use `local` |

No `setInterval` while no sessions exist. Each **running** session may hold one `setTimeout` for idle stop and one for crash backoff. When the last session stops, those timers are cleared. Zero cost unused.

### Single instance

In-memory start lock keyed by `userId + appId`. Concurrent `POST /start` await the same promise. Postgres unique partial index on live rows (`starting` / `ready` / `unhealthy`) is the durable guard. Double-click and a 20-way flood both collapse to one child.

### Idle stop

Default idle **5 minutes** (`LAUNCHER_IDLE_MS`, overridable). Any start, status (when `touch=1`), open, or `POST /touch` resets the timer. When it fires: SIGTERM, wait 2 s, SIGKILL, persist `stopped`, brain event, drop the runtime. Tests set `LAUNCHER_IDLE_MS` to a few hundred milliseconds.

### Crash restart

On unexpected exit: `unhealthy`, then restart after `LAUNCHER_BACKOFF_MS * 2^n` (default 200 ms, cap 5 s), max **5** restarts, then `crashed` and stop. Expected stop (API stop / idle) does not restart.

### Readiness

Poll `GET {origin}/health` until 200 or `LAUNCHER_READY_MS` (default 3000). The start handler waits for ready before returning `state: "ready"`. Clients that open a window early must still honour `starting` and wait on status/SSE.

### Auth / SSO hand-off

The user’s DevSpace **session cookie or `dsp_` bearer** authorises launcher routes (`devboxEnabled` required). The embedded app never receives the password and never receives a token in a URL.

1. `POST /start` (or `/handoff` on a live session) mints a **one-time** ticket `dsh_…`, stores **only the SHA-256 hash**, TTL **60 s**, bound to `userId`, `appId`, `sessionId`, and `origin`.
2. The secret is returned **once** in the JSON body as `handoff.ticket`, plus `handoff.header = { name: "Authorization", value: "Bearer <ticket>" }` for Tauri to inject into the webview.
3. `embedUrl` is `origin` plus an optional deep-link path — **no query token**.
4. The fixture (and, after the fork change, G3 Code / Devsist) consume the ticket at `POST /internal/launcher/handoff/consume` (or their own handshake that calls it). Consume is single-use. Expired / wrong user / wrong origin → **401**.
5. The long-lived pod `DEVSPACE_TOKEN` stays in the Kubernetes secret as today. Local spawn writes the handoff secret to a **0600** file and sets `DEVSPACE_TOKEN_FILE` (optional `DEVSPACE_TOKEN` for fork compatibility). Logs redact `dsh_`, `dsp_`, `Authorization`, and `ticket`.

Frame / CSP: the fixture sends `Content-Security-Policy: frame-ancestors 'self' <dev-box origins>` and `X-Frame-Options` is **not** `DENY` for those ancestors. CORS for the API stays the existing desktop origins (`1420`/`1421`). The dock must not put the ticket in `window.location`.

Deep links (path confinement: virtual `/workspaces`, no `..`, NUL, or host paths):

```json
{ "kind": "folder" | "file" | "project", "path": "/workspaces/foo" }   // G3 Code
{ "kind": "chat", "chatId": "cht_…" }                                 // Devsist
```

### Skills, brain, MCP

Spawn env and cluster templates:

```
DEVSPACE_WORKSPACE_ROOT=/workspaces
DEVSPACE_SKILLS_DIR=/workspaces/.devspace/skills
DEVSPACE_BRAIN_DIR=/workspaces/.devspace/brain
DEVSPACE_MCP_GATEWAY_URL=http://127.0.0.1:3200/mcp   # cluster: mcp-gateway.devspace.svc:3200
DEVSPACE_AI_PROXY_URL=…                              # already present on pods
```

On session start and stop the supervisor appends a brain event (`kind: "g3_session"` for G3 Code, `"harness"` for Devsist) with `idempotencyKey = sessionId:start|stop`. Failures to write the brain must not fail the launcher call (volume may be unmounted).

### Postgres (range 080–089)

- `launcher_sessions` — one row per start; unique live `(user_id, app_id)`
- `launcher_handoff_tokens` — hash, expiry, consumed_at
- `launcher_audit` — actor, action, redacted detail

API pool stays `max: 10`. Rate limits run **before** `pool.query`: 60 start/stop/open/handoff per user per minute; 600 status/health/log reads per minute; 8 global in-flight starts; 1 in-flight start per user (the lock).

### Cluster manifests

Keep two on-demand Kata pods. Add:

- Longhorn **RWX** StorageClass + `user-USER_ID-workspaces` PVC mounted at `/workspaces` (home disk stays RWO at `/home/devspace`)
- `readinessProbe` HTTP `/health`
- skills / brain / MCP / workspace env
- existing CPU/memory requests and limits
- `devspace.io/on-demand: "true"` unchanged

The API never applies Jobs/Pods unless an applicator is injected (`LAUNCHER_EXECUTOR=k8s`).

### Status stream (no infinite loops)

- `GET /v1/launcher/apps` and `GET /v1/launcher/apps/:appId` — snapshot
- `GET /v1/launcher/apps/:appId/events` — SSE (`text/event-stream`), one event on each state change, heartbeat comment every 15 s while connected. The client **must** close the EventSource when the window closes.
- Polling fallback: `starting` → 250 ms, 500 ms, 1 s, 2 s (cap); `ready` → 5 s; `stopped`/`crashed` → stop polling.

Typed client: `subscribeLauncherApp(appId, { onEvent, signal })` uses SSE when `EventSource` exists, otherwise the backoff poll. Never a `while (true)` without a delay and an `AbortSignal`.

---

## API the dock / window UI should use

Typed client: `createApiClient(transport)` in `@devspace/api-client` (methods on the launcher client). Contracts in `@devspace/contracts` (`packages/contracts/src/launcher.ts`).

Auth: session cookie **or** DevSpace bearer token (`dsp_…`). User routes require `devboxEnabled`. Consume route is the running app proving a ticket (hash lookup, no user session).

Errors: `{ error: string, code?: string }`. Codes: `sign_in_required` (401), `not_found` (404), `rate_limited` (429), `unready` (503), `invalid_path` (400), `handoff_expired` (401), `handoff_consumed` (401), `crashed` (409 on start after cap unless `retry: true`).

### Endpoints

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/v1/launcher/apps` | | `{ apps: LauncherAppStatus[] }` |
| GET | `/v1/launcher/apps/:appId` | `?touch=1` optional | `{ app: LauncherAppStatus }` |
| POST | `/v1/launcher/apps/:appId/start` | `{ open?: LauncherOpenRequest, retry?: boolean }` | `{ app, handoff: LauncherHandoff }` |
| POST | `/v1/launcher/apps/:appId/stop` | `{}` | `{ app }` |
| POST | `/v1/launcher/apps/:appId/touch` | `{}` | `{ app }` — reset idle |
| POST | `/v1/launcher/apps/:appId/open` | `LauncherOpenRequest` | `{ app, accepted: true }` |
| POST | `/v1/launcher/apps/:appId/handoff` | `{}` | `{ handoff }` — new ticket, live session only |
| GET | `/v1/launcher/apps/:appId/health` | | `{ ok, ready, origin }` |
| GET | `/v1/launcher/apps/:appId/logs?lines=100` | | `{ lines: string[] }` |
| GET | `/v1/launcher/apps/:appId/events` | SSE | `data: LauncherAppStatus` |
| GET | `/v1/launcher/apps/:appId/metrics` | | `{ rssBytes, pid, idle: boolean }` |
| POST | `/internal/launcher/handoff/consume` | `{ ticket }` or `Authorization: Bearer dsh_…` | `{ userId, appId, sessionId, origin, env }` |

### Shapes the UI needs

```ts
type LauncherAppId = "g3-code" | "openbot";

type LauncherState =
  | "stopped"
  | "starting"
  | "ready"
  | "unhealthy"
  | "stopping"
  | "crashed";

type LauncherAppStatus = {
  id: LauncherAppId;
  name: string;                 // "G3 Code" | "Devsist"
  state: LauncherState;
  sessionId: string | null;
  origin: string | null;        // http://127.0.0.1:PORT — window URL, no secret
  embedUrl: string | null;
  port: number | null;
  pid: number | null;
  version: string | null;
  ready: boolean;
  lastError: string | null;
  restartCount: number;
  rssBytes: number | null;
  lastActivityAt: string | null;
  idleTimeoutMs: number;
};

type LauncherHandoff = {
  ticket: string;               // once; never log, never put in a URL
  expiresAt: string;
  origin: string;
  embedUrl: string;
  frameAncestors: string[];
  header: { name: "Authorization"; value: string };
};

type LauncherOpenRequest =
  | { kind: "folder" | "file" | "project"; path: string }
  | { kind: "chat"; chatId: string };

type LauncherError = {
  error: string;
  code?:
    | "sign_in_required"
    | "not_found"
    | "rate_limited"
    | "unready"
    | "invalid_path"
    | "handoff_expired"
    | "handoff_consumed"
    | "crashed";
};
```

### Client functions

| Method | Maps to |
|---|---|
| `listLauncherApps()` | GET `/v1/launcher/apps` |
| `getLauncherApp(appId, opts?: { touch?: boolean })` | GET status |
| `startLauncherApp(appId, body?)` | POST start — wait until ready or `starting`+subscribe |
| `stopLauncherApp(appId)` | POST stop |
| `touchLauncherApp(appId)` | POST touch |
| `openLauncherApp(appId, body)` | POST open (deep link) |
| `createLauncherHandoff(appId)` | POST handoff |
| `getLauncherHealth(appId)` | GET health |
| `getLauncherLogs(appId, lines?)` | GET logs |
| `getLauncherMetrics(appId)` | GET metrics |
| `subscribeLauncherApp(appId, { onEvent, signal })` | SSE, else poll with backoff |

Dock flow:

1. Click G3 Code / Devsist → `startLauncherApp(id)`.
2. If `app.state !== "ready"`, `subscribeLauncherApp` until `ready` or `crashed` (abort on unmount).
3. Open the native window at `handoff.embedUrl` with `handoff.header` injected. Never `embedUrl + "?token="`.
4. While the window is focused, `touchLauncherApp` on a slow interval (e.g. 60 s) or pass `touch=1` on status polls.
5. Close / dock toggle → `stopLauncherApp` **or** let idle timeout reap it.
6. Deep link from Explorer → `startLauncherApp("g3-code", { open: { kind: "file", path } })`.

---

## Fork changes (not done here)

Documented only. Do **not** land these in `t3code` / `openbot` from this branch.

### G3 Code (`abdelrahmangasser555/t3code`, `devspace` branch)

1. Accept the DevSpace handoff ticket from `Authorization: Bearer dsh_…` or `DEVSPACE_TOKEN_FILE` (0600). Exchange via `POST /internal/launcher/handoff/consume`. **Never** read a token from the query string or hash.
2. Expose `GET /health` (and keep the UI origin that the launcher probes) so readiness is real, not a sleep.
3. Pooled Claude/Codex: `--add-dir /workspaces` (or equivalent) so a session whose cwd is a project still sees `/workspaces/.claude/skills` and `/workspaces/.agents/skills`.
4. Honour `DEVSPACE_SKILLS_DIR`, `DEVSPACE_BRAIN_DIR`, `DEVSPACE_MCP_GATEWAY_URL`, `DEVSPACE_WORKSPACE_ROOT=/workspaces`.
5. On thread/session start and finish, `POST /v1/brain/events` with `kind: "g3_session"`, project slug, one-line outcome, `idempotencyKey` = thread id (or accept the launcher’s start/stop events as sufficient).
6. Deep link: open a folder/file/project under `/workspaces` when the launcher POSTs `/open` (or an equivalent local IPC). Follow skills/brain **symlinks**.
7. CSP `frame-ancestors` (or Tauri webview) must allow the Dev Box origin (`http://127.0.0.1:1421` locally; the signed desktop origin in production).

### Devsist (`abdelrahmangasser555/openbot`, `devspace` branch)

1. Same handoff consume path as G3 Code. Account API stays on **3198** when that is the bound port.
2. Process `cwd` `/workspaces`. Follow existing `.agents/skills` and `.claude/skills` **symlinks** (do not copy).
3. Honour the same `DEVSPACE_*` env vars. Connect MCP at `DEVSPACE_MCP_GATEWAY_URL`.
4. `GET /health` for the launcher probe.
5. Deep link: open a chat by id.
6. Same CSP / frame-ancestors (or native window) rules.
7. Optional: post `kind: "harness"` brain events on assistant session start/stop if the launcher events are not enough.

Until those land, this repo’s **fixture** implements health, consume, CSP, `/open`, and env so the API and tests are complete.

---

## Implementation order

1. This criteria document (this commit).
2. Contracts + migration `080`.
3. Supervisor, fixture, rate limits, handoff, routes, typed client.
4. Cluster RWX `/workspaces`, probes, env; `render.mjs` + check tests.
5. Wire `GET /v1/devbox/connections` bridges to live launcher status (cheap).
6. Security, flood, idle, crash, RAM, timing tests. Iterate until C1–C12 pass.
7. Docs (`AGENTS.md`, `docs/decisions.md`, `docs/architecture.md`, `CHANGELOG.md`, `docs/api-permissions.md`, area notes).

---

## Measured results

Recorded after implementation on this branch (local Postgres 16, Node 22, this VM). API pool `max: 10`. Times are the **fixture** (unstyled stand-in); real G3 Code / Devsist binaries are not in this repo. `pnpm test` log for C1–C11; gates for C12.

| Criterion | Result | Evidence |
|---|---|---|
| C1 cold start | **pass** | Fixture `POST /start` until `state=ready` + `/health` 200: **g3-code 92 ms**, **openbot 67 ms** (both ≪ 3 s). Isolated rerun 113 ms / 70 ms |
| C2 warm reopen | **pass** | 20 `POST /start` reused the same `sessionId` and `pid`. **p95 = 6 ms** (samples 2–10 ms). Isolated rerun p95 14 ms |
| C3 idle stop | **pass** | After `LAUNCHER_IDLE_MS` override 250 ms: **0** child pids, `state=stopped`, `launcherIdleSnapshot().hasInterval === false`, `running=0` |
| C4 20 concurrent opens | **pass** | 20 parallel `POST /start` for Devsist: **1** pid, **1** `sessionId`, all HTTP 200 |
| C5 crash backoff | **pass** | Fixture `POST /crash`. First restart **167 ms** (≥ 80 ms backoff). After cap: `state=crashed`, `restartCount=2`. Bare `POST /start` then **409**; `retry: true` starts again |
| C6 flood / pool | **pass** | User A: **start429=21**, **start200=59**, **read429=100**. User B list **p95 = 1.44 ms** (≪ 50 ms). `waitingCount=0`, `totalCount=10` |
| C7 security | **pass** | Unauthenticated **401**. Other user sees `stopped` / `origin=null`. Consumed ticket **401** `handoff_consumed`. `../` and `/etc/passwd` **400**. Ticket absent from `embedUrl`, logs, and query (fixture URL `?token=` **400**). Token file mode **0600** |
| C8 readiness | **pass** | `POST /start` returns only after probe; `state=ready`, `origin` set, `embedUrl` has no secret |
| C9 logs / version | **pass** | Logs include `fixture ready`; no `dsh_` / `dsp_`. Status `version` present (`dev` unless `DEVSPACE_*_VERSION` is set) |
| C10 RAM | **pass** | Running fixture **rssBytes=63 127 552 (~60.2 MiB)**. After stop: `idle=true`, `pid=null`, **0** app processes. API heap delta with supervisor empty **1.71 MiB** (≪ 20 MiB) |
| C11 skills/brain/MCP | **pass** | Consume `env`: `DEVSPACE_SKILLS_DIR=/workspaces/.devspace/skills`, `DEVSPACE_BRAIN_DIR=/workspaces/.devspace/brain`, MCP URL matches `:3200/mcp`. Start/stop write `g3_session` rows with idempotency key. Cluster YAML + `check.test.mjs` assert the same paths and `/health` probes |
| C12 CI gates | **pass** | `pnpm lint` green. `pnpm typecheck` green (TS, Go, rustfmt, clippy on rustc 1.101.0). `pnpm test` (`scripts/ci-areas.sh`) API **113** tests including launcher; cargo workspace green. `test:skills-ui` open **386 ms**. `test:brain-ui` all checks. `test:studio-ui` all checks. `test:ui-a11y` 0 axe / 0 small text / 0 overflow. `perf:check --skip-build` sign-in **306 ms**, Settings **65.5 ms**, FPS **60.4 / 60.4 / 60**. `test:brain-ui` added to `.github/workflows/ci.yml`. New tests are workspace `test` scripts so `scripts/ci-areas.sh` picks them up |

### RAM note

The ~60 MiB RSS is the **Node fixture**, not G3 Code or Devsist. Real app RSS must be re-measured when `DEVSPACE_G3_CODE_BIN` / `DEVSPACE_DEVSIST_BIN` point at the forks. Idle cost with no sessions is **0** extra processes and **0** `setInterval` pollers (idle uses per-session `setTimeout` only; SSE heartbeats exist only while a client is connected).

### Not in this phase (by design)

- Styled dock / Tauri `WebviewWindow` chrome — later UI pass consumes the client below.
- Fork source changes — listed in the fork-change list. Until those land, local/dev and CI use the fixture.
- Live `kubectl` apply — `LAUNCHER_EXECUTOR=k8s` is **fail-closed** (503) unless a process injects an applicator. Pod templates in `deploy/cluster/pods` are ready to apply.
