/**
 * Shared Playwright runtime probes for desktop perf (headless Chromium, --disable-gpu).
 */
import { chromium } from "playwright";

export const CHROMIUM_ARGS = ["--disable-gpu", "--disable-dev-shm-usage", "--no-sandbox"];

export function median(nums) {
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export async function measureFps(page, seconds) {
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
    return frames / sec;
  }, seconds);
}

export async function sampleMeanCpuPercent(browser, seconds, intervalMs = 200) {
  const proc =
    browser.process?.() ??
    (typeof browser._implObj?.obj?.process === "function" ? browser._implObj.obj.process() : null);
  if (!proc?.pid) return null;
  const { execSync } = await import("node:child_process");
  const samples = [];
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    try {
      const out = execSync(`ps -o %cpu= -p ${proc.pid}`, { encoding: "utf8" }).trim();
      const v = Number.parseFloat(out);
      if (Number.isFinite(v)) samples.push(v);
    } catch {
      /* ignore */
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  if (!samples.length) return null;
  return Math.round((samples.reduce((a, b) => a + b, 0) / samples.length) * 10) / 10;
}

export async function signIn(page, cfg) {
  await page.goto(cfg.baseUrl, { waitUntil: "domcontentloaded", timeout: 60_000 });
  const email = page.getByLabel(/^email$/i);
  if (await email.count()) {
    await email.fill(cfg.adminEmail);
    await page.locator('input[type="password"]').fill(cfg.adminPassword);
    const btn = page.getByRole("button", { name: /sign in/i });
    const t0 = Date.now();
    await btn.click();
    await page.locator(".ds-desktop").waitFor({ state: "visible", timeout: 30_000 });
    return Date.now() - t0;
  }
  await page.locator(".ds-desktop").waitFor({ state: "visible", timeout: 30_000 });
  return 0;
}

export async function setTheme(page, themeId) {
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
}

export async function measureThemeFps(page, cfg, themeId) {
  await setTheme(page, themeId);
  await page.waitForTimeout(cfg.fps.warmupMs);
  const samples = [];
  for (let i = 0; i < cfg.fps.samples; i++) {
    samples.push(await measureFps(page, cfg.fps.sampleSeconds));
  }
  const med = Math.round(median(samples) * 10) / 10;
  return { median: med, samples };
}

export async function probeFpsByTheme(cfg, baseUrl = cfg.baseUrl) {
  const browser = await chromium.launch({ headless: true, args: CHROMIUM_ARGS });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    sessionStorage.setItem("devspace.boot.played.v1", "1");
  });
  const runtime = { baseUrl, fps: {}, cpuPercentMean: null };
  try {
    const localCfg = { ...cfg, baseUrl };
    await signIn(page, localCfg);
    const cpu = await sampleMeanCpuPercent(browser, cfg.fps.sampleSeconds, 200);
    runtime.cpuPercentMean = cpu;
    for (const themeId of cfg.fps.themes) {
      runtime.fps[themeId] = await measureThemeFps(page, localCfg, themeId);
    }
  } finally {
    await browser.close();
  }
  return runtime;
}

export async function launchProbeBrowser() {
  const browser = await chromium.launch({ headless: true, args: CHROMIUM_ARGS });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    sessionStorage.setItem("devspace.boot.played.v1", "1");
  });
  return { browser, page };
}

export async function animationPlayState(page) {
  return page.evaluate(() => {
    const el = document.querySelector(".ds-fan-rotor, .ds-sketch-pinwheel");
    if (!el) return "skip";
    return getComputedStyle(el).animationPlayState;
  });
}