#!/usr/bin/env node
/**
 * Measure idle desktop FPS in a headless Chromium page (1440x900).
 * Usage: node scripts/measure-desktop-perf.mjs [--url http://127.0.0.1:4173] [--theme gaming] [--seconds 5]
 */
import { chromium } from "playwright";

const args = process.argv.slice(2);
function arg(name, fallback) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
}

const url = arg("--url", "http://127.0.0.1:1421");
const theme = arg("--theme", "gaming");
const seconds = Number(arg("--seconds", "5"));

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(url, { waitUntil: "networkidle", timeout: 120_000 }).catch(() => page.goto(url, { waitUntil: "domcontentloaded", timeout: 120_000 }));

const skippedSignIn = await page.evaluate(async () => {
  const signIn = document.querySelector(".ds-signin");
  if (!signIn) return true;
  const email = document.querySelector('input[type="email"], input[name="email"]');
  const pass = document.querySelector('input[type="password"]');
  const btn = Array.from(document.querySelectorAll("button")).find((b) => /sign in/i.test(b.textContent ?? ""));
  if (email && pass && btn) {
    email.value = "admin@devspace.local";
    pass.value = "change-me-admin";
    btn.click();
    await new Promise((r) => setTimeout(r, 2500));
  }
  return false;
});

if (theme !== "gaming") {
  await page.evaluate((themeId) => {
    document.documentElement.setAttribute("data-theme", themeId);
    localStorage.setItem(
      "devspace.desktop.prefs.dev-box",
      JSON.stringify({ themeId, widgets: [], backdropPaused: false }),
    );
  }, theme);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);
}

const fps = await page.evaluate(async (sec) => {
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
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
  return Math.round((frames / sec) * 10) / 10;
}, seconds);

const mem = await page.evaluate(() => {
  const m = performance.memory;
  return m ? { usedMb: Math.round(m.usedJSHeapSize / 1024 / 1024), totalMb: Math.round(m.totalJSHeapSize / 1024 / 1024) } : null;
});

console.log(
  JSON.stringify(
    {
      url,
      theme,
      seconds,
      fps,
      skippedSignIn,
      memory: mem,
      ts: new Date().toISOString(),
    },
    null,
    2,
  ),
);

await browser.close();