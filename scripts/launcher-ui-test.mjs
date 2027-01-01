#!/usr/bin/env node
/**
 * End-to-end Playwright test for Phase 5c External Windows Launcher UI (G3 Code & Devsist).
 * Exercises:
 * - E1: Clicking G3 Code / Devsist opens a separate top-level window (context.waitForEvent("page")), NO iframe inside Dev Box
 * - E2: Single instance under 8 rapid clicks (1 external page, 1 sessionId, 1 pid)
 * - E3: Zero-token-in-URL hand-off (POST /devspace/bootstrap -> 303 /, verified cookie session, no token/ticket in URL or history)
 * - E4: Not-installed UI state ("G3 Code isn't installed — set path") when app is missing
 * - E6: Closing external window != stop process; Stop explicitly stops process
 * - E7: Dock context menu (5 actions), compact status/logs card, Running apps panel, Explorer & Brain deep links
 * - E8: Crash -> error splash and recovery card -> Retry recovers in the external window; 0 /v1/launcher/* requests during 4 s idle
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const DEVBOX_URL = process.env.DEVBOX_URL || "http://127.0.0.1:1451";
const API_URL = process.env.DEVSPACE_API_URL || "http://127.0.0.1:3205";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@devspace.local";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "change-me-admin";

const REAL_MODE = process.env.DEVSPACE_LAUNCHER_REAL === "1" || process.env.DEVSPACE_LAUNCHER_REAL === "true";
const REAL_MEDIA_DIR = process.env.DEVSPACE_REAL_MEDIA_DIR || "";

async function runRealMode(browser) {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const makeContext = async (videoSubdir) => {
    const opts = { viewport: { width: 1440, height: 900 } };
    if (REAL_MEDIA_DIR && videoSubdir) {
      const dir = path.join(REAL_MEDIA_DIR, videoSubdir);
      fs.mkdirSync(dir, { recursive: true });
      opts.recordVideo = { dir, size: { width: 1440, height: 900 } };
    }
    return browser.newContext(opts);
  };

  const signIn = async (page) => {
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
  };

  const stopApps = async (page) => {
    await page.evaluate(async (apiUrl) => {
      for (const id of ["g3-code", "openbot"]) {
        await fetch(`${apiUrl}/v1/launcher/apps/${id}/stop`, {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: "{}",
        }).catch(() => {});
      }
    }, API_URL);
  };

  const readStatus = (page, id) =>
    page.evaluate(async ({ apiUrl, id }) => {
      const res = await fetch(`${apiUrl}/v1/launcher/apps/${id}`, { credentials: "include" });
      return (await res.json()).app;
    }, { apiUrl: API_URL, id });

  // --- 1. REAL G3 Code ---
  const g3Ctx = await makeContext("raw-g3-code");
  const g3Box = await g3Ctx.newPage();
  await signIn(g3Box);
  await stopApps(g3Box);

  const appsBefore = await g3Box.evaluate(async (apiUrl) => {
    const r = await fetch(`${apiUrl}/v1/launcher/apps`, { credentials: "include" });
    return (await r.json()).apps;
  }, API_URL);
  const g3Meta = appsBefore.find((a) => a.id === "g3-code");
  const devMeta = appsBefore.find((a) => a.id === "openbot");
  assert.ok(g3Meta?.installed && g3Meta.installMode !== "fixture", `G3 Code must be real (got ${JSON.stringify(g3Meta)})`);
  assert.ok(devMeta?.installed && devMeta.installMode !== "fixture", `Devsist must be real (got ${JSON.stringify(devMeta)})`);

  const g3Dock = g3Box.locator('button[data-dock-app="g3-code"]');
  const tG3Cold = Date.now();
  const [g3Page] = await Promise.all([
    g3Ctx.waitForEvent("page", { timeout: 30_000 }),
    g3Dock.click(),
  ]);
  await g3Page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { timeout: 30_000 });
  await g3Page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  const g3ColdMs = Date.now() - tG3Cold;
  const g3Url = g3Page.url();
  assert.ok(!/token|ticket|dsh_|dsp_|code=/i.test(g3Url), `Token leaked in G3 Code URL: ${g3Url}`);
  assert.equal(await g3Box.locator('iframe[data-testid="launcher-embed-iframe"]').count(), 0, "Expected 0 iframes in Dev Box");

  const g3Cookies = await g3Ctx.cookies(g3Url);
  const g3Session = g3Cookies.find((c) => c.name.startsWith("t3_session"));
  assert.ok(g3Session && g3Session.httpOnly && g3Session.sameSite === "Lax", `Expected HttpOnly SameSite=Lax t3_session cookie, got: ${JSON.stringify(g3Cookies)}`);
  await g3Page.waitForTimeout(500);
  const g3Title = await g3Page.title();
  assert.match(g3Title, /G3 Code.*DevSpace/i, `Expected G3 Code — DevSpace title, got: ${g3Title}`);

  // Click "Start without an agent" if on welcome screen so workspaces shell is visible
  const startNoAgent = g3Page.getByRole("button", { name: /start without an agent/i });
  if (await startNoAgent.isVisible().catch(() => false)) {
    await startNoAgent.click();
    await g3Page.waitForTimeout(1000);
  }
  const g3Status = await readStatus(g3Box, "g3-code");
  assert.equal(g3Status.state, "ready");
  if (REAL_MEDIA_DIR) {
    await g3Page.screenshot({ path: path.join(REAL_MEDIA_DIR, "g3-code-workspaces.png") });
  }

  // Explorer "Open in G3 Code" deep link
  await g3Box.bringToFront();
  await g3Box.locator('button[data-dock-app="explorer"]').click();
  await g3Box.locator(".ds-fs-open-g3").waitFor({ state: "visible", timeout: 10_000 });
  await g3Box.locator(".ds-fs-open-g3").click();
  await g3Box.waitForTimeout(600);
  const g3OpenTarget = (await (await fetch(`${g3Status.origin}/open`)).json()).open;
  assert.match(String(g3OpenTarget?.path ?? ""), /^\/workspaces/, `Expected /workspaces deep link, got: ${JSON.stringify(g3OpenTarget)}`);

  // Warm reopen G3 Code
  await g3Page.close();
  await g3Box.waitForTimeout(300);
  const tG3Warm = Date.now();
  const [g3Page2] = await Promise.all([
    g3Ctx.waitForEvent("page", { timeout: 15_000 }),
    g3Dock.click(),
  ]);
  await g3Page2.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { timeout: 15_000 });
  await g3Page2.waitForLoadState("domcontentloaded");
  const g3WarmMs = Date.now() - tG3Warm;
  const g3IdleStatus = await readStatus(g3Box, "g3-code");
  console.log(`[PASS] REAL G3 Code: cold=${g3ColdMs}ms, warm=${g3WarmMs}ms, rss=${Math.round((g3IdleStatus.rssBytes ?? 0) / 1048576)}MB, title="${g3Title}", open=${g3OpenTarget.path}`);
  await g3Page2.close();
  await stopApps(g3Box);
  await g3Ctx.close();

  // --- 2. REAL Devsist ---
  const devCtx = await makeContext("raw-devsist");
  const devBox = await devCtx.newPage();
  await signIn(devBox);
  await stopApps(devBox);

  const devDock = devBox.locator('button[data-dock-app="openbot"]');
  const tDevCold = Date.now();
  const [devPage] = await Promise.all([
    devCtx.waitForEvent("page", { timeout: 20_000 }),
    devDock.click(),
  ]);
  await devPage.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { timeout: 20_000 });
  await devPage.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
  const devColdMs = Date.now() - tDevCold;
  const devUrl = devPage.url();
  assert.ok(!/token|ticket|dsh_|dsp_|code=/i.test(devUrl), `Token leaked in Devsist URL: ${devUrl}`);

  const devCookies = await devCtx.cookies(devUrl);
  const devSession = devCookies.find((c) => c.name === "DevsistSession");
  assert.ok(devSession && devSession.httpOnly && devSession.sameSite === "Lax", `Expected HttpOnly SameSite=Lax DevsistSession cookie, got: ${JSON.stringify(devCookies)}`);
  const devTitle = await devPage.title();
  assert.match(devTitle, /Devsist.*DevSpace/i, `Expected Devsist — DevSpace title, got: ${devTitle}`);
  const devBody = await devPage.evaluate(() => document.body?.innerText ?? "");
  assert.match(devBody, /Morning briefing/i, "Expected Morning briefing visible in Devsist");
  const devStatus = await readStatus(devBox, "openbot");
  assert.equal(devStatus.state, "ready");
  if (REAL_MEDIA_DIR) {
    await devPage.screenshot({ path: path.join(REAL_MEDIA_DIR, "devsist-briefing.png") });
  }

  // Warm reopen Devsist
  await devPage.close();
  await devBox.waitForTimeout(300);
  const tDevWarm = Date.now();
  const [devPage2] = await Promise.all([
    devCtx.waitForEvent("page", { timeout: 15_000 }),
    devDock.click(),
  ]);
  await devPage2.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { timeout: 15_000 });
  await devPage2.waitForLoadState("domcontentloaded");
  const devWarmMs = Date.now() - tDevWarm;

  // Brain "Open Devsist chat" deep link
  await devBox.bringToFront();
  await devBox.locator('button[data-dock-app="brain"]').click();
  await devBox.locator('[data-testid="brain-open-devsist"]').waitFor({ state: "visible", timeout: 10_000 });
  await devBox.locator('[data-testid="brain-open-devsist"]').click();
  await devBox.waitForTimeout(600);
  const devOpenTarget = (await (await fetch(`${devStatus.origin}/open`)).json()).open;
  assert.match(String(devOpenTarget?.chatId ?? ""), /brain-today/, `Expected brain-today deep link, got: ${JSON.stringify(devOpenTarget)}`);
  await devPage2.reload({ waitUntil: "networkidle" });
  const devIdleStatus = await readStatus(devBox, "openbot");
  if (REAL_MEDIA_DIR) {
    await devPage2.screenshot({ path: path.join(REAL_MEDIA_DIR, "devsist-brain-chat.png") });
  }
  console.log(`[PASS] REAL Devsist: cold=${devColdMs}ms, warm=${devWarmMs}ms, rss=${Math.round((devIdleStatus.rssBytes ?? 0) / 1048576)}MB, title="${devTitle}", open=${devOpenTarget.chatId}`);

  // Verify idle stop when LAUNCHER_IDLE_MS is short (optional check if DEVSPACE_VERIFY_IDLE_STOP=1)
  if (process.env.DEVSPACE_VERIFY_IDLE_STOP === "1") {
    await devPage2.close();
    // Use the idle timeout the API actually runs with (reported by the status), not the test's own env:
    // the API defaults to 5 minutes unless it was started with LAUNCHER_IDLE_MS.
    const beforeIdle = await readStatus(devBox, "openbot");
    const apiIdleMs = Number(beforeIdle.idleTimeoutMs) || Number(process.env.LAUNCHER_IDLE_MS ?? 8000);
    const waitMs = apiIdleMs + 5000;
    console.log(`[INFO] REAL idle stop: API idle timeout ${apiIdleMs} ms, waiting ${waitMs} ms`);
    await devBox.waitForTimeout(waitMs);
    const afterIdle = await readStatus(devBox, "openbot");
    assert.equal(afterIdle.state, "stopped", `Expected Devsist to idle-stop, got state=${afterIdle.state}`);
    console.log("[PASS] REAL idle stop: Devsist stopped automatically after idle timeout");
  } else {
    await devPage2.close();
    await stopApps(devBox);
  }
  await devCtx.close();
  console.log("ALL PHASE 5D REAL-APP END-TO-END TESTS PASSED");
}


const browser = await chromium.launch({
  headless: true,
  args: ["--disable-gpu", "--disable-dev-shm-usage", "--no-sandbox"],
});

try {
  if (REAL_MODE) {
    await runRealMode(browser);
    process.exit(0);
  }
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

  // Ensure both apps start clean (stopped)
  await page.evaluate(async (apiUrl) => {
    for (const id of ["g3-code", "openbot"]) {
      await fetch(`${apiUrl}/v1/launcher/apps/${id}/stop`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: "{}",
      }).catch(() => {});
    }
  }, API_URL);
  await page.reload({ waitUntil: "networkidle" });
  await page.locator(".ds-desktop").waitFor({ state: "visible", timeout: 20_000 });

  // E8 (pre-launch): Zero idle polling before any app is started
  const idleRequests = [];
  const onReq = (req) => {
    if (req.url().includes("/v1/launcher/")) idleRequests.push(`${req.method()} ${req.url()}`);
  };
  await page.waitForTimeout(800);
  page.on("request", onReq);
  await page.waitForTimeout(4000);
  page.off("request", onReq);
  assert.equal(idleRequests.length, 0, `Expected 0 idle launcher requests, got: ${idleRequests.join(", ")}`);
  console.log("[PASS] E8 (pre-launch): 0 /v1/launcher/* requests during 4 s idle");

  // E1 + E3: Cold open G3 Code from dock -> opens external Playwright Page, NO iframe inside Dev Box
  const g3Dock = page.locator('button[data-dock-app="g3-code"]');
  const t0 = Date.now();
  const [g3Page] = await Promise.all([
    ctx.waitForEvent("page", { timeout: 15_000 }),
    g3Dock.click(),
  ]);
  await g3Page.waitForSelector('body[data-devspace-app="g3-code"][data-devspace-auth="verified"]', { timeout: 15_000 });
  const coldMs = Date.now() - t0;
  assert.ok(coldMs < 3000, `Cold open took ${coldMs} ms (budget < 3000 ms)`);

  // Verify NO embedded iframe in Dev Box
  assert.equal(await page.locator('iframe[data-testid="launcher-embed-iframe"]').count(), 0, "Expected 0 embedded iframes in Dev Box");

  // Verify zero token/ticket in URL or history
  const g3Url = g3Page.url();
  assert.ok(g3Url.startsWith("http://127.0.0.1:"), `Unexpected external URL: ${g3Url}`);
  assert.ok(!/token|ticket|dsh_|dsp_|auth/i.test(g3Url), `Token leaked into external URL: ${g3Url}`);
  const g3HistLen = await g3Page.evaluate(() => window.history.length);
  assert.ok(g3HistLen <= 2, `Unexpected history entries: ${g3HistLen}`);
  console.log(`[PASS] E1+E3 (cold external open): ${coldMs} ms, url=${g3Url}, auth=verified, 0 iframes`);

  // Verify dock shows ready state
  await page.waitForFunction(() => {
    const slot = document.querySelector('.ds-dock-slot[data-app-id="g3-code"]');
    return slot?.getAttribute("data-launcher-state") === "ready";
  }, { timeout: 10_000 });

  const initialStatus = await page.evaluate(async (apiUrl) => {
    const res = await fetch(`${apiUrl}/v1/launcher/apps/g3-code`, { credentials: "include" });
    return (await res.json()).app;
  }, API_URL);
  assert.ok(initialStatus.sessionId && initialStatus.pid, "Expected active sessionId and pid");

  // E2: Single instance under 8 rapid clicks (1 external page, 1 sessionId, 1 pid)
  const pagesBefore = ctx.pages().length;
  for (let i = 0; i < 8; i += 1) {
    await g3Dock.click();
  }
  await page.waitForTimeout(400);
  assert.equal(ctx.pages().length, pagesBefore, `Expected single external window after 8 rapid clicks, got ${ctx.pages().length} pages`);
  const afterRapid = await page.evaluate(async (apiUrl) => {
    const res = await fetch(`${apiUrl}/v1/launcher/apps/g3-code`, { credentials: "include" });
    return (await res.json()).app;
  }, API_URL);
  assert.equal(afterRapid.sessionId, initialStatus.sessionId, "Expected same sessionId after rapid clicks");
  assert.equal(afterRapid.pid, initialStatus.pid, "Expected same pid after rapid clicks");
  console.log(`[PASS] E2 (single instance): 8 rapid clicks -> 1 external page, sessionId=${afterRapid.sessionId}, pid=${afterRapid.pid}`);

  // E6: Closing external window does NOT stop backend; warm reopen opens a new external window fast
  await g3Page.close();
  await page.waitForTimeout(300);
  const afterClose = await page.evaluate(async (apiUrl) => {
    const res = await fetch(`${apiUrl}/v1/launcher/apps/g3-code`, { credentials: "include" });
    return (await res.json()).app;
  }, API_URL);
  assert.equal(afterClose.state, "ready", "Closing external window must not stop backend process");

  const tWarm = Date.now();
  const [g3Page2] = await Promise.all([
    ctx.waitForEvent("page", { timeout: 10_000 }),
    g3Dock.click(),
  ]);
  await g3Page2.waitForSelector('body[data-devspace-app="g3-code"][data-devspace-auth="verified"]', { timeout: 10_000 });
  const warmMs = Date.now() - tWarm;
  assert.ok(warmMs < 1500, `Warm external reopen took ${warmMs} ms`);
  console.log(`[PASS] E6 (close != stop + warm reopen): backend stayed ready, warm reopen in ${warmMs} ms`);

  // E7: Dock right-click context menu & compact logs card (still 0 iframes)
  await g3Dock.click({ button: "right" });
  const menu = page.getByRole("menu", { name: /g3 code actions/i });
  await menu.waitFor({ state: "visible", timeout: 5_000 });
  for (const label of [/focus window/i, /restart/i, /stop process/i, /view logs/i, /open folder in g3 code/i]) {
    assert.ok(await menu.getByRole("menuitem", { name: label }).isVisible(), `Missing context menu item: ${label}`);
  }
  await menu.getByRole("menuitem", { name: /view logs/i }).click();
  await page.locator('[data-launcher-window="g3-code"]').waitFor({ state: "visible", timeout: 8_000 });
  await page.locator('[data-testid="launcher-logs-output"]').waitFor({ state: "visible", timeout: 8_000 });
  assert.equal(await page.locator('iframe[data-testid="launcher-embed-iframe"]').count(), 0);
  await page.locator('[data-launcher-window="g3-code"]').getByRole("button", { name: /close card/i }).click();
  console.log("[PASS] E7 (context menu + compact logs card): all 5 items present, logs drawer works, 0 iframes");

  // E7: Running apps panel in TopStatusBar
  await page.getByRole("button", { name: /running apps/i }).click();
  const panel = page.locator('[data-testid="running-apps-panel"]');
  await panel.waitFor({ state: "visible", timeout: 8_000 });
  const g3RowText = await panel.locator('[data-testid="running-apps-row-g3-code"]').innerText();
  assert.match(g3RowText, /RAM:/);
  assert.match(g3RowText, /PID:/);
  await panel.locator('[data-testid="running-apps-row-g3-code"]').getByRole("button", { name: /^logs$/i }).click();
  await panel.locator('[data-testid="running-apps-logs-g3-code"]').waitFor({ state: "visible", timeout: 5_000 });
  await page.getByRole("button", { name: /running apps/i }).click();
  console.log("[PASS] E7 (Running apps panel): live metrics + logs drawer verified");

  // E8: Crash -> recovery card -> Retry restarts in the external splash window
  await page.evaluate(async ({ apiUrl, appOrigin }) => {
    for (let i = 0; i < 40; i++) {
      const st = await fetch(`${apiUrl}/v1/launcher/apps/g3-code`, { credentials: "include" }).then((r) => r.json());
      if (st.app?.state === "crashed") return;
      const target = st.app?.origin || appOrigin;
      if (target) await fetch(`${target}/crash`, { method: "POST" }).catch(() => {});
      await new Promise((r) => setTimeout(r, 350));
    }
  }, { apiUrl: API_URL, appOrigin: afterClose.origin });
  if (!g3Page2.isClosed()) await g3Page2.close();

  // Trigger start on crashed app -> opens an error splash and the compact recovery card
  const [g3Page3] = await Promise.all([
    ctx.waitForEvent("page", { timeout: 15_000 }),
    g3Dock.click(),
  ]);
  await page.locator('[data-testid="launcher-error-card"]').waitFor({ state: "visible", timeout: 10_000 });
  await g3Page3.locator('.ds-ls-screen').waitFor({ state: "visible", timeout: 10_000 });
  await g3Page3.waitForFunction(() => document.documentElement.getAttribute("data-stage") === "error", null, { timeout: 10_000 });
  assert.equal(await g3Page3.locator(".ds-ls-retry").isVisible(), true, "Error splash must offer Retry");
  const pagesBeforeRetry = ctx.pages().length;
  await page.locator('[data-testid="launcher-error-card"]').getByRole("button", { name: /^retry$/i }).click();
  await g3Page3.waitForSelector('body[data-devspace-app="g3-code"][data-devspace-auth="verified"]', { timeout: 15_000 });
  assert.equal(ctx.pages().length, pagesBeforeRetry, "Retry should reuse the external splash window");
  console.log("[PASS] E8 (crash recovery): crashed -> error splash + recovery card -> Retry recovered in the external window");

  // E7: Explorer "Open in G3 Code" deep link
  await page.locator('button[data-dock-app="explorer"]').click();
  await page.locator(".ds-fs-open-g3").waitFor({ state: "visible", timeout: 10_000 });
  await page.locator(".ds-fs-open-g3").click();
  await page.waitForTimeout(400);
  const g3Origin = await page.evaluate(async (apiUrl) => {
    const st = await (await fetch(`${apiUrl}/v1/launcher/apps/g3-code`, { credentials: "include" })).json();
    return st.app.origin;
  }, API_URL);
  const g3OpenTarget = (await (await fetch(`${g3Origin}/open`)).json()).open;
  assert.match(String(g3OpenTarget?.path ?? ""), /^\/workspaces/, `Expected /workspaces deep link, got: ${JSON.stringify(g3OpenTarget)}`);
  console.log(`[PASS] E7 (Explorer deep link): G3 Code received target ${g3OpenTarget.path}`);

  // E7: Brain "Open Devsist chat" deep link -> opens Devsist external window
  await page.locator('button[data-dock-app="brain"]').click();
  await page.locator('[data-testid="brain-open-devsist"]').waitFor({ state: "visible", timeout: 10_000 });
  const [devPage] = await Promise.all([
    ctx.waitForEvent("page", { timeout: 15_000 }),
    page.locator('[data-testid="brain-open-devsist"]').click(),
  ]);
  await devPage.waitForSelector('body[data-devspace-app="openbot"][data-devspace-auth="verified"]', { timeout: 15_000 });
  const devOpenText = await devPage.locator('[data-testid="fixture-open-target"]').innerText();
  assert.match(devOpenText, /brain-today/, `Expected brain-today target in Devsist external window, got: ${devOpenText}`);
  console.log(`[PASS] E7 (Brain deep link): Devsist external window opened with "${devOpenText}"`);

  // E6 + E8 (post-stop): Stop both apps explicitly and verify 0 idle requests
  await page.locator('button[data-dock-app="openbot"]').click({ button: "right" });
  await page.getByRole("menu", { name: /devsist actions/i }).getByRole("menuitem", { name: /stop process/i }).click();
  await page.waitForFunction(() => {
    const slot = document.querySelector('.ds-dock-slot[data-app-id="openbot"]');
    return slot?.getAttribute("data-launcher-state") === "stopped";
  }, { timeout: 10_000 });

  await g3Dock.click({ button: "right" });
  await page.getByRole("menu", { name: /g3 code actions/i }).getByRole("menuitem", { name: /stop process/i }).click();
  await page.waitForFunction(() => {
    const slot = document.querySelector('.ds-dock-slot[data-app-id="g3-code"]');
    return slot?.getAttribute("data-launcher-state") === "stopped";
  }, { timeout: 10_000 });

  const postStopRequests = [];
  const onPostStopReq = (req) => {
    if (req.url().includes("/v1/launcher/")) postStopRequests.push(`${req.method()} ${req.url()}`);
  };
  await page.waitForTimeout(500);
  page.on("request", onPostStopReq);
  await page.waitForTimeout(4000);
  page.off("request", onPostStopReq);
  assert.equal(postStopRequests.length, 0, `Expected 0 launcher requests after stop, got: ${postStopRequests.join(", ")}`);
  console.log("[PASS] E6+E8 (post-stop): Both apps stopped cleanly; 0 /v1/launcher/* requests during 4 s idle");

  // E4: Verify "not_installed" UI state ("G3 Code isn't installed — set path")
  await page.route(`${API_URL}/v1/launcher/apps/g3-code/start`, async (route) => {
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ code: "not_installed", error: "G3 Code isn't installed — set path" }),
    });
  });
  await g3Dock.click();
  const setupCard = page.locator('[data-testid="launcher-not-installed"]');
  await setupCard.waitFor({ state: "visible", timeout: 8_000 });
  const setupHeading = await setupCard.locator("h2").innerText();
  assert.match(setupHeading, /G3 Code isn't installed — set path/i);
  await page.unroute(`${API_URL}/v1/launcher/apps/g3-code/start`);
  console.log(`[PASS] E4 (not_installed UI): displayed "${setupHeading}"`);

  console.log("ALL PHASE 5C EXTERNAL WINDOW UI TESTS PASSED");
} finally {
  await browser.close();
}
