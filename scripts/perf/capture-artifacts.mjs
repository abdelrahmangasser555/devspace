#!/usr/bin/env node
/** Capture theme screenshots (signed-in dev-box). Requires API :3001 and preview :1421. */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const outDir = process.env.PERF_ARTIFACTS_DIR ?? path.join(ROOT, "tmp/perf-artifacts");
mkdirSync(outDir, { recursive: true });

const baseUrl = "http://127.0.0.1:1421";
const themes = ["gaming", "sketchbook", "studio"];

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  recordVideo: { dir: outDir, size: { width: 1440, height: 900 } },
});
const page = await context.newPage();
await page.addInitScript(() => sessionStorage.setItem("devspace.boot.played.v1", "1"));
await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
if (await page.getByLabel(/^email$/i).count()) {
  await page.getByLabel(/^email$/i).fill("admin@devspace.local");
  await page.locator('input[type="password"]').fill("change-me-admin");
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.locator(".ds-desktop").waitFor({ timeout: 20_000 });
  await page.waitForTimeout(2500);
}

for (const themeId of themes) {
  await page.evaluate((id) => {
    document.documentElement.setAttribute("data-theme", id);
    const key = "devspace.desktop.prefs.dev-box";
    const prefs = JSON.parse(localStorage.getItem(key) ?? "{}");
    prefs.themeId = id;
    prefs.backdropPaused = false;
    localStorage.setItem(key, JSON.stringify(prefs));
  }, themeId);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".ds-desktop").waitFor({ timeout: 15_000 });
  await page.waitForTimeout(1800);
  await page.screenshot({ path: path.join(outDir, `devbox-theme-${themeId}.png`), fullPage: false });
  console.log("wrote", path.join(outDir, `devbox-theme-${themeId}.png`));
}

const video = page.video();
await context.close();
if (video) {
  const dest = path.join(outDir, "devbox-desktop-walkthrough.webm");
  await video.saveAs(dest);
  console.log("wrote", dest);
}
await browser.close();