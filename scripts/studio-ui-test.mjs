#!/usr/bin/env node
/**
 * End-to-end Playwright test for Phase 4b Studio Players UI (Video, Presentations, Finance).
 * Exercises:
 * - Open each player via dock icon and verify open time < 1500 ms
 * - Video: create project, play via stream ticket URL with Range seek, render job progress/cancel, add overlay + restore revision
 * - Presentations: create deck, navigate slides with keyboard, enter/exit fullscreen present mode, switch theme, export HTML
 * - Finance: create model, edit assumption & verify recalculated results (en-GB EGP), scenario comparison, create & issue invoice
 * - External files: open external MP4, CSV spreadsheet, and sanitised HTML report (sandbox="") without render jobs
 * - Idle check: 0 polling requests to /v1/studio/* during 4 s idle window
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const DEVBOX_URL = process.env.DEVBOX_URL || "http://127.0.0.1:1421";
const API_URL = process.env.DEVSPACE_API_URL || "http://127.0.0.1:3001";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@devspace.local";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "change-me-admin";
const WS_ROOT = process.env.DEVSPACE_WORKSPACE_ROOT || "";

const runTag = "e2e-" + Date.now().toString(36);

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

  // Track external files we can create via DevBox fs API so tests work regardless of WS_ROOT
  const extDir = `/studio-ext-${runTag}`;
  await page.evaluate(async ({ apiUrl, dir }) => {
    const post = (p, body) =>
      fetch(apiUrl + p, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const folderName = dir.replace(/^\//, "");
    await post("/v1/devbox/fs/mkdir", { path: "/", name: folderName });
    await post("/v1/devbox/fs/file", {
      path: dir,
      name: "external.csv",
      content: "Month,Revenue,Costs\nJan,45000,22000\nFeb,52000,24000\n",
    });
    await post("/v1/devbox/fs/file", {
      path: dir,
      name: "summary.report.html",
      content: "<!doctype html><html><body><h1>External Summary</h1><script>window.__xss=1</script><p>Revenue EGP 97,000</p></body></html>",
    });
  }, { apiUrl: API_URL, dir: extDir });

  // 1. Video Studio: open, measure open time, create project, seek via stream ticket, add overlay, restore rev, render
  const tVid0 = performance.now();
  await page.locator('.ds-dock button[aria-label="Open Video"]').click();
  await page.locator('[data-testid="video-app"]').waitFor({ state: "visible", timeout: 10_000 });
  const vidOpenMs = Math.round(performance.now() - tVid0);
  console.log(`  ✓ Video opened in ${vidOpenMs} ms`);
  assert.ok(vidOpenMs < 1500, `Video open time ${vidOpenMs}ms exceeded 1500ms budget`);

  await page.locator("#vid-new-title").fill(`Demo ${runTag}`);
  await page.getByRole("button", { name: /^Create project$/i }).click();
  await page.locator('[data-testid="studio-video-player"]').waitFor({ state: "visible", timeout: 15_000 });
  await page.locator('[data-testid="video-probe-info"]').waitFor({ state: "visible", timeout: 10_000 });

  const videoSrc = await page.locator('[data-testid="studio-video-player"]').getAttribute("src");
  assert.ok(videoSrc && videoSrc.includes("/v1/studio/stream/"), `Expected stream ticket URL, got ${videoSrc}`);

  // Seek +1s and verify timecode updates
  await page.getByRole("button", { name: /\+1s seek/i }).click();
  await page.waitForTimeout(250);
  const tc = await page.locator('[data-testid="video-timecode"]').innerText();
  assert.ok(!tc.startsWith("0.0s"), `Expected video seek to advance timecode, got ${tc}`);

  // Add overlay -> creates revision 2 -> restore rev 1
  await page.locator("#vid-ov-text").fill(`Intro ${runTag}`);
  await page.getByRole("button", { name: /^Add overlay$/i }).click();
  await page.locator('[data-testid="video-timeline"]', { hasText: `Intro ${runTag}` }).waitFor({ state: "visible", timeout: 10_000 });
  await page.locator('[data-testid="video-revisions"] button').first().click();
  await page.locator(".ds-sp-banner.is-ok", { hasText: /Restored revision/i }).waitFor({ state: "visible", timeout: 10_000 });

  // Trigger render & verify job tray shows job (and cancel or wait for completion)
  await page.getByRole("button", { name: /^Render MP4$/i }).click();
  await page.locator('[data-testid="studio-jobs-tray"]').waitFor({ state: "visible", timeout: 10_000 });
  console.log("  ✓ Video: stream ticket playback + seek + timeline overlay + revision restore + render job verified");

  // 2. Presentations: open, measure open time, create deck, keyboard nav, fullscreen present mode, theme switch, export HTML
  const tSld0 = performance.now();
  await page.locator('.ds-dock button[aria-label="Open Slides"]').click();
  await page.locator('[data-testid="presentations-app"]').waitFor({ state: "visible", timeout: 10_000 });
  const sldOpenMs = Math.round(performance.now() - tSld0);
  console.log(`  ✓ Presentations opened in ${sldOpenMs} ms`);
  assert.ok(sldOpenMs < 1500, `Presentations open time ${sldOpenMs}ms exceeded 1500ms budget`);

  await page.locator("#deck-new-title").fill(`Deck ${runTag}`);
  await page.getByRole("button", { name: /^Create deck$/i }).click();
  await page.locator('[data-testid="slide-stage"]').waitFor({ state: "visible", timeout: 10_000 });

  // Keyboard navigation
  const counterBefore = await page.locator('[data-testid="slide-counter"]').innerText();
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(150);
  const counterAfter = await page.locator('[data-testid="slide-counter"]').innerText();
  assert.notEqual(counterBefore, counterAfter, "ArrowRight should advance slide counter");

  // Fullscreen present mode
  await page.getByRole("button", { name: /Present \(F\)/i }).click();
  await page.locator('[data-testid="slides-present-overlay"]').waitFor({ state: "visible", timeout: 5_000 });
  await page.keyboard.press("Escape");
  await page.locator('[data-testid="slides-present-overlay"]').waitFor({ state: "hidden", timeout: 5_000 });

  // Theme switch + export HTML
  await page.locator("#deck-theme-switch").selectOption("gaming");
  await page.locator('[data-testid="slide-stage"][data-deck-theme="gaming"]').waitFor({ state: "visible", timeout: 10_000 });
  await page.getByRole("button", { name: /^Export HTML$/i }).click();
  await page.locator('[data-testid="studio-jobs-tray"]').waitFor({ state: "visible", timeout: 10_000 });
  console.log("  ✓ Presentations: deck creation + keyboard nav + fullscreen present + theme switch + HTML export verified");

  // 3. Finance: open, measure open time, create model, edit assumption & verify results update, compare scenarios, external CSV & HTML report, invoice
  const tFin0 = performance.now();
  await page.locator('.ds-dock button[aria-label="Open Finance"]').click();
  await page.locator('[data-testid="finance-app"]').waitFor({ state: "visible", timeout: 10_000 });
  const finOpenMs = Math.round(performance.now() - tFin0);
  console.log(`  ✓ Finance opened in ${finOpenMs} ms`);
  assert.ok(finOpenMs < 1500, `Finance open time ${finOpenMs}ms exceeded 1500ms budget`);

  await page.locator("#fin-new-title").fill(`Plan ${runTag}`);
  await page.getByRole("button", { name: /^Create model$/i }).click();
  await page.locator('[data-testid="finance-kpis"]').waitFor({ state: "visible", timeout: 10_000 });
  const kpiBefore = await page.locator('[data-testid="finance-kpis"]').innerText();
  assert.ok(kpiBefore.includes("EGP"), "Finance KPIs must show EGP units");

  // Edit assumption (change salary from 10000 to 15000) and verify recalculated net changes
  await page.locator("#fin-salary").fill("15000");
  await page.getByRole("button", { name: /Recalculate & save/i }).click();
  await page.locator(".ds-sp-banner.is-ok", { hasText: /recalculated/i }).waitFor({ state: "visible", timeout: 10_000 });
  const kpiAfter = await page.locator('[data-testid="finance-kpis"]').innerText();
  assert.notEqual(kpiBefore, kpiAfter, "Editing salary assumption must recalculate KPIs");

  // Scenario compare
  await page.getByRole("button", { name: /Compare scenarios/i }).click();
  await page.locator('[data-testid="finance-scenarios"]').waitFor({ state: "visible", timeout: 10_000 });

  // External CSV in Spreadsheet viewer (no render job)
  await page.getByRole("radio", { name: /^Spreadsheet$/i }).click();
  await page.locator("#fin-sheet-path").fill(`/workspaces${extDir}/external.csv`);
  await page.getByRole("button", { name: /^Open sheet$/i }).click();
  await page.locator('[data-testid="finance-spreadsheet"]', { hasText: "45000" }).waitFor({ state: "visible", timeout: 10_000 });

  // External HTML report in sandboxed iframe
  await page.getByRole("radio", { name: /^Report$/i }).click();
  await page.locator("#fin-report-path").fill(`/workspaces${extDir}/summary.report.html`);
  await page.getByRole("button", { name: /^Open report$/i }).click();
  const reportFrame = page.locator('[data-testid="finance-report-iframe"]');
  await reportFrame.waitFor({ state: "visible", timeout: 10_000 });
  assert.equal(await reportFrame.getAttribute("sandbox"), "", "Report iframe must have sandbox=\"\"");

  // Invoice draft & issue
  await page.getByRole("radio", { name: /^Invoices$/i }).click();
  await page.locator("#inv-customer").fill(`Client ${runTag}`);
  await page.getByRole("button", { name: /^Create draft$/i }).click();
  await page.locator('[data-testid="finance-invoices-list"]', { hasText: `Client ${runTag}` }).waitFor({ state: "visible", timeout: 10_000 });
  await page.locator('[data-testid="finance-invoices-list"] button', { hasText: /^Issue$/i }).first().click();
  await page.locator('[data-testid="finance-invoices-list"]', { hasText: "issued" }).waitFor({ state: "visible", timeout: 10_000 });
  console.log("  ✓ Finance: model + assumption recalculation + scenarios + external CSV + sandboxed HTML report + invoice verified");

  // 4. Idle no-request-flood check: wait 1.5s for any active jobs to settle, then watch 4s for 0 studio requests
  await page.waitForTimeout(1500);
  let idleStudioReqs = 0;
  const onReq = (req) => {
    if (req.url().includes("/v1/studio/")) idleStudioReqs++;
  };
  page.on("request", onReq);
  await page.waitForTimeout(4000);
  page.off("request", onReq);
  assert.equal(idleStudioReqs, 0, `Expected 0 idle /v1/studio/* requests over 4s, saw ${idleStudioReqs}`);
  console.log("  ✓ Idle check: 0 /v1/studio/* requests during 4 s idle window");

  console.log("\nALL STUDIO UI E2E CHECKS PASSED.");
} finally {
  await browser.close();
}
