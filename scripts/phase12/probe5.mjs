import { newSession, WD, sleep } from "./wd.mjs";
import fs from "node:fs";
const wd = new WD(await newSession("/workspace/dsw-12pkg-install/usr/bin/devspace-dev-box"));
await sleep(3000);
const main = await wd.handle();
console.log("before", await wd.handles());
for (const app of ["G3 Code", "Devsist"]) {
  const t0 = Date.now();
  console.log(app, await wd.exec(`const b=[...document.querySelectorAll('.ds-dock button')].find(b => (b.getAttribute('aria-label')||'') === 'Launch ' + arguments[0]); if(!b) return 'missing'; b.click(); return 'clicked';`, [app]));
  let hs = [];
  for (let i = 0; i < 120; i++) { await sleep(250); hs = await wd.handles(); if (hs.length > (app === "G3 Code" ? 1 : 2)) break; }
  console.log(app, "handles", hs.length, "after", Date.now() - t0, "ms");
  await sleep(4000);
}
for (const h of await wd.handles()) {
  await wd.switchTo(h);
  const txt = await wd.exec("return document.body ? document.body.innerText.slice(0, 400) : ''").catch(e => "ERR " + e.message);
  const pw = await wd.exec("return document.querySelectorAll('input[type=password]').length").catch(() => -1);
  console.log("---", h, "|", await wd.title(), "|", await wd.url(), "| password inputs:", pw, "|", JSON.stringify(await wd.rect()));
  console.log(txt.replace(/\n+/g, " / "));
  const shot = await wd.screenshot();
  fs.writeFileSync(`/tmp/p12-wd-${(await wd.title()).replace(/[^a-z0-9]/gi, "_")}.png`, Buffer.from(shot, "base64"));
}
await wd.switchTo(main);
try { await wd.close(); } catch {}
