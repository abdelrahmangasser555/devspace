#!/usr/bin/env node
/**
 * Automated WCAG 2 A/AA accessibility, contrast, minimum font size, and
 * viewport overflow regression check across all 3 themes (Gaming, Sketchbook, Studio).
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const AxeBuilder = require("@axe-core/playwright").default;

const DEVBOX_URL = process.env.DEVBOX_URL || "http://127.0.0.1:1421";
const ADMIN_URL = process.env.ADMIN_URL || "http://127.0.0.1:1420";
const API_URL = process.env.DEVSPACE_API_URL || "http://127.0.0.1:3001";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@devspace.local";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "change-me-admin";
const THEMES = ["gaming", "sketchbook", "studio"];

async function setTheme(page, themeId, storageKey) {
  await page.addInitScript(({ url, id, key, apiKey }) => {
    sessionStorage.setItem("devspace.boot.played.v1", "1");
    localStorage.setItem(apiKey, url);
    const prefs = JSON.parse(localStorage.getItem(key) ?? "{}");
    prefs.themeId = id;
    prefs.backdropPaused = false;
    localStorage.setItem(key, JSON.stringify(prefs));
    document.documentElement.setAttribute("data-theme", id);
  }, {
    url: API_URL,
    id: themeId,
    key: storageKey,
    apiKey: storageKey.includes("admin") ? "devspace-admin-api" : "devspace-dev-box-api",
  });
}

async function checkScreen(page, label, failures) {
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  for (const v of axe.violations) {
    const sample = v.nodes[0]?.target?.join(" > ") ?? "";
    failures.push(`[${label}] axe ${v.id} (${v.nodes.length} nodes): ${v.help} (${sample})`);
  }

  const dom = await page.evaluate(() => {
    const isVisible = (el) => {
      const s = getComputedStyle(el);
      if (s.display === "none" || s.visibility === "hidden" || parseFloat(s.opacity) < 0.05) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    let smallCount = 0;
    let firstSmall = "";
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (!node.textContent?.trim()) continue;
      const el = node.parentElement;
      if (!el || !isVisible(el)) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 11) {
        smallCount++;
        if (!firstSmall) firstSmall = `${el.tagName.toLowerCase()}.${typeof el.className === "string" ? el.className : ""} (${fs}px)`;
      }
    }
    const overflows = [];
    for (const el of document.querySelectorAll(".ds-window, .ds-window-body, .ds-usage, .ds-skills, .ds-skills-drawer, .ds-admin-skills, .ds-brain, .ds-brain-band, .ds-brain-list, .ds-sp, .ds-sp-band, .ds-topbar, .ds-dock")) {
      if (!isVisible(el)) continue;
      const diff = Math.round(el.scrollWidth - el.clientWidth);
      if (diff > 2) overflows.push(`.${typeof el.className === "string" ? el.className : ""} (+${diff}px)`);
    }
    return { smallCount, firstSmall, overflows };
  });

  if (dom.smallCount > 0) failures.push(`[${label}] ${dom.smallCount} text nodes < 11px (first: ${dom.firstSmall})`);
  if (dom.overflows.length > 0) failures.push(`[${label}] horizontal overflow: ${dom.overflows.join(", ")}`);
  console.log(`  ✓ ${label}: axe=${axe.violations.length} smallText=${dom.smallCount} overflow=${dom.overflows.length}`);
}

const browser = await chromium.launch({
  headless: true,
  args: ["--disable-gpu", "--disable-dev-shm-usage", "--no-sandbox"],
});

const failures = [];

try {
  // Sign in once for Dev Box
  const authCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const authPage = await authCtx.newPage();
  await authPage.addInitScript((url) => {
    sessionStorage.setItem("devspace.boot.played.v1", "1");
    localStorage.setItem("devspace-dev-box-api", url);
  }, API_URL);
  await authPage.goto(DEVBOX_URL, { waitUntil: "domcontentloaded", timeout: 60_000 });
  if (await authPage.getByLabel(/^email$/i).count()) {
    await authPage.getByLabel(/^email$/i).fill(ADMIN_EMAIL);
    await authPage.locator('input[type="password"]').fill(ADMIN_PASSWORD);
    await authPage.getByRole("button", { name: /sign in/i }).click();
    await authPage.locator(".ds-desktop").waitFor({ state: "visible", timeout: 30_000 });
  }
  const devboxStorage = await authCtx.storageState();
  await authCtx.close();

  // Sign in once for Admin Desktop
  const adminAuthCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const adminAuthPage = await adminAuthCtx.newPage();
  await adminAuthPage.addInitScript((url) => {
    sessionStorage.setItem("devspace.boot.played.v1", "1");
    localStorage.setItem("devspace-admin-api", url);
  }, API_URL);
  await adminAuthPage.goto(ADMIN_URL, { waitUntil: "domcontentloaded", timeout: 60_000 });
  if (await adminAuthPage.getByLabel(/^email$/i).count()) {
    await adminAuthPage.getByLabel(/^email$/i).fill(ADMIN_EMAIL);
    await adminAuthPage.locator('input[type="password"]').fill(ADMIN_PASSWORD);
    await adminAuthPage.getByRole("button", { name: /sign in/i }).click();
    await adminAuthPage.locator(".ds-desktop").waitFor({ state: "visible", timeout: 30_000 });
  }
  const adminStorage = await adminAuthCtx.storageState();
  await adminAuthCtx.close();

  for (const themeId of THEMES) {
    // Dev Box at 1440x900
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: devboxStorage });
    const page = await ctx.newPage();
    await setTheme(page, themeId, "devspace.desktop.prefs.dev-box");
    await page.goto(DEVBOX_URL, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.locator(".ds-desktop").waitFor({ state: "visible", timeout: 20_000 });
    await page.waitForTimeout(500);
    await checkScreen(page, `${themeId}-1440-desktop`, failures);

    await page.getByRole("button", { name: /^Open Usage$/i }).first().click();
    await page.locator(".ds-usage").waitFor({ state: "visible", timeout: 10_000 });
    await page.waitForTimeout(500);
    await checkScreen(page, `${themeId}-1440-usage`, failures);

    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);
    await page.getByRole("button", { name: /^Open Skills$/i }).first().click();
    await page.locator("[data-skill-slug]").first().waitFor({ state: "visible", timeout: 10_000 });
    await page.waitForTimeout(400);
    await checkScreen(page, `${themeId}-1440-skills-market`, failures);

    await page.locator("[data-skill-slug]").first().click();
    await page.locator(".ds-skills-drawer").waitFor({ state: "visible", timeout: 5_000 });
    await page.waitForTimeout(400);
    await checkScreen(page, `${themeId}-1440-skills-drawer`, failures);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);

    await page.getByRole("radio", { name: /^Upload$/i }).click();
    await page.waitForTimeout(300);
    await checkScreen(page, `${themeId}-1440-skills-upload`, failures);

    // Brain app (Today, Money, Journal)
    await page.locator('.ds-dock button[aria-label$="/"]').first().click();
    await page.locator('[data-testid="brain-app"]').waitFor({ state: "visible", timeout: 15_000 });
    await page.waitForTimeout(500);
    await checkScreen(page, `${themeId}-1440-brain-today`, failures);

    await page.getByRole("radio", { name: /^Money$/i }).click();
    await page.waitForTimeout(400);
    await checkScreen(page, `${themeId}-1440-brain-money`, failures);

    await page.getByRole("radio", { name: /^Journal$/i }).click();
    await page.waitForTimeout(400);
    await checkScreen(page, `${themeId}-1440-brain-journal`, failures);

    // Settings (Appearance + Comfort & A11y), Explorer, Finance, Command Palette
    await page.getByRole("button", { name: /^Open Settings$/i }).first().click();
    await page.locator(".ds-settings").waitFor({ state: "visible", timeout: 10_000 });
    await page.waitForTimeout(300);
    await checkScreen(page, `${themeId}-1440-settings`, failures);
    await page.getByRole("button", { name: /Comfort & A11y/i }).click();
    await page.waitForTimeout(250);
    await checkScreen(page, `${themeId}-1440-settings-a11y`, failures);

    await page.getByRole("button", { name: /^Open Explorer$/i }).first().click();
    await page.locator(".ds-fs").waitFor({ state: "visible", timeout: 10_000 });
    await page.waitForTimeout(300);
    await checkScreen(page, `${themeId}-1440-explorer`, failures);

    await page.getByRole("button", { name: /^Open Finance$/i }).first().click();
    await page.locator(".ds-sp").first().waitFor({ state: "visible", timeout: 10_000 });
    await page.waitForTimeout(300);
    await checkScreen(page, `${themeId}-1440-finance`, failures);

    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    await page.keyboard.press("Control+k");
    await page.locator(".ds-cmdk").waitFor({ state: "visible", timeout: 10_000 });
    await page.waitForTimeout(250);
    await checkScreen(page, `${themeId}-1440-cmdk`, failures);
    await page.keyboard.press("Escape");
    await ctx.close();

    // Dev Box at 1280x720 (Usage & Skills)
    const ctx720 = await browser.newContext({ viewport: { width: 1280, height: 720 }, storageState: devboxStorage });
    const p720 = await ctx720.newPage();
    await setTheme(p720, themeId, "devspace.desktop.prefs.dev-box");
    await p720.goto(DEVBOX_URL, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await p720.locator(".ds-desktop").waitFor({ state: "visible", timeout: 20_000 });
    await p720.getByRole("button", { name: /^Open Usage$/i }).first().click();
    await p720.locator(".ds-usage").waitFor({ state: "visible", timeout: 10_000 });
    await p720.waitForTimeout(400);
    await checkScreen(p720, `${themeId}-1280-usage`, failures);

    await p720.locator('.ds-dock button[aria-label$="/"]').first().click();
    await p720.locator('[data-testid="brain-app"]').waitFor({ state: "visible", timeout: 15_000 });
    await p720.waitForTimeout(500);
    await checkScreen(p720, `${themeId}-1280-brain-today`, failures);
    await ctx720.close();

    // Admin Desktop Skills Moderation at 1440x900
    const aCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: adminStorage });
    const aPage = await aCtx.newPage();
    await setTheme(aPage, themeId, "devspace.desktop.prefs.admin");
    await aPage.goto(ADMIN_URL, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await aPage.locator(".ds-desktop").waitFor({ state: "visible", timeout: 20_000 });
    await aPage.getByRole("button", { name: /^Open Skills$/i }).first().click();
    await aPage.locator('[data-testid="admin-skills-app"]').waitFor({ state: "visible", timeout: 10_000 });
    await aPage.waitForTimeout(400);
    await checkScreen(aPage, `${themeId}-1440-admin-skills`, failures);
    await aCtx.close();
  }

  if (failures.length > 0) {
    console.error("\nUI A11Y CHECK FAILED:");
    for (const f of failures) console.error("  ✗ " + f);
    process.exit(1);
  }
  console.log("\nUI A11Y CHECK PASSED (0 axe violations, 0 small text, 0 horizontal overflow across all 3 themes).");
} finally {
  await browser.close();
}
