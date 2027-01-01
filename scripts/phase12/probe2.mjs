import { newSession, WD, sleep } from "./wd.mjs";
const wd = new WD(await newSession("/workspace/dsw-12pkg-install/usr/bin/devspace-dev-box"));
await sleep(3000);
console.log(await wd.exec(`return [...document.querySelectorAll('button,[role=button]')].map(b => (b.getAttribute('aria-label')||b.title||b.innerText||'').trim().replace(/\\s+/g,' ')).filter(Boolean).join(' | ')`));
console.log("api text:", await wd.exec(`return [...document.querySelectorAll('*')].filter(e=>e.children.length===0 && /127\\.0\\.0\\.1|localhost/.test(e.textContent)).map(e=>e.textContent).join(' , ')`));
try { await wd.close(); } catch {}
