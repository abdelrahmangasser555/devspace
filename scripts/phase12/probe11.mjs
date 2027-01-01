import { newSession, WD, sleep } from "./wd.mjs";
import fs from "node:fs";
const wd = new WD(await newSession("/workspace/dsw-12pkg-install/usr/bin/devspace-dev-box"));
await sleep(3500);
const main = await wd.handle();
const open = async (label, expect) => {
  const t0 = Date.now();
  await wd.switchTo(main);
  await wd.exec(`const b=[...document.querySelectorAll('button')].find(b => (b.getAttribute('aria-label')||'') === arguments[0]); b && b.click();`, [label]);
  for (let i = 0; i < 120; i++) { await sleep(250); if ((await wd.handles()).length >= expect) break; }
  return Date.now() - t0;
};
console.log("G3 open ms", await open("Launch G3 Code", 2));
console.log("Devsist open ms", await open("Launch Devsist", 3));
for (const wait of [3000, 8000]) {
  await sleep(wait);
  for (const h of await wd.handles()) {
    await wd.switchTo(h);
    const t = await wd.title();
    if (t === "DevSpace Dev Box") continue;
    console.log(wait, t, await wd.url(), (await wd.exec("return document.body.innerText.slice(0,200)")).replace(/\n+/g, " / "));
  }
}
for (const h of await wd.handles()) {
  await wd.switchTo(h);
  const t = await wd.title();
  if (!/Devsist/.test(t)) continue;
  await wd.exec("location.reload()");
  await sleep(4000);
  console.log("after reload", await wd.url(), (await wd.exec("return document.body.innerText.slice(0,300)")).replace(/\n+/g, " / "));
}
await wd.switchTo(main);
try { await wd.close(); } catch {}
