#!/usr/bin/env node
/**
 * End-to-end Playwright test + media capture for Phase 09b Extra Studio Harnesses UI
 * (Documents, Diagrams, Data, Images, Audio).
 */
import assert from "node:assert/strict";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const AxeBuilder = require("@axe-core/playwright").default;

const DEVBOX_URL = process.env.DEVBOX_URL || "http://127.0.0.1:1429";
const API_URL = process.env.DEVSPACE_API_URL || "http://127.0.0.1:3019";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@devspace.local";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "change-me-admin";
const CAPTURE_DIR = process.env.CAPTURE_DIR || "";
const WS_ROOT = process.env.DEVSPACE_WORKSPACE_ROOT || "";

const runTag = "eh-" + Date.now().toString(36);

if (CAPTURE_DIR) {
  mkdirSync(CAPTURE_DIR, { recursive: true });
}

function makeTinyWavBuffer(durationSec = 1.5, sampleRate = 8000) {
  const numSamples = Math.floor(durationSec * sampleRate);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numSamples; i++) {
    const val = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 14000);
    buf.writeInt16LE(val, 44 + i * 2);
  }
  return buf;
}

// 16x16 valid PNG (solid cyan/indigo pattern) using zlib
import { deflateSync } from "node:zlib";
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}
function makeTestPngBuffer(w = 64, h = 64) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      raw[row + 1 + x * 3] = (x * 4) % 255;
      raw[row + 1 + x * 3 + 1] = (y * 4) % 255;
      raw[row + 1 + x * 3 + 2] = 190;
    }
  }
  const idat = deflateSync(raw);
  return Buffer.concat([sig, pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", Buffer.alloc(0))]);
}

async function checkA11y(page, label) {
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  const dom = await page.evaluate(() => {
    const isVisible = (el) => {
      const s = getComputedStyle(el);
      if (s.display === "none" || s.visibility === "hidden" || parseFloat(s.opacity) < 0.05) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    let smallCount = 0;
    let firstSmall = "";
    for (const el of document.querySelectorAll(".ds-sp *")) {
      if (!isVisible(el)) continue;
      const hasText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
      if (!hasText) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 10.9) {
        smallCount++;
        if (!firstSmall) firstSmall = `${el.tagName.toLowerCase()}.${el.className} (${fs}px)`;
      }
    }
    const overflows = [];
    for (const el of document.querySelectorAll(".ds-window, .ds-window-body, .ds-sp, .ds-sp-band, .ds-dock")) {
      if (!isVisible(el)) continue;
      const diff = Math.round(el.scrollWidth - el.clientWidth);
      if (diff > 2) overflows.push(`.${el.className} (+${diff}px)`);
    }
    return { smallCount, firstSmall, overflows };
  });
  if (axe.violations.length > 0) {
    console.log(`  ⚠ a11y [${label}] violations:`, JSON.stringify(axe.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary })),
    })), null, 2));
    if (!process.env.ALLOW_A11Y_REPORT) {
      assert.equal(axe.violations.length, 0, `[${label}] axe violations: ${axe.violations.length}`);
    }
  }
  assert.equal(dom.smallCount, 0, `[${label}] text < 11px: ${dom.firstSmall}`);
  assert.equal(dom.overflows.length, 0, `[${label}] horizontal overflow: ${dom.overflows.join(", ")}`);
  console.log(`  ✓ a11y [${label}]: axe=0 smallText=0 overflow=0`);
}

async function runPaletteCommand(page, query) {
  await page.keyboard.press("Control+k");
  const dlg = page.locator(".ds-cmdk");
  await dlg.waitFor({ state: "visible", timeout: 5_000 });
  const input = dlg.locator("input").first();
  await input.fill(query);
  await page.waitForTimeout(150);
  const firstItem = dlg.locator('[role="option"], .ds-cmdk-item').first();
  if (await firstItem.count()) await firstItem.click();
  if (await dlg.isVisible()) await page.keyboard.press("Escape");
  await dlg.waitFor({ state: "hidden", timeout: 3_000 }).catch(async () => {
    await page.locator(".ds-cmdk-backdrop").click({ position: { x: 10, y: 10 } }).catch(() => {});
  });
  await page.waitForTimeout(260);
}

