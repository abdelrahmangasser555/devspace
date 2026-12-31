
import { chromium } from "playwright";
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-gpu"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.addInitScript(() => { sessionStorage.setItem("devspace.boot.played.v1", "1"); localStorage.setItem("devspace-dev-box-api", "http://127.0.0.1:3029"); });
await page.goto("http://127.0.0.1:1439", { waitUntil: "networkidle" });
if (await page.locator('input[type="password"]').count()) {
  await page.getByLabel(/^email$/i).fill("admin@devspace.local");
  await page.locator('input[type="password"]').fill("change-me-admin");
  await page.getByRole("button", { name: /sign in/i }).click();
}
await page.locator(".ds-desktop").waitFor();
const skip = page.getByRole("button", { name: /skip tour/i });
if (await skip.count()) await skip.first().click().catch(() => {});
await page.waitForTimeout(1000);
const cdp = await page.context().newCDPSession(page);
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
async function sample(ms) {
  return page.evaluate(async (dur) => {
    const ts = [];
    await new Promise((resolve) => { function tick(t) { ts.push(t); if (t - ts[0] < dur) requestAnimationFrame(tick); else resolve(); } requestAnimationFrame(tick); });
    const d = []; for (let i = 1; i < ts.length; i++) d.push(ts[i] - ts[i - 1]); d.sort((a, b) => a - b);
    const q = (p) => +d[Math.min(d.length - 1, Math.floor(p * d.length))].toFixed(1);
    return { frames: d.length, median: q(0.5), p95: q(0.95), max: +d[d.length - 1].toFixed(1) };
  }, ms);
}
async function trace(name, fn) {
  await browser.startTracing(page, { categories: ["devtools.timeline", "blink", "cc"] });
  const framesP = sample(3500);
  await fn();
  const frames = await framesP;
  const buf = await browser.stopTracing();
  const ev = JSON.parse(buf.toString()).traceEvents;
  const main = ev.find((e) => e.ph === "M" && e.name === "thread_name" && e.args?.name === "CrRendererMain");
  const tasks = ev.filter((e) => main && e.pid === main.pid && e.tid === main.tid && e.ph === "X" && (e.name === "RunTask")).map((e) => e.dur / 1000);
  const layouts = ev.filter((e) => main && e.pid === main.pid && e.tid === main.tid && e.name === "Layout").length;
  const paints = ev.filter((e) => main && e.pid === main.pid && e.tid === main.tid && e.name === "Paint").length;
  const styleRecalc = ev.filter((e) => main && e.pid === main.pid && e.tid === main.tid && (e.name === "UpdateLayoutTree" || e.name === "RecalculateStyles")).length;
  const busy = tasks.reduce((a, b) => a + b, 0);
  console.log(name, JSON.stringify({ frames, longTasksOver50: tasks.filter((t) => t > 50).map((t) => +t.toFixed(1)), maxTask: +Math.max(0, ...tasks).toFixed(1), layouts, paints, styleRecalc, mainBusyMs: +busy.toFixed(0) }));
}
const widgets = await page.evaluate(() => [...document.querySelectorAll(".ds-widget")].map((e) => { const r = e.getBoundingClientRect(); return { label: e.getAttribute("aria-label"), x: r.x, y: r.y, w: r.width, h: r.height }; }));
console.log("widgets", JSON.stringify(widgets));
await trace("turbine-idle", () => page.waitForTimeout(3400));
const w = widgets[0];
if (w) {
  await trace("widget-drag", async () => {
    const sx = w.x + w.w / 2, sy = w.y + 14;
    await page.mouse.move(sx, sy); await page.mouse.down();
    for (let i = 1; i <= 60; i++) { await page.mouse.move(sx + Math.sin(i / 6) * 150, sy + i * 3); await page.waitForTimeout(40); }
    await page.mouse.up();
  });
  const w2 = await page.evaluate(() => { const e = document.querySelector(".ds-widget"); const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  await trace("widget-resize", async () => {
    const sx = w2.x + w2.w - 4, sy = w2.y + w2.h - 4;
    await page.mouse.move(sx, sy); await page.mouse.down();
    for (let i = 1; i <= 60; i++) { await page.mouse.move(sx + Math.sin(i / 6) * 80, sy + Math.cos(i / 6) * 50); await page.waitForTimeout(40); }
    await page.mouse.up();
  });
}
await page.locator('.ds-dock button[aria-label="Open Explorer"]').click();
await page.waitForTimeout(1200);
await trace("window-mode-cycle", async () => {
  for (let i = 0; i < 6; i++) { await page.keyboard.press("Alt+M"); await page.waitForTimeout(500); }
});
await browser.close();
