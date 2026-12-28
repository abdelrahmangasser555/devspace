#!/usr/bin/env node
/**
 * Desktop performance regression gate (production builds + headless Chromium).
 * See scripts/perf/README.md.
 *
 * Usage:
 *   node scripts/perf/check-desktop-perf.mjs [--skip-build] [--skip-runtime] [--compare-main]
 */
import { spawn, execSync } from "node:child_process";
import { cpSync, readdirSync, readFileSync, statSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  animationPlayState,
  launchProbeBrowser,
  measureFps,
  measureThemeFps,
  median,
  probeFpsByTheme,
  sampleMeanCpuPercent,
  signIn,
} from "./runtime-probe.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);

function flag(name) {
  return args.includes(name);
}

function arg(name, fallback) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
}

const skipBuild = flag("--skip-build");
const skipRuntime = flag("--skip-runtime");
const compareMain = flag("--compare-main");
const budgetsPath = path.resolve(ROOT, arg("--budgets", "scripts/perf/budgets.json"));
const budgets = JSON.parse(readFileSync(budgetsPath, "utf8"));

const failures = [];
const metrics = { bundles: {}, runtime: {}, baselineMain: null };

function fail(msg) {
  failures.push(msg);
  console.error(`PERF FAIL: ${msg}`);
}

function ok(msg) {
  console.log(`PERF OK: ${msg}`);
}

function gzipSize(filePath) {
  return gzipSync(readFileSync(filePath)).length;
}

