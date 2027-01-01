import { newSession, WD, sleep } from "./wd.mjs";
import { execSync, spawn } from "node:child_process";
const APP = "/workspace/dsw-12pkg-install/usr/bin/devspace-dev-box";
const OUT = "/workspace/devspace-intensive-media/phase12/packaged";
const env = { ...process.env, DISPLAY: ":42", HOME: "/tmp/p12-home" };
const sh = (c) => { try { return execSync(c, { env }).toString().trim(); } catch (e) { return ""; } };
const snap = (n) => sh(`ffmpeg -y -loglevel error -f x11grab -video_size 1600x1000 -i :42 -frames:v 1 ${OUT}/${n}.png`);
const rec = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "x11grab", "-framerate", "15", "-video_size", "1600x1000", "-i", ":42", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", `${OUT}/packaged-e2e.mp4`], { env });
await sleep(1500);
const t0 = Date.now();
const wd = new WD(await newSession(APP));
while (Date.now() - t0 < 30000) { const txt = await wd.exec("return document.body ? document.body.innerText : ''").catch(() => ""); if (/QUICK LAUNCH/i.test(txt)) break; await sleep(100); }
console.log("desktop after", Date.now() - t0, "ms; signed in:", await wd.exec(`return [...document.querySelectorAll('button')].some(b => /Sign out/.test(b.getAttribute('aria-label')||''))`));
await sleep(1500);
snap("02-signed-in-desktop");
const main = await wd.handle();
const click = async (label) => { await wd.switchTo(main); await wd.exec(`const b=[...document.querySelectorAll('button')].find(b => (b.getAttribute('aria-label')||'') === arguments[0]); b && b.click();`, [label]); };
await click("Launch G3 Code"); await sleep(6000); snap("03-g3-code-window");
await click("Launch Devsist"); await sleep(5000); snap("04-g3-and-devsist-windows");
// focus Devsist and raise it
const dv = sh(`xwininfo -root -tree | grep '"Devsist — DevSpace"' | awk '{print $1}'`); if (dv) sh(`wmctrl -ia ${dv}`);
await sleep(1500); snap("05-devsist-window-focused");
for (const h of await wd.handles()) { await wd.switchTo(h); console.log("window:", await wd.title(), "|", await wd.url()); }
await wd.switchTo(main);
// single instance + deep link
const before = sh(`xwininfo -root -tree | grep -c '"DevSpace Dev Box"'`);
sh(`${APP} 'devspace://open/g3-code'`); await sleep(3000);
console.log("main windows before/after second launch:", before, sh(`xwininfo -root -tree | grep -c '"DevSpace Dev Box"'`), "| devspace processes:", sh(`pgrep -f '^${APP}' | wc -l`));
snap("06-second-launch-single-instance");
// move main window, close, reopen
await wd.setRect({ x: 60, y: 40, width: 1180, height: 760 }); await sleep(1000);
console.log("bounds before close", JSON.stringify(await wd.rect()));
snap("07-main-window-moved");
try { await wd.close(); } catch {}
await sleep(2000);
const wd2 = new WD(await newSession(APP)); await sleep(4000);
console.log("bounds after reopen", JSON.stringify(await wd2.rect()));
snap("08-main-window-bounds-restored");
await sleep(1500);
try { await wd2.close(); } catch {}
await sleep(1000);
rec.kill("SIGINT");
await new Promise((r) => rec.on("exit", r));
console.log("done");
