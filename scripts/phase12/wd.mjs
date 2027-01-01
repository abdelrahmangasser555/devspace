// Minimal W3C WebDriver client for tauri-driver.
const BASE = process.env.WD_URL || "http://127.0.0.1:4444";
async function req(method, path, body) {
  const res = await fetch(BASE + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.value?.error) throw new Error(`${method} ${path}: ${JSON.stringify(json.value ?? json).slice(0, 400)}`);
  return json.value;
}
export async function newSession(app) {
  const v = await req("POST", "/session", { capabilities: { alwaysMatch: { "tauri:options": { application: app } } } });
  return v.sessionId;
}
export class WD {
  constructor(id) { this.id = id; }
  call(m, p, b) { return req(m, `/session/${this.id}${p}`, b); }
  handles() { return this.call("GET", "/window/handles"); }
  handle() { return this.call("GET", "/window"); }
  switchTo(h) { return this.call("POST", "/window", { handle: h }); }
  title() { return this.call("GET", "/title"); }
  url() { return this.call("GET", "/url"); }
  rect() { return this.call("GET", "/window/rect"); }
  setRect(r) { return this.call("POST", "/window/rect", r); }
  exec(script, args = []) { return this.call("POST", "/execute/sync", { script, args }); }
  execAsync(script, args = []) { return this.call("POST", "/execute/async", { script, args }); }
  screenshot() { return this.call("GET", "/screenshot"); }
  async find(css) { const v = await this.call("POST", "/element", { using: "css selector", value: css }); return Object.values(v)[0]; }
  clickEl(el) { return this.call("POST", `/element/${el}/click`, {}); }
  close() { return req("DELETE", `/session/${this.id}`); }
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
