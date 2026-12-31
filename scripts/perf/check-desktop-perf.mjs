#!/usr/bin/env node
/**
 * Desktop performance regression gate (production builds + headless Chromium).
 * Reads budgets from scripts/perf/budgets.json — see scripts/perf/README.md.
 *
 * Usage:
 *   node scripts/perf/check-desktop-perf.mjs [--skip-build] [--skip-runtime] [--budgets path]
 */
import { spawn } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "playwright";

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
const budgetsPath = path.resolve(ROOT, arg("--budgets", "scripts/perf/budgets.json"));
const budgets = JSON.parse(readFileSync(budgetsPath, "utf8"));

const failures = [];
const metrics = { bundles: {}, runtime: {} };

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

function median(nums) {
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

async function measureFps(page, seconds) {
  return page.evaluate(async (sec) => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    let frames = 0;
    const start = performance.now();
    const end = start + sec * 1000;
    await new Promise((resolve) => {
      function tick(now) {
        frames++;
        if (now < end) requestAnimationFrame(tick);
        else resolve();
      }
      requestAnimationFrame(tick);
    });
    return (frames / sec);
  }, seconds);
}

async function signIn(page, cfg) {
  await page.goto(cfg.baseUrl, { waitUntil: "domcontentloaded", timeout: 60_000 });
  const email = page.getByLabel(/^email$/i);
  if (await email.count()) {
    await email.fill(cfg.adminEmail);
    await page.locator('input[type="password"]').fill(cfg.adminPassword);
    const btn = page.getByRole("button", { name: /sign in/i });
    const t0 = Date.now();
    await btn.click();
    await page.locator(".ds-desktop").waitFor({ state: "visible", timeout: cfg.timings.signInToDesktopMs });
    return Date.now() - t0;
  }
  await page.locator(".ds-desktop").waitFor({ state: "visible", timeout: cfg.timings.signInToDesktopMs });
  return 0;
}

async function runRuntimeChecks() {
  const cfg = { ...budgets.runtime, baseUrl: process.env.DEVBOX_URL || budgets.runtime.baseUrl };
  const browser = await chromium.launch({
    headless: true,
    args: ["--disable-gpu", "--disable-dev-shm-usage", "--no-sandbox"],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript((apiUrl) => {
      sessionStorage.setItem("devspace.boot.played.v1", "1");
      if (apiUrl) localStorage.setItem("devspace-dev-box-api", apiUrl);
    }, process.env.DEVSPACE_API_URL || "");

  try {
    const signInMs = await signIn(page, cfg);
    metrics.runtime.signInToDesktopMs = signInMs;
    if (signInMs > cfg.timings.signInToDesktopMs) {
      fail(`sign-in to desktop ${signInMs}ms > ${cfg.timings.signInToDesktopMs}ms`);
    } else {
      ok(`sign-in to desktop ${signInMs}ms <= ${cfg.timings.signInToDesktopMs}ms`);
    }

    const playVisible = await page.evaluate(() => {
      const el = document.querySelector(".ds-fan-rotor, .ds-sketch-pinwheel");
      if (!el) return "skip";
      return getComputedStyle(el).animationPlayState;
    });
    if (playVisible === "running") ok("backdrop animation running while page visible");
    else if (playVisible !== "skip") fail(`expected running animations while visible, got ${playVisible}`);

    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await page.waitForTimeout(120);
    const playBlurred = await page.evaluate(() => {
      const el = document.querySelector(".ds-fan-rotor, .ds-sketch-pinwheel");
      if (!el) return "skip";
      return getComputedStyle(el).animationPlayState;
    });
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
    await settingsBtn.click({ timeout: 8000 });
    await page.locator(".ds-app").waitFor({ state: "visible", timeout: cfg.timings.openSettingsAppMs });
    const playWithApp = await page.evaluate(() => {
      const el = document.querySelector(".ds-fan-rotor, .ds-sketch-pinwheel");
      if (!el) return "skip";
      return getComputedStyle(el).animationPlayState;
    });
    if (playWithApp === "running") ok("backdrop animation running with built-in app open");
    else if (playWithApp !== "skip") fail(`expected running with app open, got ${playWithApp}`);

    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);

    const openSamples = [];
    for (let r = 0; r < cfg.timings.repeats; r++) {
      const settingsBtnLoop = page.getByRole("button", { name: /^open settings$/i });
      const t0 = Date.now();
      await settingsBtnLoop.click({ timeout: 8000 });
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

    for (const themeId of cfg.fps.themes) {
      await page.evaluate((id) => {
        document.documentElement.setAttribute("data-theme", id);
        const key = "devspace.desktop.prefs.dev-box";
        try {
          const raw = localStorage.getItem(key);
          const prefs = raw ? JSON.parse(raw) : {};
          prefs.themeId = id;
          prefs.backdropPaused = false;
          localStorage.setItem(key, JSON.stringify(prefs));
        } catch {
          /* ignore */
        }
      }, themeId);
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.locator(".ds-desktop").waitFor({ state: "visible", timeout: 15_000 });
      await page.waitForTimeout(cfg.fps.warmupMs);

      const samples = [];
      for (let i = 0; i < cfg.fps.samples; i++) {
        samples.push(await measureFps(page, cfg.fps.sampleSeconds));
      }
      const med = Math.round(median(samples) * 10) / 10;
      metrics.runtime[`fps_${themeId}`] = { median: med, samples };
      if (med < cfg.fps.minMedian) {
        fail(`${themeId} FPS median ${med} < ${cfg.fps.minMedian}`);
      } else {
        ok(`${themeId} FPS median ${med} >= ${cfg.fps.minMedian}`);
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
    const apiUrl = (process.env.DEVSPACE_API_URL || "http://127.0.0.1:3001").replace(/\/$/, "");
    const devBoxUrl = process.env.DEVBOX_URL || budgets.runtime.baseUrl;
    const health = await fetch(`${apiUrl}/health`).then((r) => r.ok).catch(() => false);
    const preview = await fetch(devBoxUrl).then((r) => r.ok).catch(() => false);
    if (!health || !preview) {
      fail(
        `runtime checks need API at ${apiUrl} and dev-box at ${devBoxUrl} (health=${health}, preview=${preview}). Start stack or pass --skip-runtime.`,
      );
    } else {
      await runRuntimeChecks();
    }
  }

  const reportPath = path.join(ROOT, "tmp/perf-report.json");
  const { mkdirSync, writeFileSync } = await import("node:fs");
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