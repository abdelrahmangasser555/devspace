import { newSession, WD, sleep } from "./wd.mjs";
const wd = new WD(await newSession("/workspace/dsw-12pkg-install/usr/bin/devspace-dev-box"));
await sleep(3500);
const inv = (cmd, args) => wd.execAsync(`const cb = arguments[arguments.length-1]; window.__TAURI_INTERNALS__.invoke(arguments[0], arguments[1]).then(v => cb(JSON.stringify(v)), e => cb('ERR ' + JSON.stringify(e)));`, [cmd, args ?? {}]);
console.log("api base", await inv("get_api_base"));
for (const p of ["/v1/launcher/apps", "/v1/me"]) console.log(p, String(await inv("api_request", { path: p, method: "GET", body: null })).slice(0, 900));
try { await wd.close(); } catch {}
