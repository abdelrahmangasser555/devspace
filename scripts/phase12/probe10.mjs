import { newSession, WD, sleep } from "./wd.mjs";
const wd = new WD(await newSession("/workspace/dsw-12pkg-install/usr/bin/devspace-dev-box"));
await sleep(3500);
const main = await wd.handle();
console.log("handles", await wd.handles());
console.log(await wd.exec(`return [...document.querySelectorAll('button')].map(b => (b.getAttribute('aria-label')||'')).filter(t => /Devsist|G3/.test(t)).join(' | ')`));
const t0 = Date.now();
console.log(await wd.exec(`const b=[...document.querySelectorAll('button')].find(b => (b.getAttribute('aria-label')||'') === 'Launch Devsist'); if(!b) return 'missing'; b.click(); return 'clicked';`));
for (let i = 0; i < 80; i++) { await sleep(250); if ((await wd.handles()).length > 2) break; }
console.log("handles after", (await wd.handles()).length, Date.now() - t0, "ms");
await sleep(4000);
for (const h of await wd.handles()) {
  await wd.switchTo(h);
  console.log("---", await wd.title(), "|", await wd.url(), "| pw:", await wd.exec("return document.querySelectorAll('input[type=password]').length"));
  console.log((await wd.exec("return document.body ? document.body.innerText.slice(0, 300) : ''")).replace(/\n+/g, " / "));
}
await wd.switchTo(main);
try { await wd.close(); } catch {}
