import { newSession, WD, sleep } from "./wd.mjs";
const wd = new WD(await newSession("/workspace/dsw-12pkg-install/usr/bin/devspace-dev-box"));
await sleep(3000);
const click = (label) => wd.exec(`const b=[...document.querySelectorAll('button')].find(b => (b.getAttribute('aria-label')||b.innerText||'').trim().startsWith(arguments[0])); if(!b) return 'missing'; b.click(); return 'clicked';`, [label]);
console.log(await click("Skip tour"));
await sleep(500);
console.log(await click("Sign out"));
await sleep(2500);
console.log(await wd.exec("return document.body.innerText.slice(0, 500)"));
console.log(await wd.exec(`return [...document.querySelectorAll('input,button')].map(b => b.tagName + ':' + (b.getAttribute('aria-label')||b.getAttribute('name')||b.type||'') + ':' + (b.value && b.type!=='password' ? b.value : '') + ':' + (b.innerText||'').trim()).join(' | ')`));
try { await wd.close(); } catch {}
