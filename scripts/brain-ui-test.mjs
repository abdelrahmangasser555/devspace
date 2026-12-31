#!/usr/bin/env node
/**
 * End-to-end Playwright test for Phase 3 Personal Brain UI ([username]/).
 * Exercises U1-U6 and U8 open-time budget against the real local DevSpace API.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const DEVBOX_URL = process.env.DEVBOX_URL || "http://127.0.0.1:1421";
const API_URL = process.env.DEVSPACE_API_URL || "http://127.0.0.1:3001";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@devspace.local";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "change-me-admin";

const runTag = "e2e-" + Date.now().toString(36);
const projName = "Brain E2E " + runTag;
const logNeedle = "Shipped milestone " + runTag;
const projLogNeedle = "Project daily note " + runTag;
const moneyNote = "Invoice " + runTag;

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

  await page.goto(DEVBOX_URL, { waitUntil: "networkidle", timeout: 60_000 });
  await Promise.race([
    page.locator(".ds-desktop").waitFor({ state: "visible", timeout: 30_000 }),
    page.locator('input[type="password"]').waitFor({ state: "visible", timeout: 30_000 }),
  ]);
  if (await page.locator('input[type="password"]').count()) {
    await page.getByLabel(/^email$/i).fill(ADMIN_EMAIL);
    await page.locator('input[type="password"]').fill(ADMIN_PASSWORD);
    await page.getByRole("button", { name: /sign in/i }).click();
    await page.locator(".ds-desktop").waitFor({ state: "visible", timeout: 30_000 });
  }

  // U5 (desktop widget shortcut): Quick Launch has briefing link
  const briefingLink = page.locator(".ds-widget-link", { hasText: /briefing/i }).first();
  assert.ok((await briefingLink.count()) >= 1, "Desktop Quick Launch briefing shortcut should exist");

  // U1 + U8: Open Brain app via dock icon and measure open time
  const brainDockBtn = page.locator('.ds-dock button[aria-label$="/"]').first();
  const t0 = performance.now();
  await brainDockBtn.click();
  await page.locator('[data-testid="brain-app"]').waitFor({ state: "visible", timeout: 10_000 });
  const openMs = Math.round(performance.now() - t0);
  console.log(`  ✓ U1/U8: Brain app opened in ${openMs} ms`);
  assert.ok(openMs < 1500, `Brain app open time ${openMs}ms exceeded budget`);

  // Verify identity + AI agent visibility strip
  await page.locator(".ds-brain-path-pill", { hasText: ".devspace/brain" }).waitFor({ state: "visible" });
  await page.locator(".ds-brain-agents", { hasText: /G3 Code.*Devsist.*Cursor/ }).waitFor({ state: "visible" });
  console.log("  ✓ U1: Folder identity ([username]/ · .devspace/brain) and AI agent visibility verified");

  // U3 (Today): Append-only log from Today view
  await page.locator("#brain-log-body").fill(logNeedle);
  await page.getByRole("button", { name: /^Append log$/i }).click();
  await page.locator('[data-testid="today-log-list"]', { hasText: logNeedle }).waitFor({ state: "visible", timeout: 10_000 });
  const logRowButtons = await page.locator('[data-testid="today-log-list"] button').count();
  assert.equal(logRowButtons, 0, "Append-only daily log rows must not expose edit/delete buttons");
  console.log("  ✓ U3: Today append-only log written and rendered without rewrite controls");

  // U2: Create project & edit living doc (overview.md)
  await page.getByRole("radio", { name: /^Projects/i }).click();
  await page.locator("#brain-new-project").fill(projName);
  await page.getByRole("button", { name: /New project/i }).click();
  await page.locator('[data-testid="brain-project-detail"]').waitFor({ state: "visible", timeout: 10_000 });
  await page.getByRole("button", { name: /Edit overview\.md/i }).click();
  const updatedMd = `# ${projName}\n\nLiving overview updated in ${runTag}.`;
  await page.getByLabel(/Edit overview markdown/i).fill(updatedMd);
  await page.getByRole("button", { name: /Save changes/i }).click();
  await page.locator(".ds-brain-md", { hasText: runTag }).waitFor({ state: "visible", timeout: 10_000 });
  console.log("  ✓ U2: Project created and overview.md edited and saved");

  // U3 (Project): Append daily log inside project
  await page.getByRole("tab", { name: /Daily logs/i }).click();
  await page.locator(".ds-brain-append-note", { hasText: /Append-only/i }).waitFor({ state: "visible" });
  await page.locator("#brain-plog-body").fill(projLogNeedle);
  await page.getByRole("button", { name: /^Append$/i }).click();
  await page.locator('[data-testid="project-daily-logs"]', { hasText: projLogNeedle }).waitFor({ state: "visible", timeout: 10_000 });
  console.log("  ✓ U3: Project daily log appended and verified");

  // U4: Money recording & SVG chart
  await page.getByRole("radio", { name: /^Money$/i }).click();
  await page.locator("#brain-m-amt").fill("3500");
  await page.locator("#brain-m-cat").fill("client");
  await page.locator("#brain-m-note").fill(moneyNote);
  await page.getByRole("button", { name: /^Record$/i }).click();
  await page.locator('[data-testid="money-ledger"]', { hasText: moneyNote }).waitFor({ state: "visible", timeout: 10_000 });
  const chartRects = await page.locator(".ds-brain-chart-svg rect").count();
  assert.ok(chartRects >= 1, "Cashflow SVG chart should render at least one bar");
  const kpiText = await page.locator('[data-testid="money-kpis"]').innerText();
  assert.ok(kpiText.includes("EGP"), "Money KPIs should format in EGP (en-GB)");
  console.log(`  ✓ U4: Money recorded in EGP, ledger updated, SVG chart rendered (${chartRects} bars)`);

  // U6: Search across the brain
  await page.getByRole("radio", { name: /^Search$/i }).click();
  await page.locator("#brain-search-input").fill(runTag);
  await page.getByRole("button", { name: /^Search$/i }).click();
  await page.locator('[data-testid="brain-search-results"]', { hasText: runTag }).waitFor({ state: "visible", timeout: 10_000 });
  console.log("  ✓ U6: Search returned matching project/log hits");

  // U5 (Explorer): Personal brain folder entry in Explorer
  await page.locator('.ds-dock button[aria-label="Open Explorer"]').click();
  await page.locator(".ds-fs").waitFor({ state: "visible", timeout: 10_000 });
  await page.locator(".ds-fs-side", { hasText: ".devspace/brain" }).waitFor({ state: "visible" });
  console.log("  ✓ U5: Explorer displays personal [username]/ (.devspace/brain) entry");

  console.log("\nALL BRAIN UI E2E CHECKS PASSED.");
} finally {
  await browser.close();
}
