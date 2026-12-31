// Phase 10 final smoothness profile: 4x CPU throttle, rAF frame deltas + long tasks + Chrome trace.
import { chromium } from "playwright";
import fs from "node:fs";
const DEVBOX_URL = process.env.DEVBOX_URL ?? "http://127.0.0.1:1439";
const API_URL = process.env.DEVSPACE_API_URL ?? "http://127.0.0.1:3029";
const OUT = process.argv[2] ?? "/tmp/phase10-final-perf.json";
const browser = await chromium.launch({ headless: true, args: ["--disable-gpu", "--no-sandbox", "--disable-dev-shm-usage"] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
await page.addInitScript((url) => {
  sessionStorage.setItem("devspace.boot.played.v1", "1");
  localStorage.setItem("devspace-dev-box-api", url);
  window.__long = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push({ start: e.startTime, dur: e.duration }); }).observe({ type: "longtask", buffered: true }); } catch {}
}, API_URL);
const cdp = await ctx.newCDPSession(page);
await page.goto(DEVBOX_URL, { waitUntil: "networkidle", timeout: 60000 });
await page.waitForTimeout(2500);
if (await page.locator('input[type="password"]').count()) {
  await page.getByLabel(/^email$/i).fill("admin@devspace.local");
  await page.locator('input[type="password"]').fill("change-me-admin");
  await page.getByRole("button", { name: /sign in/i }).click();
}
await page.locator(".ds-desktop").waitFor({ state: "visible", timeout: 30000 });
await page.mouse.move(5, 450);
await page.waitForTimeout(1500);
const now = () => page.evaluate(() => performance.now());
function startFrames() {
  return page.evaluate(() => {
    window.__ts = [];
    window.__stop = false;
    const tick = (t) => { window.__ts.push(t); if (!window.__stop) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
}
async function stopFrames() {
  const ts = await page.evaluate(() => { window.__stop = true; return window.__ts; });
  const d = [];
  for (let i = 1; i < ts.length; i++) d.push(ts[i] - ts[i - 1]);
  d.sort((a, b) => a - b);
  const q = (p) => (d.length ? +d[Math.min(d.length - 1, Math.floor(p * d.length))].toFixed(2) : 0);
  return { frames: d.length, median: q(0.5), p95: q(0.95), max: +(d[d.length - 1] ?? 0).toFixed(2), over33: d.filter((x) => x > 33.4).length };
}
async function scenario(name, action) {
  await browser.startTracing(page, { categories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "blink", "cc"] });
  const t0 = await now();
  await startFrames();
  await action();
  const frames = await stopFrames();
  const buf = await browser.stopTracing();
  const trace = JSON.parse(buf.toString());
  const events = trace.traceEvents ?? trace;
  const mainMeta = events.find((e) => e.ph === "M" && e.name === "thread_name" && e.args?.name === "CrRendererMain");
  const long = [];
  let layouts = 0, paints = 0;
  for (const e of events) {
    if (mainMeta && (e.pid !== mainMeta.pid || e.tid !== mainMeta.tid)) continue;
    if (e.ph === "X" && typeof e.dur === "number" && (e.name === "RunTask" || e.name === "ThreadControllerImpl::RunTask") && e.dur > 50000) long.push(+(e.dur / 1000).toFixed(1));
    if (e.name === "Layout") layouts++;
    if (e.name === "Paint") paints++;
  }
  const po = await page.evaluate((t) => window.__long.filter((e) => e.start >= t).map((e) => +e.dur.toFixed(1)), t0);
  const r = { scenario: name, frames, traceLongTasksOver50ms: long, perfObserverLongTasks: po, layouts, paints };
  console.log(JSON.stringify(r));
  return r;
}
const result = { throttle: 4, scenarios: [] };
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
result.scenarios.push(await scenario("turbine-idle-desktop", () => page.waitForTimeout(5000)));
// widget drag
const w = page.locator(".ds-widget").first();
if (await w.count()) {
  result.scenarios.push(await scenario("widget-drag", async () => {
    for (let round = 0; round < 3; round++) {
      const wb = await w.boundingBox();
      const dir = round % 2 ? -1 : 1;
      await page.mouse.move(wb.x + wb.width / 2, wb.y + 14);
      await page.mouse.down();
      for (let i = 1; i <= 30; i++) { await page.mouse.move(wb.x + wb.width / 2 + dir * i * 4, wb.y + 14 + dir * i * 2); await page.waitForTimeout(16); }
      await page.mouse.up();
      await page.waitForTimeout(400);
    }
  }));
  const handle = page.locator(".ds-widget-resize").first();
  if (await handle.count()) {
    result.scenarios.push(await scenario("widget-resize", async () => {
      for (let round = 0; round < 3; round++) {
        const hb = await handle.boundingBox();
        const dir = round % 2 ? -1 : 1;
        await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
        await page.mouse.down();
        for (let i = 1; i <= 30; i++) { await page.mouse.move(hb.x + hb.width / 2 + dir * i * 3, hb.y + hb.height / 2 + dir * i * 2); await page.waitForTimeout(16); }
        await page.mouse.up();
        await page.waitForTimeout(400);
      }
    }));
  }
}
for (const app of ["Explorer", "Skills", "Data"]) {
  await page.locator(`.ds-dock button[aria-label="Open ${app}"]`).click();
  await page.waitForTimeout(1500);
  result.scenarios.push(await scenario(`turbine-idle-with-${app}-open`, () => page.waitForTimeout(4000)));
  result.scenarios.push(await scenario(`window-mode-cycle-${app}`, async () => {
    for (let i = 0; i < 6; i++) { await page.keyboard.press("Alt+M"); await page.waitForTimeout(600); }
  }));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(800);
}
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
// hidden + reduced motion
const anims = () => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length);
result.runningVisible = await anims();
const cdp2 = cdp;
await cdp2.send("Emulation.setPageScaleFactor").catch(() => {});
await page.emulateMedia({ reducedMotion: "reduce" });
await page.waitForTimeout(800);
result.runningReducedMotion = await anims();
await page.emulateMedia({ reducedMotion: "no-preference" });
await page.waitForTimeout(500);
result.runningAfterReducedMotionOff = await anims();
// keyframes properties
result.keyframeProps = await page.evaluate(() => {
  const out = {};
  for (const sheet of document.styleSheets) {
    let rules; try { rules = sheet.cssRules; } catch { continue; }
    for (const r of rules) if (r.type === CSSRule.KEYFRAMES_RULE) {
      const props = new Set();
      for (const k of r.cssRules) for (const p of k.style) props.add(p);
      out[r.name] = [...props];
    }
  }
  return out;
});
fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ runningVisible: result.runningVisible, runningReducedMotion: result.runningReducedMotion, runningAfter: result.runningAfterReducedMotionOff }));
await browser.close();
