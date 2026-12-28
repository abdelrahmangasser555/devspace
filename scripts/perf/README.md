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
   pnpm perf:check
   ```

   Or use `pnpm open` / `pnpm dev` if port 1421 is already served.

Results are written to `tmp/perf-report.json`.

## CI

Pull requests run the `desktop-perf` job in `.github/workflows/ci.yml` (bundles always; runtime when API + preview are started in that job).

## Update budgets

Edit `scripts/perf/budgets.json`:

| Section | What to change |
|---|---|
| `devBox.chunks` / `adminDesktop.chunks` | `maxGzipBytes` per chunk (`match` is a filename prefix under `dist/assets/`). |
| `*.totalJsGzipBytes` | Cap on sum of all `assets/*.js` gzip sizes. |
| `devBox.forbiddenChunkPatterns` | Chunk name substrings that must not appear (e.g. `echarts` in dev-box). |
| `runtime.fps.minMedian` | Minimum median idle FPS per theme (software rendering; use medians from `tmp/perf-report.json`). |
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