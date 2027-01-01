import { newSession, WD, sleep } from "./wd.mjs";
const wd = new WD(await newSession("/workspace/dsw-12pkg-install/usr/bin/devspace-dev-box"));
await sleep(3500);
const inv = (cmd, args) => wd.execAsync(`const cb = arguments[arguments.length-1]; window.__TAURI_INTERNALS__.invoke(arguments[0], arguments[1]).then(v => cb(JSON.stringify(v)), e => cb('ERR ' + JSON.stringify(e)));`, [cmd, args ?? {}]);
console.log(await wd.exec(`return [...document.querySelectorAll('input')].map(i => i.type + ':' + (i.getAttribute('aria-label')||i.name||'') + ':' + (i.type==='password'?'':i.value)).join(' | ') + ' || ' + document.body.innerText.slice(0,80).replace(/\\n/g,' ')`));
console.log("set", await inv("set_api_base", { url: "http://127.0.0.1:3039" }));
console.log("api base", await inv("get_api_base"));
console.log("/v1/me", String(await inv("api_request", { path: "/v1/me", method: "GET", body: null })).slice(0, 200));
try { await wd.close(); } catch {}
