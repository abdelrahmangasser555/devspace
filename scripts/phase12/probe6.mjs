import { newSession, WD, sleep } from "./wd.mjs";
const wd = new WD(await newSession("/workspace/dsw-12pkg-install/usr/bin/devspace-dev-box"));
await sleep(3000);
console.log(await wd.exec(`return [...document.querySelectorAll('button')].map(b => (b.getAttribute('aria-label')||b.innerText||'').trim()).filter(t => /G3|Devsist|window/i.test(t)).join(' | ')`));
console.log(await wd.exec(`return window.__TAURI_INTERNALS__ ? 'tauri' : 'no tauri'`));
const t0 = Date.now();
console.log(await wd.exec(`const b=[...document.querySelectorAll('button')].find(b => (b.innerText||'').trim() === 'Open G3 Code window'); if(!b) return 'missing'; b.click(); return 'clicked';`));
for (let i = 0; i < 60; i++) { await sleep(500); const hs = await wd.handles(); if (hs.length > 1) { console.log('new window after', Date.now()-t0); break; } }
console.log('handles', (await wd.handles()).length);
console.log((await wd.exec("return document.body.innerText")).split('\n').filter(l => /G3|stop|error|fail|install|window/i.test(l)).slice(0, 15).join(' / '));
try { await wd.close(); } catch {}
