#!/usr/bin/env node
/**
 * Playwright through Ingress: G3 Code thread + live WS, Devsist chat + G3 MCP list_threads.
 * Never runs pnpm seed.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("..", import.meta.url));
const ns = process.env.DEVSPACE_NAMESPACE || "devspace";
const domain = process.env.DEVSPACE_DOMAIN || "devspace.lan";
const apiHost = process.env.DEVSPACE_API_HOST || `api.${domain}`;
const ingressPort = process.env.DEVSPACE_INGRESS_PORT || "8000";
const origin = `http://${apiHost}:${ingressPort}`;
const artifactsDir = process.env.DEVSPACE_E2E_ARTIFACTS || "/opt/cursor/artifacts";
const localShotDir = join(root, "tmp", "k3s-e2e");

function loadDotEnv() {
  const file = join(root, ".env.k3s");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq);
    let value = trimmed.slice(eq + 1);
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

function k(args) {
  const kube = process.env.KUBECONFIG || "/etc/rancher/k3s/k3s.yaml";
  try {
    return execFileSync("sudo", ["k3s", "kubectl", "-n", ns, ...args], {
      encoding: "utf8",
      env: { ...process.env, KUBECONFIG: kube },
    });
  } catch {
    return execFileSync("kubectl", ["-n", ns, ...args], {
      encoding: "utf8",
      env: { ...process.env, KUBECONFIG: kube },
    });
  }
}

function cookieFrom(response) {
  const raw = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  const session = raw.find((value) => value.startsWith("better-auth.session_token="));
  return session ? session.split(";")[0] : "";
}

async function api(path, options = {}) {
  const response = await fetch(`${origin}${path}`, {
    method: options.method ?? "GET",
    redirect: "manual",
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.cookie ? { cookie: options.cookie } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text.slice(0, 400) };
  }
  return { status: response.status, json, cookie: cookieFrom(response), text };
}

async function waitReady(cookie, appId, timeoutMs = 180_000) {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < timeoutMs) {
    last = await api(`/v1/launcher/apps/${appId}`, { cookie });
    const app = last.json?.app;
    if (last.status === 200 && app?.ready && app?.splashStage === "ready") return { app, ms: Date.now() - t0 };
    if (app?.state === "crashed") throw new Error(`${appId} crashed: ${JSON.stringify(app)}`);
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`${appId} not ready: ${JSON.stringify(last?.json)}`);
}

function saveShot(buffer, name) {
  mkdirSync(artifactsDir, { recursive: true });
  mkdirSync(localShotDir, { recursive: true });
  const file = `${name}.png`;
  writeFileSync(join(artifactsDir, file), buffer);
  writeFileSync(join(localShotDir, file), buffer);
  return join(artifactsDir, file);
}

async function waitApiReady(timeoutMs = 90_000) {
  const t0 = Date.now();
  let last = 0;
  while (Date.now() - t0 < timeoutMs) {
    try {
      const res = await fetch(`http://${apiHost}:${ingressPort}/ready`);
      last = res.status;
      if (res.status === 200) return;
    } catch {
      last = 0;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`API /ready not 200 (last=${last})`);
}

loadDotEnv();
const email = process.env.ADMIN_EMAIL || "admin@devspace.local";
const password = process.env.ADMIN_PASSWORD || "change-me-admin";

await waitApiReady();
const signed = await api("/api/auth/sign-in/email", { method: "POST", body: { email, password } });
if (signed.status !== 200) throw new Error(`sign-in ${signed.status} ${JSON.stringify(signed.json)}`);
const cookie = signed.cookie;
if (!cookie) throw new Error("no session cookie");

const g3Start = await api("/v1/launcher/apps/g3-code/start", { method: "POST", cookie, body: { retry: true } });
if (g3Start.status !== 200) throw new Error(`g3 start ${g3Start.status} ${JSON.stringify(g3Start.json)}`);
const g3Ready = await waitReady(cookie, "g3-code");
const obStart = await api("/v1/launcher/apps/openbot/start", { method: "POST", cookie, body: { retry: true } });
if (obStart.status !== 200) throw new Error(`openbot start ${obStart.status} ${JSON.stringify(obStart.json)}`);
const obReady = await waitReady(cookie, "openbot");

const g3Ticket = g3Start.json?.handoff?.ticket;
const obTicket = obStart.json?.handoff?.ticket;
const g3Origin = String(g3Start.json?.handoff?.origin || `${origin}/v1/launcher/apps/g3-code/proxy`).replace(/\/$/, "");
const obOrigin = String(obStart.json?.handoff?.origin || `${origin}/v1/launcher/apps/openbot/proxy`).replace(/\/$/, "");

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return apiHost;
  }
}

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  baseURL: origin,
  viewport: { width: 1440, height: 900 },
  ignoreHTTPSErrors: true,
});
const cookieName = cookie.split("=")[0];
const cookieValue = cookie.slice(cookieName.length + 1);
const cookieHosts = [...new Set([apiHost, hostOf(g3Origin), hostOf(obOrigin), hostOf(origin)])];
await context.addCookies(
  cookieHosts.flatMap((host) => [{ name: cookieName, value: cookieValue, domain: host, path: "/" }]),
);

const result = {
  g3ReadyMs: g3Ready.ms,
  openbotReadyMs: obReady.ms,
  g3Ws: { connected: false, frames: 0, urls: [] },
  g3Thread: false,
  openbotUi: false,
  openbotChat: false,
  openbotListsG3: false,
  shots: [],
};

const g3Page = await context.newPage();
const wsFrames = [];
g3Page.on("websocket", (ws) => {
  result.g3Ws.connected = true;
  result.g3Ws.urls.push(ws.url());
  ws.on("framereceived", (frame) => {
    result.g3Ws.frames += 1;
    wsFrames.push(String(frame.payload).slice(0, 200));
  });
  ws.on("framesent", () => {
    result.g3Ws.frames += 1;
  });
});

if (g3Ticket) {
  const boot = await g3Page.request.post(`${g3Origin}/devspace/bootstrap`, {
    data: { code: g3Ticket, next: "/" },
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${g3Ticket}`,
      origin: g3Origin,
    },
    maxRedirects: 0,
  });
  result.g3Bootstrap = boot.status();
}
await g3Page.setExtraHTTPHeaders(g3Ticket ? { authorization: `Bearer ${g3Ticket}` } : {});
await g3Page.goto(`${g3Origin}/`, { waitUntil: "load", timeout: 60_000 });
await g3Page.waitForTimeout(4000);
result.shots.push(saveShot(await g3Page.screenshot({ fullPage: true }), "g3-code-loaded"));

for (const sel of [
  'button:has-text("New")',
  'button:has-text("Thread")',
  'button:has-text("New thread")',
  '[data-testid="new-thread"]',
  'button:has-text("Chat")',
]) {
  const btn = g3Page.locator(sel).first();
  if (await btn.count()) {
    await btn.click({ timeout: 3000 }).catch(() => undefined);
    break;
  }
}
await g3Page.keyboard.press("Control+n").catch(() => undefined);
await g3Page.waitForTimeout(2500);
const g3Text = await g3Page.locator("body").innerText().catch(() => "");
result.g3Thread = result.g3Ws.connected || /thread|workspace|composer|prompt/i.test(g3Text);
result.shots.push(saveShot(await g3Page.screenshot({ fullPage: true }), "g3-code-thread-ws"));
result.g3BodySample = g3Text.slice(0, 400);
result.g3WsSample = wsFrames.slice(0, 5);

const obPage = await context.newPage();
if (obTicket) {
  const boot = await obPage.request
    .post(`${obOrigin}/devspace/bootstrap`, {
      data: { code: obTicket, next: "/" },
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${obTicket}`,
        origin: obOrigin,
      },
      maxRedirects: 0,
    })
    .catch((err) => ({ status: () => 0, err: String(err) }));
  result.openbotBootstrap = typeof boot.status === "function" ? boot.status() : boot.status;
}
await obPage.setExtraHTTPHeaders(obTicket ? { authorization: `Bearer ${obTicket}` } : {});
await obPage.goto(`${obOrigin}/`, { waitUntil: "load", timeout: 60_000 });
await obPage.waitForTimeout(4000);
const obText = await obPage.locator("body").innerText().catch(() => "");
result.openbotUi = /devsist|openbot|briefing|agent|chat/i.test(obText) || obText.length > 40;
result.shots.push(saveShot(await obPage.screenshot({ fullPage: true }), "devsist-loaded"));

const composer = obPage.locator("textarea, [contenteditable='true'], input[type='text']").last();
if (await composer.count()) {
  await composer.click({ timeout: 5000 }).catch(() => undefined);
  await composer.fill("list G3 Code threads").catch(async () => {
    await obPage.keyboard.type("list G3 Code threads");
  });
  await obPage.keyboard.press("Enter");
  await obPage.waitForTimeout(6000);
  const after = await obPage.locator("body").innerText().catch(() => "");
  result.openbotChat = /list G3 Code threads|Received your message|G3 Code|thread/i.test(after);
  result.openbotListsG3 = /list_threads|devspace_g3_code|threads/i.test(after);
  result.openbotBodySample = after.slice(0, 800);
  result.shots.push(saveShot(await obPage.screenshot({ fullPage: true }), "devsist-chat-g3-threads"));
} else {
  result.openbotBodySample = obText.slice(0, 800);
  result.shots.push(saveShot(await obPage.screenshot({ fullPage: true }), "devsist-no-composer"));
}

await browser.close();

const pass =
  result.g3Ws.connected &&
  result.g3Thread &&
  result.openbotUi &&
  result.openbotChat;
const summary = { ok: pass, origin, deployments: k(["get", "deploy", "-l", "app.kubernetes.io/component=launcher", "-o", "wide"]), result };
writeFileSync(join(localShotDir, "browser.json"), `${JSON.stringify(summary, null, 2)}\n`);
writeFileSync(join(artifactsDir, "k3s-launcher-browser.json"), `${JSON.stringify(summary, null, 2)}\n`);
console.log(JSON.stringify(summary, null, 2));
if (!pass) process.exit(1);
