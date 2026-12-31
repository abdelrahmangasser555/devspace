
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
await page.waitForTimeout(1500);
const list = () => page.evaluate(() => document.getAnimations().map((a) => (a.animationName || a.constructor.name) + ":" + a.playState + ":" + (a.effect?.target?.className?.baseVal ?? a.effect?.target?.className ?? "")));
console.log("visible", JSON.stringify(await list()));
const cdp = await page.context().newCDPSession(page);
// simulate hidden
await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); document.dispatchEvent(new Event("visibilitychange")); });
await page.waitForTimeout(800);
console.log("hidden", JSON.stringify(await list()));
console.log("paused attr", await page.evaluate(() => document.querySelector(".ds-backdrop")?.getAttribute("data-paused")));
await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => false }); Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" }); document.dispatchEvent(new Event("visibilitychange")); });
await page.emulateMedia({ reducedMotion: "reduce" });
await page.waitForTimeout(800);
console.log("reduced", JSON.stringify(await list()));
await browser.close();
