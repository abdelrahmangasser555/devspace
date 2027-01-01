import { newSession, WD, sleep } from "./wd.mjs";
import { execSync } from "node:child_process";
const sh = (c) => execSync(c, { env: { ...process.env, DISPLAY: ":42" } }).toString().trim();
const wd = new WD(await newSession("/workspace/dsw-12pkg-install/usr/bin/devspace-dev-box"));
await sleep(3500);
console.log("initial rect", JSON.stringify(await wd.rect()));
await wd.setRect({ x: 140, y: 90, width: 1240, height: 800 });
await sleep(1200);
console.log("moved rect", JSON.stringify(await wd.rect()));
console.log("xwininfo", sh(`xwininfo -root -tree | grep '"DevSpace Dev Box"'`));
try { await wd.close(); } catch {}
await sleep(1500);
const wd2 = new WD(await newSession("/workspace/dsw-12pkg-install/usr/bin/devspace-dev-box"));
await sleep(3500);
console.log("reopened rect", JSON.stringify(await wd2.rect()));
try { await wd2.close(); } catch {}
