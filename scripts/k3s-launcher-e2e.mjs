#!/usr/bin/env node
/**
 * In-cluster G3 Code / Devsist launch against a running `pnpm deploy:k3s up`.
 * Never runs pnpm seed.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const ns = process.env.DEVSPACE_NAMESPACE || "devspace";
const domain = process.env.DEVSPACE_DOMAIN || "devspace.lan";
const apiHost = process.env.DEVSPACE_API_HOST || `api.${domain}`;
const ingressPort = process.env.DEVSPACE_INGRESS_PORT || "8000";
const email = process.env.ADMIN_EMAIL || "admin@devspace.local";
const password = process.env.ADMIN_PASSWORD || "change-me-admin";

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

function k(args, opts = {}) {
  const kube = process.env.KUBECONFIG || "/etc/rancher/k3s/k3s.yaml";
  try {
    return execFileSync("sudo", ["k3s", "kubectl", "-n", ns, ...args], {
      encoding: "utf8",
      env: { ...process.env, KUBECONFIG: kube },
      ...opts,
    });
  } catch {
    return execFileSync("kubectl", ["-n", ns, ...args], {
      encoding: "utf8",
      env: { ...process.env, KUBECONFIG: kube },
      ...opts,
    });
  }
}

function cookieFrom(response) {
  const raw = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  const session = raw.find((value) => value.startsWith("better-auth.session_token="));
  return session ? session.split(";")[0] : "";
}

async function api(path, options = {}) {
  const url = `http://${apiHost}:${ingressPort}${path}`;
  const response = await fetch(url, {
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

function deployments() {
  return k(["get", "deploy", "-l", "app.kubernetes.io/component=launcher", "-o", "wide"]);
}

function imageSizes() {
  const names = [
    "ghcr.io/abdelrahmangasser555/t3code:devspace",
    "ghcr.io/abdelrahmangasser555/openbot:devspace",
  ];
  const out = {};
  for (const name of names) {
    try {
      out[name] = execFileSync("docker", ["image", "inspect", name, "--format", "{{.Size}}"], {
        encoding: "utf8",
      }).trim();
    } catch {
      try {
        out[name] = execFileSync(
          "sudo",
          ["k3s", "ctr", "images", "ls", "name==" + name],
          { encoding: "utf8" },
        ).trim();
      } catch (err) {
        out[name] = String(err.message);
      }
    }
  }
  return out;
}

function replicaOf(name) {
  const raw = k(["get", "deploy", name, "-o", "jsonpath={.spec.replicas}"]).trim();
  return Number(raw || "0");
}

function rssOf(appLabel) {
  try {
    const top = k(["top", "pod", "-l", `devspace.io/app=${appLabel}`, "--no-headers"]);
    if (top.trim()) return top;
  } catch {
    // metrics-server may not have scraped yet
  }
  try {
    const pods = k(["get", "pods", "-l", `devspace.io/app=${appLabel}`, "-o", "json"]).trim();
    const parsed = JSON.parse(pods);
    const lines = [];
    for (const pod of parsed.items ?? []) {
      const uid = pod.metadata?.uid;
      const name = pod.metadata?.name;
      const cid = String(pod.status?.containerStatuses?.[0]?.containerID ?? "").replace("containerd://", "");
      let mem = "";
      try {
        mem = execFileSync("bash", ["-lc", `sudo k3s crictl stats --no-trunc 2>/dev/null | awk '/${cid.slice(0, 13)}/ {print $4}'`], {
          encoding: "utf8",
        }).trim();
      } catch {
        mem = "";
      }
      let cgroup = "";
      if (uid) {
        try {
          cgroup = execFileSync(
            "bash",
            ["-lc", `sudo cat /sys/fs/cgroup/kubepods/burstable/pod${uid}/memory.current 2>/dev/null`],
            { encoding: "utf8" },
          ).trim();
        } catch {
          cgroup = "";
        }
      }
      lines.push(`${name} crictl=${mem || "n/a"} cgroup_bytes=${cgroup || "n/a"}`);
    }
    return lines.join("\n") || "(no running pods)";
  } catch (err) {
    return String(err.stderr || err.message);
  }
}

async function signIn(timeoutMs = 60_000) {
  const t0 = Date.now();
  let last = { status: 0, json: null, cookie: "" };
  while (Date.now() - t0 < timeoutMs) {
    last = await api("/api/auth/sign-in/email", {
      method: "POST",
      body: { email: process.env.ADMIN_EMAIL || email, password: process.env.ADMIN_PASSWORD || password },
    });
    if (last.status === 200 && last.cookie) return last.cookie;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`sign-in failed ${last.status} cookie=${Boolean(last.cookie)} ${JSON.stringify(last.json)}`);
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
  throw new Error(`API /ready not 200 after ${timeoutMs}ms (last=${last})`);
}

async function waitReady(cookie, appId, timeoutMs = 180_000) {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < timeoutMs) {
    last = await api(`/v1/launcher/apps/${appId}`, { cookie });
    const app = last.json?.app;
    if (last.status === 200 && app?.ready && app?.splashStage === "ready") return { app, ms: Date.now() - t0 };
    if (app?.state === "crashed") throw new Error(`${appId} crashed: ${JSON.stringify(app)}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`${appId} not ready in ${timeoutMs}ms: ${JSON.stringify(last?.json)}`);
}

await waitApiReady();
loadDotEnv();
const cookie = await signIn();

const results = { imageSizes: imageSizes() };
for (const appId of ["g3-code", "openbot"]) {
  await api(`/v1/launcher/apps/${appId}/stop`, { method: "POST", cookie, body: {} });
}
await new Promise((r) => setTimeout(r, 4000));
for (const appId of ["g3-code", "openbot"]) {
  const t0 = Date.now();
  const started = await api(`/v1/launcher/apps/${appId}/start`, { method: "POST", cookie, body: { retry: true } });
  if (started.status !== 200) {
    throw new Error(`start ${appId} ${started.status} ${JSON.stringify(started.json)}`);
  }
  const ready = await waitReady(cookie, appId);
  const health = await api(`/v1/launcher/apps/${appId}/proxy/health`, { cookie });
  results[appId] = {
    coldMs: Date.now() - t0,
    readyMs: ready.ms,
    state: ready.app.state,
    splashStage: ready.app.splashStage,
    origin: ready.app.origin,
    health: health.status,
    rss: rssOf(appId),
  };
  console.log(`=== ${appId} cold ${results[appId].coldMs}ms ready=${results[appId].readyMs} health=${health.status} ===`);
}

console.log("=== deployments after cold ready ===");
console.log(deployments());
console.log("=== pods ===");
console.log(k(["get", "pods", "-l", "app.kubernetes.io/component=launcher", "-o", "wide"]));
console.log("=== image sizes ===");
console.log(JSON.stringify(results.imageSizes, null, 2));
console.log("=== RSS g3-code ===");
console.log(results["g3-code"].rss);
console.log("=== RSS openbot ===");
console.log(results.openbot.rss);

for (const appId of ["g3-code", "openbot"]) {
  await api(`/v1/launcher/apps/${appId}/stop`, { method: "POST", cookie, body: {} });
}
await new Promise((r) => setTimeout(r, 2000));
for (const appId of ["g3-code", "openbot"]) {
  const t0 = Date.now();
  const started = await api(`/v1/launcher/apps/${appId}/start`, { method: "POST", cookie, body: { retry: true } });
  if (started.status !== 200) throw new Error(`warm start ${appId} ${started.status} ${JSON.stringify(started.json)}`);
  await waitReady(cookie, appId);
  results[appId].warmMs = Date.now() - t0;
  console.log(`=== ${appId} warm ${results[appId].warmMs}ms ===`);
}

k(["rollout", "restart", "deploy/devspace-api"]);
k(["rollout", "status", "deploy/devspace-api", "--timeout=180s"]);
await waitApiReady(120_000);
await new Promise((r) => setTimeout(r, 2000));
const cookieAfter = await signIn();
for (const appId of ["g3-code", "openbot"]) {
  const status = await api(`/v1/launcher/apps/${appId}`, { cookie: cookieAfter });
  results[`${appId}-reconcile`] = {
    state: status.json?.app?.state,
    ready: status.json?.app?.ready,
    splashStage: status.json?.app?.splashStage,
  };
  if (status.json?.app?.state !== "ready") {
    throw new Error(`reconcile did not adopt ${appId}: ${JSON.stringify(status.json)}`);
  }
}

k(["set", "env", "deploy/devspace-api", "LAUNCHER_IDLE_MS=8000"]);
k(["rollout", "status", "deploy/devspace-api", "--timeout=120s"]);
await waitApiReady();
await new Promise((r) => setTimeout(r, 2000));
const cookie2 = await signIn();
for (const appId of ["g3-code", "openbot"]) {
  const started = await api(`/v1/launcher/apps/${appId}/start`, { method: "POST", cookie: cookie2, body: { retry: true } });
  if (started.status !== 200) throw new Error(`restart ${appId} ${started.status} ${JSON.stringify(started.json)}`);
  await waitReady(cookie2, appId);
}

console.log("waiting for idle stop (no touch)…");
await new Promise((r) => setTimeout(r, 14_000));

for (const appId of ["g3-code", "openbot"]) {
  const status = await api(`/v1/launcher/apps/${appId}`, { cookie: cookie2 });
  const namePrefix = appId === "g3-code" ? "ds-g3-" : "ds-ob-";
  const names = k(["get", "deploy", "-l", `devspace.io/app=${appId}`, "-o", "jsonpath={.items[*].metadata.name}"])
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const replicas = names.map((name) => `${name}=${replicaOf(name)}`);
  results[`${appId}-idle`] = {
    state: status.json?.app?.state,
    replicas,
    namePrefix,
  };
  console.log(`${appId} after idle: state=${status.json?.app?.state} replicas=${replicas.join(",")}`);
}

k(["set", "env", "deploy/devspace-api", "LAUNCHER_IDLE_MS-"]);
k(["rollout", "status", "deploy/devspace-api", "--timeout=120s"]);
await waitApiReady();
console.log(JSON.stringify({ ok: true, results }, null, 2));
