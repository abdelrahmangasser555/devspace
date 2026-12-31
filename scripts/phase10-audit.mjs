// Phase 10 audit capture: every built-in app in dark, light and high contrast.
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const DEVBOX_URL = process.env.DEVBOX_URL ?? "http://127.0.0.1:1439";
const API_URL = process.env.DEVSPACE_API_URL ?? "http://127.0.0.1:3029";
const OUT = process.argv[2] ?? "/workspace/devspace-intensive-media/phase10/round1";
fs.mkdirSync(OUT, { recursive: true });

const APPS = ["Explorer", "Skills", "devspace/", "Video", "Slides", "Finance", "Docs", "Diagrams", "Data", "Images", "Audio", "Connections", "Settings", "Usage"];

async function runPaletteCommand(page, query) {
  await page.keyboard.press("Control+K");
  const dlg = page.locator('[role="dialog"]').first();
  await dlg.waitFor({ state: "visible", timeout: 5000 });
  await page.keyboard.type(query);
  await page.waitForTimeout(200);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(400);
  if (await dlg.isVisible().catch(() => false)) await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
}

async function setMode(page, themeId, hc) {
  const cur = await page.evaluate(() => document.documentElement.getAttribute("data-theme"));
  if (cur !== themeId) await runPaletteCommand(page, "Switch theme to " + (themeId === "sketchbook" ? "Comfy" : "Gaming"));
  const curHc = await page.evaluate(() => document.documentElement.getAttribute("data-contrast") === "high");
  if (curHc !== hc) await runPaletteCommand(page, hc ? "Enable High Contrast Mode" : "Disable High Contrast Mode");
  await page.waitForTimeout(500);
}

async function audit(page) {
  return page.evaluate(() => {
    const issues = [];
    const vw = window.innerWidth;
    if (document.documentElement.scrollWidth > vw + 1) issues.push("page horizontal overflow " + document.documentElement.scrollWidth);
    const win = document.querySelector(".ds-window.is-active, .ds-window");
    const dock = document.querySelector(".ds-dock-wrap");
    const dockTop = dock ? dock.getBoundingClientRect().top : Infinity;
    const scope = win ?? document.body;
    for (const el of scope.querySelectorAll("*")) {
      const cs = getComputedStyle(el);
      if (el.scrollWidth > el.clientWidth + 2 && cs.overflowX === "visible" && el.clientWidth > 0 && !el.closest("svg")) {
        issues.push("overflow-x visible: " + el.tagName.toLowerCase() + "." + String(el.className).split(" ")[0] + " " + el.scrollWidth + ">" + el.clientWidth);
      }
    }
    // interactive elements fully or partly under the dock
    for (const el of scope.querySelectorAll("button, input, select, textarea, a[href]")) {
      const r = el.getBoundingClientRect();
      if (r.height === 0 || r.width === 0) continue;
      if (r.bottom > dockTop + 2 && r.top < dockTop && r.bottom <= window.innerHeight + 1) {
        const scroller = (() => { let p = el.parentElement; while (p) { const o = getComputedStyle(p).overflowY; if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight) return p; p = p.parentElement; } return null; })();
        if (!scroller) issues.push("under dock, no scroll: " + el.tagName.toLowerCase() + " '" + (el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 30) + "'");
      }
    }
    return [...new Set(issues)].slice(0, 12);
  });
}

const browser = await chromium.launch({ headless: true, args: ["--disable-gpu", "--disable-dev-shm-usage", "--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
await page.addInitScript((url) => {
  sessionStorage.setItem("devspace.boot.played.v1", "1");
  localStorage.setItem("devspace-dev-box-api", url);
}, API_URL);
await page.goto(DEVBOX_URL, { waitUntil: "networkidle", timeout: 60000 });
if (await page.locator('input[type="password"]').count()) {
  await page.getByLabel(/^email$/i).fill("admin@devspace.local");
  await page.locator('input[type="password"]').fill("change-me-admin");
  await page.getByRole("button", { name: /sign in/i }).click();
}
await page.locator(".ds-desktop").waitFor({ state: "visible", timeout: 30000 });
const skip = page.getByRole("button", { name: /skip tour/i });
if (await skip.count()) await skip.first().click().catch(() => {});
await page.waitForTimeout(800);

const dockLabels = await page.evaluate(() => [...document.querySelectorAll('.ds-dock button[aria-label]')].map((b) => b.getAttribute("aria-label")));
console.log("dock:", dockLabels.join(" | "));
const report = {};
const modes = [["dark", "gaming", false], ["light", "sketchbook", false], ["high-contrast", "gaming", true]];
for (const [modeName, theme, hc] of modes) {
  await setMode(page, theme, hc);
  const actual = await page.evaluate(() => document.documentElement.getAttribute("data-theme") + "/" + (document.documentElement.getAttribute("data-contrast") || "default"));
  console.log("mode", modeName, "=>", actual);
  if (!actual.startsWith(theme) || (hc !== actual.endsWith("high"))) throw new Error("theme switch failed for " + modeName + ": " + actual);
  await page.screenshot({ path: path.join(OUT, "desktop-" + modeName + ".png") });
  report["desktop/" + modeName] = await audit(page);
  for (const app of APPS) {
    const btn = page.locator('.ds-dock button[aria-label="Open ' + app + '"]');
    if (!(await btn.count())) { report[app + "/" + modeName] = ["not in dock"]; continue; }
    await btn.first().click();
    await page.waitForTimeout(1200);
    await page.mouse.move(720, 420);
    await page.waitForTimeout(350);
    const slug = app === "devspace/" ? "brain" : app.toLowerCase();
    await page.screenshot({ path: path.join(OUT, slug + "-" + modeName + ".png") });
    report[app + "/" + modeName] = await audit(page);
    const close = page.locator('.ds-window button[aria-label^="Close"]').first();
    if (await close.count()) await close.click().catch(() => {});
    await page.waitForTimeout(400);
  }
  // command palette + widgets
  await page.keyboard.press("Control+K");
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, "command-palette-" + modeName + ".png") });
  await page.keyboard.press("Escape");
  const widgets = page.getByRole("button", { name: /widgets/i }).first();
  if (await widgets.count()) {
    await widgets.click();
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(OUT, "widgets-" + modeName + ".png") });
    // Escape closes the drawer; clicking the toggle again would reopen it.
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    const drawerOpen = await page.locator(".ds-widget-drawer").isVisible().catch(() => false);
    if (drawerOpen) { await widgets.click().catch(() => {}); await page.waitForTimeout(300); }
    await page.mouse.move(720, 420);
  }
}
fs.writeFileSync(path.join(OUT, "audit.json"), JSON.stringify(report, null, 2));
for (const [k, v] of Object.entries(report)) if (v.length) console.log(k, "=>", v.join(" ; "));
await browser.close();
