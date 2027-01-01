import { newSession, WD, sleep } from "./wd.mjs";
const t0 = Date.now();
const id = await newSession("/workspace/dsw-12pkg-install/usr/bin/devspace-dev-box");
const wd = new WD(id);
console.log("session", id, Date.now() - t0, "ms");
await sleep(3000);
console.log(await wd.handles(), await wd.title(), await wd.url(), JSON.stringify(await wd.rect()));
console.log(await wd.exec("return document.body.innerText.slice(0, 600)"));
try { await wd.close(); } catch {}
