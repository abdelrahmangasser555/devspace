# Desktop performance regression checks

These gates keep the DevSpace OS shell fast on software-rendered Chromium (CI and low-GPU laptops). They use **production builds**, **gzip bundle budgets**, and **headless Playwright** measurements with medians across repeated samples.

## Run locally

Prerequisites: Node 22, pnpm, Playwright Chromium (`pnpm exec playwright install chromium`), Postgres + API for runtime checks.

1. Build and check bundles only (no server):

   ```bash
   node scripts/perf/check-desktop-perf.mjs --skip-runtime
   ```

2. Full check (recommended before updating budgets):

   ```bash
   # Terminal A — API + preview (after migrate/create-admin)
   pnpm --filter @devspace/api start
   pnpm --filter @devspace/dev-box exec vite preview --host 127.0.0.1 --port 1421

   # Terminal B
   pnpm perf:check -- --compare-main
   ```

   Or use `pnpm open` / `pnpm dev` if port 1421 is already served.

Results are written to `tmp/perf-report.json` (includes `baselineMain` when `--compare-main` is used).

## CI

`lint-types-test` runs `node scripts/perf/check-desktop-perf.mjs --skip-build --compare-main` after starting API + dev-box preview on port 1421. The script builds `origin/main` in a git worktree, temporarily swaps `apps/dev-box/dist` with that build on the **same preview**, records baseline FPS, restores the PR dist, then requires the PR run to meet per-theme floors and stay within `runtime.fps.regressionVsMainTolerance` of main on the same runner.

## Update budgets

Edit `scripts/perf/budgets.json`:

| Section | What to change |
|---|---|
| `devBox.chunks` / `adminDesktop.chunks` | `maxGzipBytes` per chunk (`match` is a filename prefix under `dist/assets/`). |
| `*.totalJsGzipBytes` | Cap on sum of all `assets/*.js` gzip sizes. |
| `devBox.forbiddenChunkPatterns` | Chunk name substrings that must not appear (e.g. `echarts` in dev-box). |
| `runtime.fps.minMedianByTheme` | Minimum median idle FPS per theme (`gaming`, `sketchbook`, `studio`). |
| `runtime.fps.regressionVsMainTolerance` | Allowed FPS drop vs `origin/main` measured in the same CI job. |
| `runtime.timings.*` | Upper bounds for sign-in → desktop and opening Settings. |

After intentional perf work, bump budgets only with measured values from `tmp/perf-report.json` on Linux + production build, not dev mode.

## Verify the gate catches regressions

```bash
# Tighten a budget temporarily
node -e "
const fs=require('fs');
const p='scripts/perf/budgets.json';
const b=JSON.parse(fs.readFileSync(p));
b.devBox.chunks[0].maxGzipBytes=1000;
fs.writeFileSync(p,JSON.stringify(b,null,2));
"
node scripts/perf/check-desktop-perf.mjs --skip-runtime --skip-build
# restore budgets.json from git when done
```

## Ad-hoc FPS probe

```bash
node scripts/measure-desktop-perf.mjs --url http://127.0.0.1:1421 --theme gaming --seconds 5
```