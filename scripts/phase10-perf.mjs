// Phase 10 smoothness + memory profile (headless Chrome, CPU throttled).
import { chromium } from "playwright";
import fs from "node:fs";

const DEVBOX_URL = process.env.DEVBOX_URL ?? "http://127.0.0.1:1439";
const API_URL = process.env.DEVSPACE_API_URL ?? "http://127.0.0.1:3029";
const OUT = process.argv[2] ?? "/tmp/phase10-perf.json";
const THROTTLE = Number(process.env.CPU_THROTTLE ?? 4);
const IDLE_MS = Number(process.env.IDLE_MS ?? 300000);
const DO_IDLE = process.env.SKIP_IDLE !== "1";

const browser = await chromium.launch({ headless: true, args: ["--disable-gpu", "--disable-dev-shm-usage", "--no-sandbox", "--enable-precise-memory-info"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
await page.addInitScript((url) => {
  sessionStorage.setItem("devspace.boot.played.v1", "1");
  localStorage.setItem("devspace-dev-box-api", url);
  window.__long = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push({ start: e.startTime, dur: e.duration }); }).observe({ type: "longtask", buffered: true }); } catch {}
}, API_URL);
const cdp = await ctx.newCDPSession(page);
await cdp.send("Performance.enable");

async function login() {
  await page.goto(DEVBOX_URL, { waitUntil: "networkidle", timeout: 60000 });
  if (await page.locator('input[type="password"]').count()) {
    await page.getByLabel(/^email$/i).fill("admin@devspace.local");
    await page.locator('input[type="password"]').fill("change-me-admin");
    await page.getByRole("button", { name: /sign in/i }).click();
  }
  await page.locator(".ds-desktop").waitFor({ state: "visible", timeout: 30000 });
  const skip = page.getByRole("button", { name: /skip tour/i });
  if (await skip.count()) await skip.first().click().catch(() => {});
  await page.mouse.move(5, 450);
  await page.waitForTimeout(1500);
}
await login();

async function metrics() {
  await cdp.send("HeapProfiler.collectGarbage");
  await page.waitForTimeout(300);
  const { metrics } = await cdp.send("Performance.getMetrics");
  const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
  return { heapMB: +(m.JSHeapUsedSize / 1048576).toFixed(2), nodes: m.Nodes, listeners: m.JSEventListeners, documents: m.Documents };
}

function framesFromTrace(events) {
  // Use DrawFrame / BeginFrame presentation: count frames via "DrawFrame" is unreliable; use
  // consecutive PipelineReporter / frame times from cc: "Graphics.Pipeline" not available.
  // Fall back to rAF timestamps collected in page.
  return events;
}

async function rafSample(ms) {
  return page.evaluate(async (dur) => {
    const ts = [];
    await new Promise((resolve) => {
      function tick(t) { ts.push(t); if (t - ts[0] < dur) requestAnimationFrame(tick); else resolve(); }
      requestAnimationFrame(tick);
    });
    const d = [];
    for (let i = 1; i < ts.length; i++) d.push(ts[i] - ts[i - 1]);
    d.sort((a, b) => a - b);
    const q = (p) => d.length ? +d[Math.min(d.length - 1, Math.floor(p * d.length))].toFixed(2) : 0;
    return { frames: d.length, median: q(0.5), p95: q(0.95), max: +(d[d.length - 1] ?? 0).toFixed(2), over33: d.filter((x) => x > 33.4).length };
  }, ms);
}

async function longTasksSince(t0) {
  return page.evaluate((t) => window.__long.filter((e) => e.start >= t).map((e) => +e.dur.toFixed(1)), t0);
}
const now = () => page.evaluate(() => performance.now());

