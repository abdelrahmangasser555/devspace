# Phase 12: G3 Code cold open and idle RSS

Branch `intensive-work-12-g3speed` from `origin/intensive-work` (3023515). Fork work on t3code PR #2 branch `cursor/devspace-launcher-integration-8c87`.

## Pass criteria (set before changes)

| # | Criterion | Target |
|---|---|---|
| G1 | Real launcher cold open of G3 Code, dock click to external window verified (`REAL G3 Code: cold=`) | median and p95 under 3,000 ms over 5 runs |
| G2 | G3 Code idle RSS across the process tree, as reported by the real launcher test | toward 300 MB, lower than the ~405 MB baseline |
| G3 | Warm reopen of G3 Code | not worse than baseline |
| G4 | Devsist real cold open and RSS | not worse than baseline |
| G5 | t3code fork lint, type and test hooks, and its DevSpace tests | green; no em dashes in product copy |
| G6 | devspace gates: lint, typecheck, test, launcher-ui fixture and real | green |

Measurement: `DEVSPACE_LAUNCHER_REAL=1 pnpm test:launcher-ui`, 5 runs before and 5 after, median and nearest-rank p95. Profile with `--cpu-prof` and timestamps.
