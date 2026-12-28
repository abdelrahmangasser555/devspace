#!/usr/bin/env node
/** Measure median FPS for gaming, sketchbook, studio (same probe as CI). */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const budgets = JSON.parse(readFileSync(path.join(ROOT, "scripts/perf/budgets.json"), "utf8"));
const cfg = budgets.runtime;
const themes = ["gaming", "sketchbook", "studio"];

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
    return frames / sec;
  }, seconds);
}

async function signIn(page) {
  await page.goto(cfg.baseUrl, { waitUntil: "domcontentloaded", timeout: 60_000 });
  const email = page.getByLabel(/^email$/i);
  if (await email.count()) {
    await email.fill(cfg.adminEmail);
    await page.locator('input[type="password"]').fill(cfg.adminPassword);
    await page.getByRole("button", { name: /sign in/i }).click();
    await page.locator(".ds-desktop").waitFor({ state: "visible", timeout: 30_000 });
  }
}

async function setTheme(page, themeId) {
  await page.evaluate((id) => {
    document.documentElement.setAttribute("data-theme", id);
    const key = "devspace.desktop.prefs.dev-box";
    const prefs = JSON.parse(localStorage.getItem(key) ?? "{}");
    prefs.themeId = id;
    prefs.backdropPaused = false;
    localStorage.setItem(key, JSON.stringify(prefs));
  }, themeId);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".ds-desktop").waitFor({ state: "visible", timeout: 15_000 });
  await page.waitForTimeout(cfg.fps.warmupMs);
}

const browser = await chromium.launch({
  headless: true,
  args: ["--disable-gpu", "--disable-dev-shm-usage", "--no-sandbox"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.addInitScript(() => sessionStorage.setItem("devspace.boot.played.v1", "1"));
const out = { label: process.argv[2] ?? "current", at: new Date().toISOString(), fps: {} };

try {
  await signIn(page);
  for (const themeId of themes) {
    await setTheme(page, themeId);
    const samples = [];
    for (let i = 0; i < cfg.fps.samples; i++) {
      samples.push(await measureFps(page, cfg.fps.sampleSeconds));
    }
    out.fps[themeId] = { median: Math.round(median(samples) * 10) / 10, samples };
  }
} finally {
  await browser.close();
}

console.log(JSON.stringify(out, null, 2));
const outPath = path.join(ROOT, "tmp", `fps-${out.label}.json`);
writeFileSync(outPath, JSON.stringify(out, null, 2));
console.error(`Wrote ${outPath}`);