async function traceScenario(name, action) {
  await browser.startTracing(page, { categories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "blink", "cc", "toplevel"] });
  const t0 = await now();
  await action();
  const buf = await browser.stopTracing();
  const trace = JSON.parse(buf.toString());
  const events = trace.traceEvents ?? trace;
  // Main thread id
  const mainMeta = events.find((e) => e.ph === "M" && e.name === "thread_name" && e.args?.name === "CrRendererMain");
  const long = [];
  let layouts = 0, paints = 0;
  for (const e of events) {
    if (mainMeta && (e.pid !== mainMeta.pid || e.tid !== mainMeta.tid)) continue;
    if (e.ph === "X" && typeof e.dur === "number" && (e.name === "RunTask" || e.name === "ThreadControllerImpl::RunTask")) {
      if (e.dur > 50000) long.push(+(e.dur / 1000).toFixed(1));
    }
    if (e.name === "Layout") layouts++;
    if (e.name === "Paint") paints++;
  }
  const po = await longTasksSince(t0);
  return { scenario: name, traceLongTasksOver50ms: long, perfObserverLongTasks: po, layouts, paints };
}

const result = { throttle: THROTTLE };
await cdp.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });
await page.waitForTimeout(1000);

// Turbine idle
result.turbineIdleFrames = await rafSample(5000);
result.turbineIdleTrace = await traceScenario("turbine-idle", () => page.waitForTimeout(5000));

// Window drag + resize
await page.locator('.ds-dock button[aria-label="Open Explorer"]').click();
await page.waitForTimeout(1500);
const bar = page.locator(".ds-app-bar, .ds-window-bar, [class*='app-bar']").first();
const barBox = await bar.boundingBox().catch(() => null);
result.dragFrames = null;
if (barBox) {
  const sx = barBox.x + barBox.width / 2, sy = barBox.y + barBox.height / 2;
  result.dragTrace = await traceScenario("window-drag", async () => {
    const sampler = rafSample(3000);
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    for (let i = 1; i <= 40; i++) { await page.mouse.move(sx + Math.sin(i / 5) * 120, sy + Math.cos(i / 7) * 40); await page.waitForTimeout(40); }
    await page.mouse.up();
    result.dragFrames = await sampler;
  });
}
// resize via layout button? try edge handle
const handles = await page.evaluate(() => [...document.querySelectorAll("[class*='resize']")].map((e) => String(e.className)));
result.resizeHandles = handles;
const handle = page.locator("[class*='resize']").first();
const hb = await handle.boundingBox().catch(() => null);
if (hb) {
  result.resizeTrace = await traceScenario("window-resize", async () => {
    const sampler = rafSample(2500);
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 30; i++) { await page.mouse.move(hb.x + hb.width / 2 - i * 4, hb.y + hb.height / 2 - i * 2); await page.waitForTimeout(40); }
    await page.mouse.up();
    result.resizeFrames = await sampler;
  });
}
// close explorer
const close = page.locator('button[aria-label^="Close"]').first();
if (await close.count()) await close.click().catch(() => {});

// Hidden + reduced motion animation state
result.animationsRunningVisible = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length);
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });

// Memory: open/close every app twice
await page.waitForTimeout(1000);
result.heapBaseline = await metrics();
const labels = (await page.evaluate(() => [...document.querySelectorAll('.ds-dock button[aria-label^="Open "]')].map((b) => b.getAttribute("aria-label"))));
for (let round = 0; round < 2; round++) {
  for (const label of labels) {
    await page.locator('.ds-dock button[aria-label="' + label + '"]').click();
    await page.waitForTimeout(700);
    const c = page.locator('button[aria-label^="Close"]').first();
    if (await c.count()) await c.click().catch(() => {});
    await page.waitForTimeout(350);
  }
}
await page.waitForTimeout(1500);
result.heapAfterOpenClose = await metrics();
result.appsCycled = labels;

if (DO_IDLE) {
  await page.mouse.move(2, 2);
  result.heapIdleStart = await metrics();
  await page.waitForTimeout(IDLE_MS);
  result.heapIdleEnd = await metrics();
}
fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
await browser.close();
