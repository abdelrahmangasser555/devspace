#!/usr/bin/env node
/** Short Gaming theme screen recording. */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const outDir = process.env.PERF_ARTIFACTS_DIR ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "../../tmp/perf-artifacts");
mkdirSync(outDir, { recursive: true });
const baseUrl = "http://127.0.0.1:1421";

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
}
await page.evaluate(() => {
  document.documentElement.setAttribute("data-theme", "gaming");
  const key = "devspace.desktop.prefs.dev-box";
  const prefs = JSON.parse(localStorage.getItem(key) ?? "{}");
  prefs.themeId = "gaming";
  prefs.backdropPaused = false;
  localStorage.setItem(key, JSON.stringify(prefs));
});
await page.reload({ waitUntil: "domcontentloaded" });
await page.locator(".ds-desktop").waitFor({ timeout: 15_000 });
await page.waitForTimeout(10_000);
const video = page.video();
await context.close();
if (video) {
  const dest = path.join(outDir, "devbox-gaming-backdrop.webm");
  await video.saveAs(dest);
  console.log("wrote", dest);
}
await browser.close();