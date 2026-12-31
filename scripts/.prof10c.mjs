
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
await browser.startTracing(page, { categories: ["devtools.timeline", "blink", "cc", "disabled-by-default-devtools.timeline", "disabled-by-default-v8.cpu_profiler"] });
await page.waitForTimeout(4000);
const buf = await browser.stopTracing();
const ev = JSON.parse(buf.toString()).traceEvents;
const forced = ev.filter((e) => e.name === "Blink.ForcedStyleAndLayout.UpdateTime" || e.name?.includes("Forced"));
const stacks = {};
for (const e of forced) {
  const st = e.args?.data?.stackTrace || e.args?.beginData?.stackTrace || [];
  const key = st.slice(0, 5).map((f) => (f.functionName || "?") + "@" + (f.url || "").split("/").pop() + ":" + f.lineNumber).join(" < ") || JSON.stringify(e.args).slice(0, 200);
  stacks[key] = (stacks[key] || 0) + 1;
}
console.log(forced.length, JSON.stringify(forced[0]?.args).slice(0, 300));
console.log(Object.entries(stacks).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => v + " " + k).join("\n"));
// CPU profile
const nodes = new Map();
const self = new Map();
for (const e of ev) if (e.name === "ProfileChunk") {
  const cp = e.args.data.cpuProfile;
  for (const n of cp.nodes || []) nodes.set(n.id, n);
  const samples = cp.samples || [];
  for (const s of samples) self.set(s, (self.get(s) || 0) + 1);
}
const agg = [];
for (const [id, c] of self) { const n = nodes.get(id); if (n) agg.push([c, (n.callFrame.functionName || "?") + " " + (n.callFrame.url || "").split("/").pop() + ":" + n.callFrame.lineNumber]); }
console.log(agg.sort((a, b) => b[0] - a[0]).slice(0, 20).map((x) => x.join(" ")).join("\n"));
await browser.close();
