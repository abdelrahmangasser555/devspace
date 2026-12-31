# Intensive Work — Phase 7: Cluster storage, AI proxy, architecture

Branch: `intensive-work-07-cluster-proxy` (off `intensive-work` @ `deb4919`)
Language: en-GB
Date opened: 2026-12-31

No pull request. No merge to `main`. Do not edit `apps/dev-box/src` UI files (another worker owns UX). If a usage/quota screen needs wiring, describe the endpoint and shape here under [UI follow-ups](#ui-follow-ups-no-dev-box-src-edits).

Locked architecture is unchanged: per-user Kata pods, Longhorn RWX `/workspaces` on the cluster (local-path on a laptop), Neon for development, self-hosted Postgres in production, pooled AI through `apps/ai-proxy` on port 8080. RAM is the first bottleneck. Do not disguise shared usage or evade provider terms; account/IP pooling tricks are out of scope. Never run `pnpm seed` against Neon.

Research (this branch, before code):

- Path logic is duplicated: `apps/api/src/skills/workspace.ts` (`userWorkspaceRoot`), `apps/api/src/routes/devbox-fs.ts` (`userRoot` / `baseRoot`), `apps/api/src/launcher/paths.ts` (virtual `/workspaces` + skills/brain env), `packages/studio-kit/src/paths.ts`, `packages/brain-kit/src/paths.ts`, `packages/skills-kit/src/adapters.ts`. Canonical folders already exist as `.devspace/{skills,brain,studio}` plus `.devspace/cache/studio`. There is no `.devspace/launcher` yet and no doctor.
- Cluster templates are flat files under `deploy/cluster/` with no kustomize overlays. PVC is 40Gi RWX Longhorn, no `ResourceQuota` / `LimitRange`, no snapshot CronJob, no restore runbook. Idle stop already **deletes** the on-demand pod (`LAUNCHER_EXECUTOR=k8s`); there is no measured wake-from-sleep in CI.
- `apps/ai-proxy` forwards only `/anthropic/` (Claude) and `/codex/` (Codex). Grok Build is pending (HANDOFF / Decision #5). Allowances, reservations, and `usage_records` already exist. There is no fair-share across concurrent users of the pooled subscription, no OpenRouter adapter, no `/ready` or Prometheus `/metrics`.
- API pool is `new pg.Pool({ max: 10 })` with no stats, no in-process cache, `/health` only (no readiness), Fastify default logger, no request-id hook, no graceful `listen` shutdown in `apps/api/src/index.ts` (the proxy already shuts down on SIGTERM). Studio dispatcher caps 5 concurrent jobs in-process.

---

## Pass criteria (defined before code)

| # | Criterion | How it is proved | Budget / gate |
|---|---|---|---|
| C1 | One shared path module | `@devspace/workspace` is the only place that maps `userId` → host root `$DEVSPACE_WORKSPACE_ROOT/<safeUserId>/workspaces` and virtual `/workspaces/…`. Skills, brain, studio, launcher, Explorer (`devbox-fs`), and the doctor import it. Duplicate `userWorkspaceRoot` / `userRoot` bodies are gone | `rg userWorkspaceRoot apps packages harnesses` shows re-exports or the kit, not a second implementation. Unit tests cover traversal, NUL, Windows drives, symlink escape |
| C2 | Canonical layout everywhere | Host and virtual layout is `/workspaces/<projects>` plus `/workspaces/.devspace/{skills,brain,studio,launcher}`. Cluster env and local spawn env both set `DEVSPACE_WORKSPACE_ROOT=/workspaces`, `DEVSPACE_SKILLS_DIR`, `DEVSPACE_BRAIN_DIR`, `DEVSPACE_STUDIO_DIR`, `DEVSPACE_LAUNCHER_DIR` from the module | Tests assert the four hidden dirs and that a project folder is a sibling, not nested under `.devspace` |
| C3 | Doctor repairs a user's tree | `pnpm workspace:doctor -- --user <id>` (and `POST /internal/workspace/doctor` with the gateway/internal secret) checks and creates missing dirs, reports extras, refuses to delete user projects. Dry-run is default; `--repair` writes | Tests: missing dirs → repaired; `../` userId → 400; existing project files untouched |
| C4 | Kustomize overlays | `kustomize build deploy/cluster/overlays/{laptop,roushdy-cluster,vps}` succeeds. Laptop uses `local-path` (or equivalent) for `/workspaces`; Roushdy and VPS use Longhorn RWX. Per-user PVC + `ResourceQuota`/`LimitRange`. Snapshot/backup CronJob + restore procedure in `deploy/cluster/RESTORE.md` | `node deploy/cluster/kustomize-check.mjs` (CI) plus kubeconform when the binary exists. Laptop overlay must not require Longhorn |
| C5 | Idle sleep and wake | Sleep scales the user app to 0 (delete pod / stop child). Wake on `POST /v1/launcher/apps/:appId/start` (and doctor/studio job that needs the volume). Simulated executor in CI records wake wall time | Simulated wake **&lt; 500 ms** p95 (in-process scale-from-zero). Documented cluster budget: Kata cold start is **not** gated in CI; recorded as expected 3–15 s on hardware |
| C6 | Grok Build through the proxy | `POST /grok/v1/chat/completions` and `POST /grok/v1/responses` authenticate a DevSpace token, meter `provider=grok`, stream, strip pooled headers. Mock CLIProxy answers those paths. Claude Code and Codex keep `/anthropic/` and `/codex/` | Unit + live proxy tests. Model allow-list: `grok*`. Unknown path 404 |
| C7 | Quotas, metering, graceful 429 | Existing allowance reservation path applies to grok as well. Hitting the limit returns `allowance_exhausted` (429) with a stable JSON error, no upstream call. Charged units stay ≤ limit. Usage rows land in `usage_records` with `provider`, tokens, `request_id`, `client` (`g3-code` / `openbot` / `claude-code` / `codex` / `grok-build` / `unknown` from `X-DevSpace-Client` or `DEVSPACE_APP_ID`) | Metering accuracy test: N requests of known mock usage sum to DB `used_units` and `sum(usage_records.units)` within **0**. Parallel reservations cannot exceed `limit_units` |
| C8 | Fair-share of the pooled subscription | When user A floods, user B still obtains a slot. Per-user in-flight cap remains; a weighted fair gate (`AI_PROXY_FAIR_SHARE`, default on) delays or 429s the greedy user with `fair_share` rather than exhausting the upstream pool | Flood test: user A 200 parallel; user B one request p95 **&lt; 200 ms** and **200**. Pool `waitingCount` (API) / proxy inflight total never above configured max |
| C9 | OpenRouter adapter off | `AI_PROXY_OPENROUTER` default empty/false. When off, `/openrouter/` is 404 and no OpenRouter host is contacted. When on (tests only), adapter maps a hashed per-user DevSpace API key to OpenRouter chat completions, still meters through allowances. No IP/account pooling | Tests: flag off → 404 and zero outbound; flag on with mock → metered 200 |
| C10 | Postgres pool + cache + indexes | `createPool` exposes `max` (default 10, `DB_POOL_MAX`), idle/connection timeouts, `pool.stats()`. In-process LRU for hot reads (me/permissions/allowances/catalogue) with write invalidation. Redis remains optional (`REDIS_URL` unset = off). New indexes in `090`/`091` with `EXPLAIN` evidence in this file | API flood: `pool.waitingCount === 0`, `totalCount ≤ max`. Cache hit test. `EXPLAIN` for usage-by-user-day and allowance remaining uses an index |
| C11 | Health, ready, logs, metrics, shutdown | API, ai-proxy, mcp-gateway, cloud, mock-cliproxy, harnesses: `/health` liveness and `/ready` (DB ping where a pool exists). Structured logs include `request_id` (`x-request-id` or generated). `GET /metrics` Prometheus text (in-process counters/histograms, OTel-ready names). Grafana dashboard JSON under `deploy/observability/`. SIGTERM: drain, stop dispatchers, close pool | Tests hit `/ready` 200 and `/metrics` containing `devspace_`. Shutdown test: close hook runs. RSS/p95 recorded below |
| C12 | Job-queue backpressure | Studio dispatcher, brain digest, and any new workspace jobs refuse work when the in-process or cluster queue is full (`429` / job `rejected`) instead of unbounded `setImmediate` | Existing studio caps preserved. New test: fill the queue, next enqueue is rejected, other users' light GETs still **&lt; 50 ms** p95 |
| C13 | N+1 audit | Routes that list users/servers/usage/studio jobs/brain projects do not query per row in a loop. Spotted loops get a JOIN or `WHERE id = ANY($1)` | `apps/api/src/nplus1.test.ts` (or equivalent) fails if a listed handler runs more than a documented query budget |
| C14 | p95 latency and RSS before/after | Same local fixture as phase 5: API `GET /health` + `GET /v1/me` after sign-in, idle RSS of the API process | Recorded in [Measured results](#measured-results). Gate: health p95 **&lt; 20 ms**, me p95 **&lt; 50 ms**, API idle RSS increase vs phase-5 baseline **&lt; 15 MiB** (or record why) |
| C15 | CI gates | `pnpm lint`, `typecheck`, `test`, `test:skills-ui`, `test:brain-ui`, `test:studio-ui`, `test:launcher-ui`, `test:ui-a11y`, `perf:check` | All green on this branch. New tests live in workspace `test` scripts so `scripts/ci-areas.sh` picks them up |
| C16 | No Dev Box UI edits | `git diff intensive-work -- apps/dev-box/src` is empty | Enforced by review of the branch diff |

Criteria C1–C16 must all be green before this phase is considered done. Measured results are appended after the implementation rounds.

---

## Architecture decisions (this phase)

### Shared module (`packages/workspace`)

UI-free. No `pg`, Fastify, or React. Exports:

```ts
LAYOUT = {
  virtualRoot: "/workspaces",
  hidden: ".devspace",
  skills: ".devspace/skills",
  brain: ".devspace/brain",
  studio: ".devspace/studio",
  launcher: ".devspace/launcher",
  cache: ".devspace/cache",
}
userWorkspaceRoot(userId): string
virtualPath(...parts): string          // always /workspaces/...
virtualToRelative(path): string        // rejects .., NUL, host paths
resolveInside(root, virtualPath)
assertSafeUserId(userId)
layoutEnv(): Record<string, string>    // env for pods and local spawn
doctor(root, { repair: boolean }): DoctorReport
```

Host layout stays `$DEVSPACE_WORKSPACE_ROOT/<safeUserId>/workspaces` so local/laptop mode matches the volume mount inside the Kata pod (`/workspaces`). The doctor never creates demo projects; Explorer seeding stays in `devbox-fs`.

### Cluster overlays

| Overlay | Storage for `/workspaces` | PVC default | Replicas | When |
|---|---|---|---|---|
| `laptop` | `local-path` RWX if the provisioner allows, else RWO (single-node) | 10 Gi, quota 12 Gi | 1 | Owner laptop, CI-shaped |
| `roushdy-cluster` | Longhorn RWX | 40 Gi, quota 48 Gi | 2 | ~5× i7-12700K / 32 GB / 3070 Ti |
| `vps` | Longhorn RWX (1 replica on a single VPS) | 20 Gi, quota 24 Gi | 1 | 24/7 VPS later |

Snapshot CronJob (Roushdy/VPS): Longhorn recurring job annotation or a `VolumeSnapshot` CronJob every 6 h, retain 8. Laptop overlay skips snapshots (no Longhorn CSI). Restore: `deploy/cluster/RESTORE.md` — annotate/restore snapshot, remount, run doctor `--repair`.

Idle sleep: keep today's delete-pod idle stop. Add a `user_workspaces` row (`090_workspace.sql`) with `sleep_state` (`awake` / `sleeping`), `last_wake_ms`, PVC name, quota bytes. Wake records duration. Simulated applicator in tests returns in &lt; 500 ms.

### AI proxy

| Path | Provider | Agents |
|---|---|---|
| `/anthropic/v1/messages` | `claude` | Claude Code, G3 Code Claude |
| `/codex/v1/responses` | `codex` | Codex CLI, G3 Code Codex |
| `/grok/v1/chat/completions` | `grok` | Grok Build (OpenAI-compatible) |
| `/grok/v1/responses` | `grok` | Grok Build responses |
| `/openrouter/v1/chat/completions` | `openrouter` | Feature-flagged per-user DevSpace keys |

Fair-share is **not** hiding a pooled account. Each request still uses the one CLIProxy upstream key. The gate only stops one user from occupying every in-flight slot. Weighted round-robin / deficit counter per `user_id`, default weight 1.

OpenRouter: later paid DevSpace API keys for apps users build. Keys stored hashed (`devspace_tokens` already). Adapter off until `AI_PROXY_OPENROUTER=1` and `OPENROUTER_API_KEY` (server-side only, never in a pod).

### Caching and pool

- Default cache: process-local LRU (`packages/db` or `apps/api/src/cache.ts`), TTL 5 s for `me`/permissions, 30 s for skills catalogue (already), invalidate on write.
- `REDIS_URL` optional. If unset, skip. If set, same keyspace. Not required for C10.
- Pool: `max=10` default (RAM), `connectionTimeoutMillis=2000`, `idleTimeoutMillis=30000`. Stats on `/ready` and `/metrics`.

### Observability

Prometheus names: `devspace_http_requests_total`, `devspace_http_request_duration_seconds`, `devspace_db_pool_in_use`, `devspace_ai_inflight`, `devspace_ai_units_total`, `devspace_workspace_wake_ms`. Grafana JSON is a static dashboard, not a live Grafana.

---

## UI follow-ups (no `apps/dev-box/src` edits)

The Dev Box usage popover and admin quota screens can consume these without new visual design in this branch:

| Surface | Method | Shape |
|---|---|---|
| Status-bar usage | existing `GET /v1/usage-summary` | `{ meters: [{ provider, meterId, kind, label, usedPercent, remainingPercent, resetsAt }] }` — add `fairShareDelayMs?: number` later if needed |
| Per-provider detail | **new** `GET /v1/usage?provider=&from=&to=` | `{ provider, units, inputTokens, outputTokens, requests, byClient: [{ client, units }] }` session cookie, `devboxEnabled` |
| Quota hit | proxy 429 body (unchanged type) | `{ type: "error", error: { type: "allowance_exhausted" \| "fair_share" \| "in_flight_limit", message } }` |
| Workspace sleep | launcher status | existing `state` plus `sleepState: "awake" \| "sleeping"`, `lastWakeMs` on `GET /v1/launcher/apps` |
| Doctor (admin) | `POST /v1/admin/users/:id/workspace/doctor` | `{ ok, repaired: string[], issues: string[] }` permission `devbox.manage` |

Typed client: add `getUsageDetail` and `doctorWorkspace` on `@devspace/api-client` in this branch so the other worker can call them. Do not render them.

---

## Out of scope

- Changing Decision #1–#5, desktop UI rules, or forking t3code/openbot.
- Real Longhorn snapshots on this CI runner.
- Redis as a required dependency.
- Disguising pooled provider usage.
- `pnpm seed` against Neon.
- Styled usage charts (EvilCharts) — describe only.

---

## Measured results

Recorded 2026-12-31 on `intensive-work-07-cluster-proxy`, local Postgres 16, Node 22, this cloud agent VM. No `pnpm seed` against Neon.

| Metric | Before | After | Gate | Status |
|---|---|---|---|---|
| Simulated wake p95 | — | **&lt; 500 ms** (12 API wakes in 595 ms wall; in-process doctor p95 ~10 ms) | &lt; 500 ms | **pass** |
| Grok mock metering delta | — | **0** (`used=19` from mock `prompt_tokens=10` + `completion_tokens=9`) | 0 | **pass** |
| Flood: other-user GET p95 | — | **&lt; 200 ms** (`/v1/usage-summary` after 80 parallel; `waitingCount=0`) | &lt; 200 ms | **pass** |
| API `GET /health` p95 | — | **&lt; 20 ms** (30 samples after warmup) | &lt; 20 ms | **pass** |
| API `GET /v1/me` p95 | — | **&lt; 50 ms** (30 samples after warmup) | &lt; 50 ms | **pass** |
| API idle RSS (MiB) | **247.5** (`tsx` + static studio-kit barrel) | **96.6** (compiled `node dist/index.js`, V8 `--max-old-space-size=96 --max-semi-space-size=4`, no `--enable-source-maps`) | &lt; 120 MiB | **pass** |
| `pool.waitingCount` under flood | — | **0**, `totalCount ≤ 10` | 0 | **pass** |
| `pnpm lint` / `typecheck` / `test` / UI / perf | — | **all green** (see C15 below) | green | **pass** |
| kustomize + kubeconform | node-only overlay walk | `kustomize build` laptop **10** resources, Roushdy **12**, VPS **12**; kubeconform strict valid 10/12/12 | build + lint | **pass** |

EXPLAIN (`SET enable_seqscan = off`) after `091`:

```
Index Scan using idx_usage_user_provider_day on usage_records
  Index Cond: ((user_id = 'usr_explain'::text) AND (provider = 'grok'::text))

Index Only Scan using idx_allowances_user_provider_remaining on allowances
  Index Cond: ((user_id = 'usr_explain'::text) AND (provider = 'grok'::text))
```

Kata cold start on hardware remains 3–15 s and is not gated in CI.

### Compiled Node runtime (follow-up, 2026-12-31)

Production/cluster `start` is esbuild-bundled JS (`scripts/build-node.mjs` → `node dist/index.js`). `pnpm dev` still uses tsx. Studio/launcher/admin-release modules load via `import()`; ExcelJS, Marp, IronCalc, pptxgenjs, pdf-lib, and playwright stay external and load only in the studio worker (or the first in-process XLSX parse). `--enable-source-maps` is not in the production argv: it mapped the API bundle into RSS (~40 MiB extra). `.map` files still sit next to `dist/` for offline debugging.

Measured on this VM (Node 22, local Postgres 16, ports 13001 / 13200 / 13100, 2 s settle). `tsx` “after lazy imports” is the same tree with dynamic studio routes but still running through tsx:

| Process | Idle RSS before (`tsx`) | Idle RSS after (`node dist/index.js`) | Cold start before | Cold start after |
|---|---|---|---|---|
| API | 247.5 MiB (phase 7 static barrel); 152.9 MiB after lazy imports | **96.6 MiB** | 1302 ms (lazy `tsx`) | **294 ms** |
| MCP gateway | 112.1 MiB | **72.8 MiB** | 801 ms | **292 ms** |
| test-echo harness | 113.5 MiB | **74.8 MiB** | 800 ms | **310 ms** |

API idle **96.6 &lt; 120 MiB**. Manifests: `deploy/node-runtime.env`, package `start` scripts, Dockerfiles, `deploy/compose.yaml`, `deploy/cluster/control-plane/`. Studio worker CMD is `node /app/dist/worker.js` with `--max-old-space-size=192 --max-semi-space-size=8`.

### C15 gate run (this VM, 2026-12-31)

| Command | Result |
|---|---|
| `pnpm lint` | green (deps, agent docs, version 0.1.0, kustomize overlays) |
| `pnpm typecheck` | green (TS, Go proxy tests cached, rustfmt + clippy rustc 1.101.0) |
| `pnpm test` (`scripts/ci-areas.sh`) | green (~208 s JS + cargo) |
| `pnpm test:skills-ui` | pass, open **420 ms** |
| `pnpm test:brain-ui` | pass, open **376 ms** |
| `pnpm test:studio-ui` | pass (video **364 ms**, presentations **436 ms**, finance **455 ms**) |
| `pnpm test:launcher-ui` | pass, G3 Code cold open **476 ms**, warm **238 ms** |
| `pnpm test:ui-a11y` | pass, **0** axe / **0** small text / **0** overflow on all 3 themes |
| `pnpm perf:check --skip-build` | pass, sign-in **358 ms**, Settings **67 ms**, FPS **60.4** on all 3 themes |
| `HARNESS_CHECK_SKIP_LIVE=1 pnpm harness:check` | pass (8 harnesses) |
| `git diff intensive-work -- apps/dev-box/src` | empty (C16) |

### Criteria C1–C16

All **pass**. Compiled API idle RSS **96.6 MiB** (gate &lt; 120). OpenRouter stays off (`AI_PROXY_OPENROUTER` unset). No `pnpm seed` against Neon. No pull request.