async function setThemeAndContrast(page, themeId, highContrast = false) {
  const curTheme = await page.evaluate(() => document.documentElement.getAttribute("data-theme"));
  if (curTheme !== themeId) {
    const name = themeId === "sketchbook" ? "Sketchbook" : themeId === "studio" ? "Studio" : "Gaming";
    await runPaletteCommand(page, `Switch theme to ${name}`);
  }
  const curHc = await page.evaluate(() => document.documentElement.getAttribute("data-contrast") === "high");
  if (curHc !== highContrast) {
    await runPaletteCommand(page, highContrast ? "Enable High Contrast Mode" : "Disable High Contrast Mode");
  }
}

const browser = await chromium.launch({
  headless: true,
  args: ["--disable-gpu", "--disable-dev-shm-usage", "--no-sandbox"],
});

const metrics = { openMs: {}, a11yChecks: 0, idleStudioRequests: 0, cls: 0, scrollFps: 0 };

try {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    ...(CAPTURE_DIR ? { recordVideo: { dir: CAPTURE_DIR, size: { width: 1280, height: 720 } } } : {}),
  });
  const page = await ctx.newPage();
  await page.addInitScript((url) => {
    sessionStorage.setItem("devspace.boot.played.v1", "1");
    localStorage.setItem("devspace-dev-box-api", url);
    window.__cls = 0;
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (!e.hadRecentInput) window.__cls += e.value;
        }
      }).observe({ type: "layout-shift", buffered: true });
    } catch {}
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

  // Dismiss welcome tour if present
  const skipTour = page.getByRole("button", { name: /skip tour|close|got it/i });
  if (await skipTour.count()) {
    await skipTour.first().click().catch(() => {});
  }

  // Start from a clean studio rate-limit window: the heavy-job quota (6 per 10 minutes) is shared by
  // every studio action of this user, and one full pass uses more than that, so a second run within
  // 10 minutes would otherwise get 429s.
  const resetStudioQuota = async () => {
    const resetStatus = await page.evaluate(async (apiUrl) => {
      const r = await fetch(apiUrl + "/v1/admin/studio/rate-limits/reset", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: "{}" });
      return r.status;
    }, API_URL);
    assert.equal(resetStatus, 200, `Could not reset studio rate limits (status ${resetStatus})`);
  };
  await resetStudioQuota();

  // Prepare fixture files in user workspace
  const extDir = `/extra-ui-${runTag}`;
  const whoami = await page.evaluate(async (apiUrl) => {
    const r = await fetch(apiUrl + "/v1/me", { credentials: "include" });
    return r.json();
  }, API_URL);
  const userId = whoami.user?.id || whoami.id;

  // Create CSV via API
  await page.evaluate(async ({ apiUrl, dir }) => {
    const post = (p, body) =>
      fetch(apiUrl + p, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    await post("/v1/devbox/fs/mkdir", { path: "/", name: dir.replace(/^\//, "") });
    await post("/v1/devbox/fs/file", {
      path: dir,
      name: "metrics.csv",
      content: "Month,Revenue,Users\nJan,45000,120\nFeb,52000,148\nMar,61000,190\nApr,68500,230\n",
    });
  }, { apiUrl: API_URL, dir: extDir });

  // Write binary PNG & WAV directly into user's workspace directory on disk
  const wsBase = WS_ROOT || "/tmp/devspace-workspaces";
  const userExtDir = path.join(wsBase, userId, "workspaces", extDir.replace(/^\//, ""));
  mkdirSync(userExtDir, { recursive: true });
  writeFileSync(path.join(userExtDir, "sample.png"), makeTestPngBuffer(96, 96));
  writeFileSync(path.join(userExtDir, "sample.wav"), makeTinyWavBuffer(1.5));

  // 1. DOCUMENTS
  let t0 = performance.now();
  await page.locator('.ds-dock button[aria-label="Open Docs"]').click();
  await page.locator('[data-testid="documents-app"]').waitFor({ state: "visible", timeout: 10_000 });
  metrics.openMs.documents = Math.round(performance.now() - t0);
  assert.ok(metrics.openMs.documents < 1500, `Documents openMs=${metrics.openMs.documents}`);
  console.log(`  ✓ Documents opened in ${metrics.openMs.documents} ms`);

  await page.locator("#doc-new-title").fill(`Brief ${runTag}`);
  await page.getByRole("button", { name: /^Create document$/i }).click();
  await page.getByRole("button", { name: "Export HTML + PDF + DOCX" }).waitFor({ state: "visible", timeout: 10_000 });
  await page.getByRole("button", { name: "Export HTML + PDF + DOCX" }).click();
  await page.locator('[data-testid="studio-jobs-tray"]').first().waitFor({ state: "visible", timeout: 30_000 });
  // Switch to PDF Viewer & Tools -> thumbnails + OCR disabled notice
  await page.getByRole("tab", { name: /PDF Viewer/i }).click();
  await page.locator('[data-testid="doc-pdf-viewer"]').waitFor({ state: "visible", timeout: 15_000 });
  await page.getByRole("button", { name: /Generate page thumbnails/i }).click();
  await page.locator('[data-testid="doc-thumbnails-grid"] img').first().waitFor({ state: "visible", timeout: 30_000 });
  await page.locator('[data-testid="doc-ocr-btn"]').click();
  await page.locator('[data-testid="studio-disabled-notice"]').waitFor({ state: "visible", timeout: 10_000 });
  console.log("  ✓ Documents: create, export HTML/PDF/DOCX, PDF thumbnails, OCR disabled state");

  await checkA11y(page, "documents-gaming");
  metrics.a11yChecks++;
  if (CAPTURE_DIR) {
    await page.screenshot({ path: path.join(CAPTURE_DIR, "documents-dark.png") });
    await setThemeAndContrast(page, "sketchbook", false);
    await checkA11y(page, "documents-sketchbook");
    metrics.a11yChecks++;
    await page.screenshot({ path: path.join(CAPTURE_DIR, "documents-light.png") });
    await setThemeAndContrast(page, "gaming", false);
  }

  // 2. DIAGRAMS
  t0 = performance.now();
  await page.locator('.ds-dock button[aria-label="Open Diagrams"]').click();
  await page.locator('[data-testid="diagrams-app"]').waitFor({ state: "visible", timeout: 10_000 });
  metrics.openMs.diagrams = Math.round(performance.now() - t0);
  assert.ok(metrics.openMs.diagrams < 1500, `Diagrams openMs=${metrics.openMs.diagrams}`);
  console.log(`  ✓ Diagrams opened in ${metrics.openMs.diagrams} ms`);

  // Test live syntax validation error first
  await page.locator("#diag-source").fill("not a valid mermaid diagram %%%");
  await page.locator('[data-testid="diagram-validation-error"]').waitFor({ state: "visible", timeout: 10_000 });
  // Switch back to valid flowchart and render SVG
  await page.getByRole("button", { name: /^flowchart$/i }).click();
  await page.locator('[data-testid="diagram-validation-badge"]', { hasText: /Valid syntax/i }).waitFor({ state: "visible", timeout: 10_000 });
  await page.locator('[data-testid="diagram-render-btn"]').click();
  await page.locator('[data-testid="diagram-svg-stage"] img').waitFor({ state: "visible", timeout: 30_000 });
  console.log("  ✓ Diagrams: live validation error + valid syntax + SVG render preview");

  await checkA11y(page, "diagrams-gaming");
  metrics.a11yChecks++;
  if (CAPTURE_DIR) {
    await page.screenshot({ path: path.join(CAPTURE_DIR, "diagrams-dark.png") });
    await setThemeAndContrast(page, "sketchbook", false);
    await page.screenshot({ path: path.join(CAPTURE_DIR, "diagrams-light.png") });
    await setThemeAndContrast(page, "gaming", false);
  }

  // 3. DATA
  t0 = performance.now();
  await page.locator('.ds-dock button[aria-label="Open Data"]').click();
  await page.locator('[data-testid="data-app"]').waitFor({ state: "visible", timeout: 10_000 });
  metrics.openMs.data = Math.round(performance.now() - t0);
  assert.ok(metrics.openMs.data < 1500, `Data openMs=${metrics.openMs.data}`);
  console.log(`  ✓ Data opened in ${metrics.openMs.data} ms`);

  await page.locator("#data-file-path").fill(`/workspaces${extDir}/metrics.csv`);
  await page.locator('[data-testid="data-run-sql-btn"]').click();
  await page.locator('[data-testid="data-table-panel"] tbody tr').first().waitFor({ state: "visible", timeout: 30_000 });
  await page.locator('[data-testid="data-build-chart-btn"]').click();
  await page.locator('[data-testid="data-vega-chart"] svg').first().waitFor({ state: "visible", timeout: 30_000 });
  console.log("  ✓ Data: DuckDB SQL table + lazy Vega-Lite chart rendered");

  await checkA11y(page, "data-gaming");
  metrics.a11yChecks++;
  if (CAPTURE_DIR) {
    await page.screenshot({ path: path.join(CAPTURE_DIR, "data-dark.png") });
    await setThemeAndContrast(page, "sketchbook", false);
    await page.screenshot({ path: path.join(CAPTURE_DIR, "data-light.png") });
    await setThemeAndContrast(page, "gaming", true);
    await checkA11y(page, "data-high-contrast");
    metrics.a11yChecks++;
    await page.screenshot({ path: path.join(CAPTURE_DIR, "data-high-contrast.png") });
    await setThemeAndContrast(page, "gaming", false);
  }

  // Documents, diagrams and data already use the 6-heavy-jobs-per-10-minutes quota; start the second half fresh.
  await resetStudioQuota();

  // 4. IMAGES
  t0 = performance.now();
  await page.locator('.ds-dock button[aria-label="Open Images"]').click();
  await page.locator('[data-testid="images-app"]').waitFor({ state: "visible", timeout: 10_000 });
  metrics.openMs.images = Math.round(performance.now() - t0);
  assert.ok(metrics.openMs.images < 1500, `Images openMs=${metrics.openMs.images}`);
  console.log(`  ✓ Images opened in ${metrics.openMs.images} ms`);

  await page.locator("#img-file-path").fill(`/workspaces${extDir}/sample.png`);
  await page.getByRole("button", { name: /^Inspect$/i }).click();
  await page.locator('[data-testid="images-info-strip"]').waitFor({ state: "visible", timeout: 10_000 });
  await page.locator("#img-width").fill("48");
  await page.locator('[data-testid="images-transform-btn"]').click();
  await page.locator('[data-testid="images-after-pane"] img').waitFor({ state: "visible", timeout: 30_000 });
  await page.locator('[data-testid="images-rembg-btn"]').click();
  await page.locator('[data-testid="studio-disabled-notice"]').waitFor({ state: "visible", timeout: 10_000 });
  console.log("  ✓ Images: info, transform before/after, rembg disabled state");

  await checkA11y(page, "images-gaming");
  metrics.a11yChecks++;
  if (CAPTURE_DIR) {
    await page.screenshot({ path: path.join(CAPTURE_DIR, "images-dark.png") });
    await setThemeAndContrast(page, "sketchbook", false);
    await page.screenshot({ path: path.join(CAPTURE_DIR, "images-light.png") });
    await setThemeAndContrast(page, "gaming", false);
  }

  // 5. AUDIO
  t0 = performance.now();
  await page.locator('.ds-dock button[aria-label="Open Audio"]').click();
  await page.locator('[data-testid="audio-app"]').waitFor({ state: "visible", timeout: 10_000 });
  metrics.openMs.audio = Math.round(performance.now() - t0);
  assert.ok(metrics.openMs.audio < 1500, `Audio openMs=${metrics.openMs.audio}`);
  console.log(`  ✓ Audio opened in ${metrics.openMs.audio} ms`);

  await page.locator("#audio-file-path").fill(`/workspaces${extDir}/sample.wav`);
  await page.getByRole("button", { name: /Probe & Open/i }).click();
  await page.locator('[data-testid="audio-probe-strip"]').waitFor({ state: "visible", timeout: 10_000 });
  await page.locator('[data-testid="audio-waveform-btn"]').click();
  await page.locator('[data-testid="audio-waveform-svg"] rect').first().waitFor({ state: "visible", timeout: 30_000 });
  await page.locator("#audio-trim-start").fill("100");
  await page.locator("#audio-trim-end").fill("800");
  await page.locator('[data-testid="audio-trim-btn"]').click();
  await page.locator('[data-testid="audio-output-preview"]').waitFor({ state: "visible", timeout: 30_000 });
  await page.locator('[data-testid="audio-transcribe-btn"]').click();
  await page.locator('[data-testid="studio-disabled-notice"]').waitFor({ state: "visible", timeout: 10_000 });
  console.log("  ✓ Audio: probe, waveform, trim output, whisper disabled state");

  await checkA11y(page, "audio-gaming");
  metrics.a11yChecks++;
  if (CAPTURE_DIR) {
    await page.screenshot({ path: path.join(CAPTURE_DIR, "audio-dark.png") });
    await setThemeAndContrast(page, "sketchbook", false);
    await page.screenshot({ path: path.join(CAPTURE_DIR, "audio-light.png") });
    await setThemeAndContrast(page, "gaming", false);
  }

  // 6. Ctrl+K Command Palette registration check
  await page.keyboard.press("Control+k");
  await page.locator(".ds-cmdk").waitFor({ state: "visible", timeout: 5_000 });
  await page.keyboard.type("Diagrams");
  await page.locator(".ds-cmdk", { hasText: /Diagrams/i }).waitFor({ state: "visible", timeout: 5_000 });
  await page.keyboard.press("Escape");
  console.log("  ✓ Ctrl+K command palette finds extra harness apps");

  // 7. Scroll FPS & CLS (measured on active player during scroll)
  const perfStats = await page.evaluate(async () => {
    window.__cls = 0;
    const body = document.querySelector(".ds-window-body");
    let frames = 0;
    const start = performance.now();
    await new Promise((resolve) => {
      function tick(now) {
        frames++;
        if (body) body.scrollTop = (frames % 2 === 0 ? 40 : 0);
        if (now - start >= 600) resolve();
        else requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
    const elapsed = (performance.now() - start) / 1000;
    return { fps: Math.round((frames / elapsed) * 10) / 10, cls: Math.round((window.__cls || 0) * 1000) / 1000 };
  });
  metrics.scrollFps = perfStats.fps;
  metrics.cls = perfStats.cls;
  assert.ok(metrics.cls < 0.05, `CLS ${metrics.cls} exceeded 0.05`);
  console.log(`  ✓ Scroll FPS=${metrics.scrollFps}, CLS=${metrics.cls}`);

  // 8. Idle check: 0 requests to /v1/studio/* over 4 s
  await page.waitForTimeout(800);
  let idleReqs = 0;
  page.on("request", (req) => {
    if (req.url().includes("/v1/studio/")) idleReqs++;
  });
  await page.waitForTimeout(4000);
  metrics.idleStudioRequests = idleReqs;
  assert.equal(idleReqs, 0, `Expected 0 idle studio requests, got ${idleReqs}`);
  console.log("  ✓ Idle check: 0 /v1/studio/* requests over 4 s");

  const videoPath = CAPTURE_DIR ? await page.video()?.path() : null;
  await ctx.close();
  if (CAPTURE_DIR && videoPath) {
    renameSync(videoPath, path.join(CAPTURE_DIR, "walkthrough.webm"));
    console.log(`  ✓ Video saved to ${path.join(CAPTURE_DIR, "walkthrough.webm")}`);
  }

  console.log("\nEXTRA HARNESSES UI TEST PASSED:", JSON.stringify(metrics));
} finally {
  await browser.close();
}
