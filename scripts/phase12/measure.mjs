import { newSession, WD, sleep } from "./wd.mjs";
import { execSync, spawn } from "node:child_process";
import fs from "node:fs";
const APP = "/workspace/dsw-12pkg-install/usr/bin/devspace-dev-box";
const env = { ...process.env, DISPLAY: ":42", HOME: "/tmp/p12-home" };
const sh = (c) => { try { return execSync(c, { env }).toString().trim(); } catch { return ""; } };
const tree = () => {
  const roots = sh(`pgrep -f '^${APP}'`).split("\n").filter(Boolean);
  const all = new Set(roots);
  const add = (pid) => { for (const c of sh(`pgrep -P ${pid}`).split("\n").filter(Boolean)) if (!all.has(c)) { all.add(c); add(c); } };
  roots.forEach(add);
  let rss = 0; const rows = [];
  for (const pid of all) { const l = sh(`ps -o rss=,comm= -p ${pid}`); if (!l) continue; const [r, ...c] = l.split(/\s+/); rss += Number(r); rows.push(`${c.join(" ")}:${(Number(r)/1024).toFixed(0)}MiB`); }
  return { rssMiB: +(rss / 1024).toFixed(1), rows };
};
const out = {};
// Cold start without driver: time until the main window is mapped, and until it is painted (non-black pixels).
const shot = "/tmp/p12-cold.png";
const t0 = Date.now();
const child = spawn(APP, [], { env, stdio: "ignore", detached: true });
let mapped = null, painted = null;
while (Date.now() - t0 < 30000) {
  if (!mapped && sh(`xwininfo -root -tree | grep '"DevSpace Dev Box"'`)) mapped = Date.now() - t0;
  if (mapped) {
    sh(`ffmpeg -y -loglevel error -f x11grab -video_size 1600x1000 -i :42 -frames:v 1 ${shot}`);
    const stats = sh(`ffmpeg -loglevel info -i ${shot} -vf signalstats -f null - 2>&1 | grep -o 'YAVG:[0-9.]*' | head -1`);
    const y = Number((stats.split(":")[1]) || 16);
    if (y > 20) { painted = Date.now() - t0; break; }
  }
  await sleep(50);
}
out.coldStartMappedMs = mapped; out.coldStartPaintedMs = painted;
await sleep(20000);
out.idleRssMainOnly = tree();
try { process.kill(-child.pid); } catch {}
sh(`pkill -f '^${APP}'`);
await sleep(1500);

// WebDriver session: sign-in state, external windows cold/warm.
const s0 = Date.now();
const wd = new WD(await newSession(APP));
while (Date.now() - s0 < 30000) { const txt = await wd.exec("return document.body ? document.body.innerText : ''").catch(() => ""); if (/Quick Launch|QUICK LAUNCH/i.test(txt)) break; await sleep(100); }
out.webdriverLaunchToDesktopMs = Date.now() - s0;
await sleep(1500);
const main = await wd.handle();
out.signedIn = await wd.exec(`return [...document.querySelectorAll('button')].some(b => /Sign out/.test(b.getAttribute('aria-label')||''))`);
const titles = () => sh(`xwininfo -root -tree | grep -o '"[^"]*DevSpace"' | sort | uniq -c | tr '\n' ' '`);
async function openApp(label, title) {
  await wd.switchTo(main);
  const before = (await wd.handles()).length;
  const t = Date.now();
  await wd.exec(`const b=[...document.querySelectorAll('button')].find(b => (b.getAttribute('aria-label')||'') === arguments[0]); b && b.click();`, [label]);
  let opened = null;
  while (Date.now() - t < 60000) { if (sh(`xwininfo -root -tree | grep '"${title}"'`)) { opened = Date.now() - t; break; } await sleep(50); }
  let content = null;
  for (const h of await wd.handles()) { await wd.switchTo(h); if ((await wd.title()) === title) { const c0 = Date.now(); while (Date.now() - c0 < 30000) { const txt = await wd.exec("return document.body ? document.body.innerText : ''").catch(() => ""); if (txt.length > 40 && !/Open this window from Dev Box/.test(txt)) { content = Date.now() - t; break; } await sleep(150); } out[title + " text"] = (await wd.exec("return document.body.innerText.slice(0,160)")).replace(/\n+/g, " / "); out[title + " passwordInputs"] = await wd.exec("return document.querySelectorAll('input[type=password]').length"); } }
  await wd.switchTo(main);
  return { windowMs: opened, contentMs: content };
}
async function closeApp(title) {
  for (const h of await wd.handles()) { await wd.switchTo(h); if ((await wd.title()) === title) { await wd.exec("window.__TAURI_INTERNALS__ ? 0 : 0"); } }
  await wd.switchTo(main);
  const id = sh(`xwininfo -root -tree | grep '"${title}"' | awk '{print $1}'`);
  if (id) sh(`DISPLAY=:42 wmctrl -ic ${id}`);
  await sleep(1500);
}
out.g3Cold = await openApp("Launch G3 Code", "G3 Code — DevSpace");
out.devsistCold = await openApp("Launch Devsist", "Devsist — DevSpace");
out.windowsOpen = titles();
await sleep(3000);
out.rssWithBothExternalWindows = tree();
fs.writeFileSync("/tmp/p12-measure.json", JSON.stringify(out, null, 2));
await closeApp("G3 Code — DevSpace");
await closeApp("Devsist — DevSpace");
out.windowsAfterClose = titles();
out.g3Warm = await openApp("Launch G3 Code", "G3 Code — DevSpace");
out.devsistWarm = await openApp("Launch Devsist", "Devsist — DevSpace");
out.windowsReopened = titles();
try { await wd.close(); } catch {}
await sleep(1000);
fs.writeFileSync("/tmp/p12-measure.json", JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