async function run(cmd, cmdArgs, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, cmdArgs, { cwd: opts.cwd ?? ROOT, stdio: "inherit", shell: false, env: { ...process.env, ...opts.env } });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}`))));
  });
}

function listAssets(distDir) {
  const assets = path.join(ROOT, distDir, "assets");
  if (!statSync(assets).isDirectory()) throw new Error(`Missing assets dir: ${assets}`);
  return readdirSync(assets).filter((f) => f.endsWith(".js"));
}

async function checkAppBundle(appKey) {
  const cfg = budgets[appKey];
  if (!cfg) return;
  const assetsDir = path.join(ROOT, cfg.distDir, "assets");
  const files = listAssets(cfg.distDir);
  let totalGzip = 0;
  const byFile = {};

  for (const file of files) {
    const full = path.join(assetsDir, file);
    const gz = gzipSize(full);
    byFile[file] = gz;
    totalGzip += gz;
  }

  metrics.bundles[appKey] = { totalJsGzipBytes: totalGzip, files: byFile };

  for (const pattern of cfg.forbiddenChunkPatterns ?? []) {
    const bad = files.filter((f) => {
      const base = f.replace(/\.js$/, "").toLowerCase();
      const p = pattern.toLowerCase();
      return base === p || base.startsWith(`${p}-`) || base.includes(`-${p}-`);
    });
    if (bad.length) fail(`${appKey}: forbidden chunk(s) ${bad.join(", ")} (pattern ${pattern})`);
    else ok(`${appKey}: no forbidden chunk pattern "${pattern}"`);
  }

  for (const rule of cfg.chunks ?? []) {
    const prefix = rule.match.replace(/^\/assets\//, "");
    const file = files.find((f) => f.startsWith(prefix));
    if (!file) {
      fail(`${appKey}: chunk rule ${rule.label}: no file matching ${rule.match}`);
      continue;
    }
    const gz = byFile[file];
    if (gz > rule.maxGzipBytes) {
      fail(`${appKey}: ${rule.label} ${file} gzip ${gz} > budget ${rule.maxGzipBytes}`);
    } else {
      ok(`${appKey}: ${rule.label} ${file} gzip ${gz} <= ${rule.maxGzipBytes}`);
    }
  }

  if (cfg.totalJsGzipBytes != null && totalGzip > cfg.totalJsGzipBytes) {
    fail(`${appKey}: total JS gzip ${totalGzip} > ${cfg.totalJsGzipBytes}`);
  } else if (cfg.totalJsGzipBytes != null) {
    ok(`${appKey}: total JS gzip ${totalGzip} <= ${cfg.totalJsGzipBytes}`);
  }
}

async function measureMainBaseline(cfg) {
  const worktree = path.join(ROOT, "tmp/perf-main-worktree");
  const prDist = path.join(ROOT, "apps/dev-box/dist");
  const backupDist = path.join(ROOT, "tmp/perf-dist-pr-backup");
  const mainDist = path.join(worktree, "apps/dev-box/dist");
  try {
    rmSync(worktree, { recursive: true, force: true });
    execSync("git fetch origin main", { cwd: ROOT, stdio: "inherit" });
    execSync(`git worktree add -f "${worktree}" origin/main`, { cwd: ROOT, stdio: "inherit" });
    await run("pnpm", ["install", "--frozen-lockfile"], { cwd: worktree });
    await run("pnpm", ["--filter", "@devspace/dev-box", "build"], { cwd: worktree });

    rmSync(backupDist, { recursive: true, force: true });
    cpSync(prDist, backupDist, { recursive: true });
    rmSync(prDist, { recursive: true, force: true });
    cpSync(mainDist, prDist, { recursive: true });

    console.log("== baseline FPS (origin/main build via same :1421 preview) ==");
    const baseline = await probeFpsByTheme(cfg, cfg.baseUrl);
    metrics.baselineMain = baseline;
    for (const [theme, data] of Object.entries(baseline.fps)) {
      ok(`main ${theme} FPS median ${data.median}`);
    }

    rmSync(prDist, { recursive: true, force: true });
    cpSync(backupDist, prDist, { recursive: true });
    return baseline;
  } catch (err) {
    try {
      if (statSync(backupDist).isDirectory()) {
        rmSync(prDist, { recursive: true, force: true });
        cpSync(backupDist, prDist, { recursive: true });
      }
    } catch {
      /* ignore */
    }
    throw err;
  } finally {
    try {
      execSync(`git worktree remove -f "${worktree}"`, { cwd: ROOT, stdio: "ignore" });
    } catch {
      /* ignore */
    }
  }
}

function compareToMain(cfg, themeId, prMedian) {
  const base = metrics.baselineMain?.fps?.[themeId]?.median;
  if (base == null) return;
  const tol = cfg.fps.regressionVsMainTolerance ?? 1.5;
  const floor = base - tol;
  if (prMedian < floor) {
    fail(`${themeId} FPS median ${prMedian} regressed vs main ${base} (allowed >= ${Math.round(floor * 10) / 10})`);
  } else {
    ok(`${themeId} FPS median ${prMedian} >= main ${base} - ${tol}`);
  }
}

async function runRuntimeChecks() {
  const cfg = budgets.runtime;
  let baseline = null;
  if (compareMain) {
    baseline = await measureMainBaseline(cfg);
  }

  const { browser, page } = await launchProbeBrowser();
  try {
    const signInMs = await signIn(page, cfg);
    metrics.runtime.signInToDesktopMs = signInMs;
    if (signInMs > cfg.timings.signInToDesktopMs) {
      fail(`sign-in to desktop ${signInMs}ms > ${cfg.timings.signInToDesktopMs}ms`);
    } else {
      ok(`sign-in to desktop ${signInMs}ms <= ${cfg.timings.signInToDesktopMs}ms`);
    }

    const playVisible = await animationPlayState(page);
    if (playVisible === "running") ok("backdrop animation running while page visible");
    else if (playVisible !== "skip") fail(`expected running animations while visible, got ${playVisible}`);

    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await page.waitForTimeout(120);
    const playBlurred = await animationPlayState(page);
    if (playBlurred === "running") ok("backdrop animation still running after blur (visible tab)");
    else if (playBlurred !== "skip") fail(`expected running after blur while visible, got ${playBlurred}`);

    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForTimeout(120);
    const pausedHidden = await page.evaluate(() => document.querySelector(".ds-backdrop")?.getAttribute("data-paused"));
    if (pausedHidden === "true") ok("backdrop paused when document visibility is hidden");
    else fail(`expected data-paused=true when hidden, got ${pausedHidden}`);

    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForTimeout(120);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));

    const settingsBtn = page.getByRole("button", { name: /^open settings$/i });
    const tOpen0 = Date.now();
    await settingsBtn.click({ timeout: 8000 });
    await page.locator(".ds-app").waitFor({ state: "visible", timeout: cfg.timings.openSettingsAppMs });
    const openMs = Date.now() - tOpen0;
    metrics.runtime.openSettingsAppMsFirst = openMs;
    if (openMs > cfg.timings.openSettingsAppMs) {
      fail(`open Settings ${openMs}ms > ${cfg.timings.openSettingsAppMs}ms`);
    } else {
      ok(`open Settings ${openMs}ms <= ${cfg.timings.openSettingsAppMs}ms`);
    }

    const playWithApp = await animationPlayState(page);
    if (playWithApp === "running") ok("backdrop animation running with built-in app open");
    else if (playWithApp !== "skip") fail(`expected running with app open, got ${playWithApp}`);

    const openSamples = [openMs];
    for (let r = 1; r < cfg.timings.repeats; r++) {
      await page.keyboard.press("Escape");
      await page.waitForTimeout(400);
      const t0 = Date.now();
      await settingsBtn.click({ timeout: 8000 });
      await page.locator(".ds-app").waitFor({ state: "visible", timeout: cfg.timings.openSettingsAppMs });
      openSamples.push(Date.now() - t0);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(400);
    }
    const openMed = median(openSamples);
    metrics.runtime.openSettingsAppMs = openMed;
    if (openMed > cfg.timings.openSettingsAppMs) {
      fail(`open Settings median ${openMed}ms > ${cfg.timings.openSettingsAppMs}ms`);
    } else {
      ok(`open Settings median ${openMed}ms <= ${cfg.timings.openSettingsAppMs}ms`);
    }

    metrics.runtime.cpuPercentMean = await sampleMeanCpuPercent(browser, cfg.fps.sampleSeconds, 200);

    for (const themeId of cfg.fps.themes) {
      const { median: med, samples } = await measureThemeFps(page, cfg, themeId);
      metrics.runtime[`fps_${themeId}`] = { median: med, samples };
      const absFloor = cfg.fps.minMedianByTheme?.[themeId] ?? cfg.fps.minMedian;
      const mainMed = metrics.baselineMain?.fps?.[themeId]?.median;
      const slowRunner = mainMed != null && absFloor != null && mainMed < absFloor * 0.75;
      if (!slowRunner && absFloor != null && med < absFloor) {
        fail(`${themeId} FPS median ${med} < floor ${absFloor}`);
      } else if (!slowRunner && absFloor != null) {
        ok(`${themeId} FPS median ${med} >= floor ${absFloor}`);
      } else if (slowRunner) {
        ok(`${themeId}: slow-runner mode (main ${mainMed} < 75% of floor ${absFloor}); using main comparison only`);
      }
      if (baseline) compareToMain(cfg, themeId, med);
      const minGain = cfg.fps.minImprovementRatio?.[themeId];
      if (mainMed != null && minGain != null && med < mainMed * minGain) {
        fail(`${themeId} FPS median ${med} < ${Math.round(minGain * 1000) / 10}% of main ${mainMed}`);
      } else if (mainMed != null && minGain != null) {
        ok(`${themeId} FPS median ${med} >= ${Math.round(minGain * 1000) / 10}% of main ${mainMed}`);
      }
    }
  } finally {
    await browser.close();
  }
}

async function main() {
  console.log("== DevSpace desktop performance check ==");
  if (!skipBuild) {
    console.log("== production builds ==");
    await run("pnpm", ["--filter", "@devspace/dev-box", "build"]);
    await run("pnpm", ["--filter", "@devspace/admin-desktop", "build"]);
  }

  console.log("== bundle budgets ==");
  await checkAppBundle("devBox");
  await checkAppBundle("adminDesktop");

  if (!skipRuntime) {
    console.log("== runtime (Playwright) ==");
    const health = await fetch("http://127.0.0.1:3001/health").then((r) => r.ok).catch(() => false);
    const preview = await fetch(budgets.runtime.baseUrl).then((r) => r.ok).catch(() => false);
    if (!health || !preview) {
      fail(
        `runtime checks need API on :3001 and dev-box preview at ${budgets.runtime.baseUrl} (health=${health}, preview=${preview}). Start stack or pass --skip-runtime.`,
      );
    } else {
      await runRuntimeChecks();
    }
  }

  const reportPath = path.join(ROOT, "tmp/perf-report.json");
  mkdirSync(path.dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, JSON.stringify({ budgetsPath, metrics, failures, at: new Date().toISOString() }, null, 2));
  console.log(`Report: ${reportPath}`);

  if (failures.length) {
    console.error(`\n${failures.length} performance regression(s).`);
    process.exit(1);
  }
  console.log("\nAll performance checks passed.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});