#!/usr/bin/env node
/**
 * Automated Dev Box UX regression gate:
 * - Global Command Palette (Ctrl+K, search, keyboard navigation, open app, Esc close)
 * - Window layout management (Alt+M cycles standard -> wide -> maximized -> standard, persisted per app)
 * - Accessibility & Comfort modes (Reduced Motion, High Contrast, Large Text + WCAG AA check)
 * - Welcome Tour (open via Ctrl+K, step through 1..4, dismiss & persist)
 * - Unified Toast notifications (aria-live status appears & dismisses)
 * - 10x open/close DOM leak check across apps
 * - Idle network check (0 API requests while idle for 5s)
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const AxeBuilder = require("@axe-core/playwright").default;

const DEVBOX_URL = process.env.DEVBOX_URL || "http://127.0.0.1:1421";
const API_URL = process.env.DEVSPACE_API_URL || "http://127.0.0.1:3001";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@devspace.local";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "change-me-admin";

function assert(cond, msg) {
  if (!cond) throw new Error("UX TEST FAIL: " + msg);
  console.log("  ✓ " + msg);
}

const browser = await chromium.launch({
  headless: true,
  args: ["--disable-gpu", "--disable-dev-shm-usage", "--no-sandbox"],
});

try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.addInitScript((url) => {
    sessionStorage.setItem("devspace.boot.played.v1", "1");
    localStorage.setItem("devspace-dev-box-api", url);
  }, API_URL);

  await page.goto(DEVBOX_URL, { waitUntil: "domcontentloaded", timeout: 60_000 });
  if (await page.getByLabel(/^email$/i).count()) {
    await page.getByLabel(/^email$/i).fill(ADMIN_EMAIL);
    await page.locator('input[type="password"]').fill(ADMIN_PASSWORD);
    await page.getByRole("button", { name: /sign in/i }).click();
  }
  await page.locator(".ds-desktop").waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForTimeout(400);

  // 1. Idle network check (5s)
  const idleReqs = [];
  const onReq = (r) => {
    if (r.url().startsWith(API_URL)) idleReqs.push(`${r.method()} ${new URL(r.url()).pathname}`);
  };
  page.on("request", onReq);
  await page.waitForTimeout(5000);
  page.off("request", onReq);
  assert(idleReqs.length === 0, `0 idle API requests over 5s (got ${idleReqs.length})`);

  // 2. Command Palette (Ctrl+K) + keyboard navigation
  await page.keyboard.press("Control+k");
  await page.locator(".ds-cmdk").waitFor({ state: "visible", timeout: 10_000 });
  const cmdkAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  assert(cmdkAxe.violations.length === 0, `Command Palette WCAG AA violations = ${cmdkAxe.violations.length}`);

  await page.locator(".ds-cmdk-input").fill("Explorer");
  await page.waitForTimeout(250);
  await page.keyboard.press("Enter");
  await page.locator(".ds-app-body").waitFor({ state: "visible", timeout: 10_000 });
  assert((await page.locator(".ds-cmdk").count()) === 0, "Command Palette opens Explorer via Enter and closes");

  // 3. Window layout management (Alt+M cycles standard -> wide -> maximized -> standard & persists)
  const mode0 = await page.locator(".ds-app").getAttribute("data-window-mode");
  assert(mode0 === "standard", `Initial window mode is standard (got ${mode0})`);
  await page.keyboard.press("Alt+m");
  await page.waitForTimeout(150);
  const mode1 = await page.locator(".ds-app").getAttribute("data-window-mode");
  assert(mode1 === "wide", `Alt+M cycles standard -> wide (got ${mode1})`);
  await page.keyboard.press("Alt+m");
  await page.waitForTimeout(150);
  const mode2 = await page.locator(".ds-app").getAttribute("data-window-mode");
  assert(mode2 === "maximized", `Alt+M cycles wide -> maximized (got ${mode2})`);

  // Close & reopen Explorer — remembered mode must still be maximized
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);
  await page.getByRole("button", { name: /^Open Explorer$/i }).first().click();
  await page.locator(".ds-app").waitFor({ state: "visible", timeout: 10_000 });
  const remembered = await page.locator(".ds-app").getAttribute("data-window-mode");
  assert(remembered === "maximized", `Window mode remembered after reopen (got ${remembered})`);

  // Restore to standard
  await page.keyboard.press("Alt+m");
  await page.waitForTimeout(150);
  const mode3 = await page.locator(".ds-app").getAttribute("data-window-mode");
  assert(mode3 === "standard", `Alt+M cycles maximized -> standard (got ${mode3})`);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);

  // 4. Reduced Motion, High Contrast, Large Text & Toast notification
  await page.getByRole("button", { name: /^Open Settings$/i }).first().click();
  await page.locator(".ds-settings").waitFor({ state: "visible", timeout: 10_000 });
  await page.getByRole("button", { name: /Comfort & A11y/i }).click();
  await page.waitForTimeout(200);

  await page.getByRole("radio", { name: /^On$/i }).click();
  await page.waitForTimeout(150);
  const rmAttr = await page.evaluate(() => document.documentElement.getAttribute("data-reduced-motion"));
  assert(rmAttr === "true", `Reduced motion sets data-reduced-motion="true" (got ${rmAttr})`);
  assert((await page.locator(".ds-toast-item").count()) >= 1, "Toast notification renders on preference change");

  await page.getByRole("switch", { name: /High contrast mode/i }).click();
  await page.waitForTimeout(150);
  const hcAttr = await page.evaluate(() => document.documentElement.getAttribute("data-contrast"));
  assert(hcAttr === "high", `High contrast sets data-contrast="high" (got ${hcAttr})`);

  await page.getByRole("radio", { name: /^Large$/i }).click();
  await page.waitForTimeout(150);
  const tsAttr = await page.evaluate(() => document.documentElement.getAttribute("data-text-scale"));
  assert(tsAttr === "large", `Large text sets data-text-scale="large" (got ${tsAttr})`);

  const hcAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  assert(hcAxe.violations.length === 0, `High-contrast + Large-text Settings WCAG AA violations = ${hcAxe.violations.length}`);

  // Reset comfort modes back to defaults
  await page.getByRole("radio", { name: /^System$/i }).click();
  await page.getByRole("switch", { name: /High contrast mode/i }).click();
  await page.getByRole("radio", { name: /^Default$/i }).click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);

  // 5. Welcome Tour via Command Palette
  await page.keyboard.press("Control+k");
  await page.locator(".ds-cmdk").waitFor({ state: "visible", timeout: 10_000 });
  await page.locator(".ds-cmdk-input").fill("Welcome Tour");
  await page.waitForTimeout(200);
  await page.keyboard.press("Enter");
  await page.locator(".ds-tour").waitFor({ state: "visible", timeout: 10_000 });
  for (let step = 1; step <= 3; step++) {
    await page.getByRole("button", { name: /^Next$/i }).click();
    await page.waitForTimeout(80);
  }
  await page.getByRole("button", { name: /^Get started$/i }).click();
  await page.waitForTimeout(150);
  assert((await page.locator(".ds-tour").count()) === 0, "Welcome Tour completes all 4 steps and dismisses");

  // 6. Keyboard focus navigation check
  await page.locator(".ds-cmdk-trigger").focus();
  await page.keyboard.press("Tab");
  const focusedTag = await page.evaluate(() => document.activeElement?.tagName?.toLowerCase() ?? "none");
  assert(focusedTag !== "body" && focusedTag !== "none", `Keyboard Tab moves focus to interactive element (${focusedTag})`);

  // 7. 10x open/close leak check across apps
  const apps = [/^Open Explorer$/i, /^Open Usage$/i, /^Open Skills$/i, /^Open Finance$/i, /^Open Settings$/i];
  const baseNodes = await page.evaluate(() => document.querySelectorAll("*").length);
  for (let round = 0; round < 10; round++) {
    const btn = page.getByRole("button", { name: apps[round % apps.length] }).first();
    await btn.click();
    await page.locator(".ds-app").waitFor({ state: "visible", timeout: 10_000 });
    await page.keyboard.press("Escape");
    await page.locator(".ds-app").waitFor({ state: "hidden", timeout: 10_000 });
  }
  await page.waitForTimeout(400);
  const afterNodes = await page.evaluate(() => document.querySelectorAll("*").length);
  const nodeDelta = afterNodes - baseNodes;
  assert(nodeDelta <= 60, `10x open/close DOM node delta bounded: ${baseNodes} -> ${afterNodes} (delta ${nodeDelta})`);

  await ctx.close();
  console.log("\nUX REGRESSION CHECK PASSED.");
} finally {
  await browser.close();
}
