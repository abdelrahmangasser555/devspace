# Phase 7b: usage detail, quota states, workspace sleep, admin doctor

Branch `intensive-work-07b-usage-ui`. Merged `intensive-work-07-cluster-proxy` (5e4d17b) at 1e2fbc1 and `origin/intensive-work` (2b4cb08, 09 extra harnesses) at 1dbef8d.

## What shipped

- Usage app: per-provider detail from `GET /v1/usage` (one call per provider), From/To date range, Today / 7 days / 30 days presets, provider chips, provider totals and tokens in/out charts, units by app per provider.
- Quota 429s: distinct friendly banner plus one toast and a retry countdown for `allowance_exhausted` (60 s), `fair_share` (20 s) and `in_flight_limit` (5 s). A `Retry-After` header is honoured when present. The raw error chip is hidden for quota errors.
- Workspace indicator: sleeping / waking / awake from `GET /v1/workspace`, with wake progress while `POST /v1/workspace/wake` runs.
- Admin user detail, Workspace tab: "Run workspace doctor" via `POST /v1/admin/users/:id/workspace/doctor`, with repair toggle, issues, repaired folders, projects and earlier runs.
- Launcher: hands `DEVSPACE_USER_NAME` / `DEVSPACE_USER_EMAIL` to launched apps, so the Devsist sidebar shows "DevSpace Admin" instead of the raw user id. No openbot change.
- Launcher: removes `NODE_DISABLE_COMPILE_CACHE` from launched app environments so Node's module compile cache works.
- Merge fix: the five extra harnesses (documents, diagrams, data, images, audio) now start from compiled `dist/index.js`, as the cluster dependency check requires.

## Gates

| Gate | Result |
|---|---|
| lint | pass |
| typecheck | pass |
| test (all areas) | pass |
| test:brain-ui, test:studio-ui, test:ui-a11y, test:ux | pass |
| test:skills-ui | fail: first skill already installed from an earlier run, so no Install button |
| test:extra-harnesses-ui | fail: documents PDF viewer / data chart did not appear in time |
| test:launcher-ui (fixture) | pass |
| test:launcher-ui (real) | G3 Code and Devsist open and pass; fails afterwards on Devsist idle-stop |
| perf:check | bundle budgets pass; runtime skipped in practice because :1421 preview returns 404 (another checkout's server) |

## G3 Code start (real launcher test)

| Run | Cold | Warm | RSS |
|---|---|---|---|
| Before compile cache | 3,581 ms | 371 ms | 410 MB |
| After compile cache | 3,354 ms / 3,727 ms | 445 / 431 ms | 405 MB |
| Final rerun | 5,143 ms | 431 ms | 407 MB |

Cold start stays above 3 s. Direct server listen dropped from about 1.7-2.0 s to about 1.46-1.50 s with the compile cache. No t3code fork change was committed.
