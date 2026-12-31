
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
await page.mouse.move(5, 450);
await page.waitForTimeout(1000);
const cdp = await page.context().newCDPSession(page);
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
await browser.startTracing(page, { categories: ["devtools.timeline", "blink", "cc", "disabled-by-default-devtools.timeline"] });
await page.waitForTimeout(4000);
const buf = await browser.stopTracing();
const ev = JSON.parse(buf.toString()).traceEvents;
const main = ev.find((e) => e.ph === "M" && e.name === "thread_name" && e.args?.name === "CrRendererMain");
const counts = {};
const durs = {};
for (const e of ev) {
  if (!main || e.pid !== main.pid || e.tid !== main.tid || e.ph !== "X") continue;
  counts[e.name] = (counts[e.name] || 0) + 1;
  durs[e.name] = (durs[e.name] || 0) + e.dur / 1000;
}
console.log(Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, v]) => k + " x" + v + " " + durs[k].toFixed(1) + "ms").join("\n"));
const names = {};
for (const e of ev) { if (e.ph === "X") names[e.name] = (names[e.name] || 0) + 1; }
console.log("all:", Object.entries(names).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => k + " x" + v).join(", "));
await browser.close();
