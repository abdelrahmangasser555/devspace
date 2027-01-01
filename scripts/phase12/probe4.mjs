import { newSession, WD, sleep } from "./wd.mjs";
const wd = new WD(await newSession("/workspace/dsw-12pkg-install/usr/bin/devspace-dev-box"));
await sleep(3000);
const setVal = (sel, val) => wd.exec(`const el=document.querySelector(arguments[0]); const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; s.call(el, arguments[1]); el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true})); el.dispatchEvent(new Event('blur',{bubbles:true})); return el.value;`, [sel, val]);
console.log("api", await setVal('input[aria-label="API address"], input[name="api"]', "http://127.0.0.1:3039"));
await sleep(800);
console.log("email", await setVal('input:not([type=password]):not([aria-label="API address"])', "admin@devspace.local"));
console.log("pw", await setVal('input[type="password"]', "change-me-admin") ? "set" : "");
await wd.exec(`document.querySelector('button[type="submit"]').click()`);
await sleep(5000);
console.log(await wd.exec(`return [...document.querySelectorAll('button')].map(b => (b.getAttribute('aria-label')||b.innerText||'').trim()).filter(Boolean).slice(0,12).join(' | ')`));
console.log((await wd.exec("return document.body.innerText")).slice(0, 300));
try { await wd.close(); } catch {}
