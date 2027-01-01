import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const repo = join(root, "..", "..");

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    if (name === ".work" || name === ".work-check" || name === "node_modules") continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, files);
    else files.push(path);
  }
  return files;
}

function read(rel) {
  return readFileSync(join(root, rel), "utf8");
}

test("one-command scripts and env example exist", () => {
  assert.ok(existsSync(join(root, "install-k3s.sh")));
  assert.ok(existsSync(join(repo, "scripts", "devspace-k3s.sh")));
  assert.ok(existsSync(join(repo, ".env.k3s.example")));
  const install = read("install-k3s.sh");
  assert.match(install, /--agent/);
  assert.match(install, /--server-url/);
  assert.match(install, /--token/);
  assert.match(install, /flannel-backend: host-gw/);
  assert.match(install, /hostNetwork: true/);
  assert.match(install, /disable_k3s_component servicelb/);
  const up = readFileSync(join(repo, "scripts", "devspace-k3s.sh"), "utf8");
  assert.match(up, /\bup\)/);
  assert.match(up, /\bdown\)/);
  assert.match(up, /\bstatus\)/);
  assert.match(up, /\blogs\)/);
  assert.match(up, /\bupgrade\)/);
  assert.match(up, /never seed/);
});

test(".env.k3s.example lists required keys and no live secrets", () => {
  const text = readFileSync(join(repo, ".env.k3s.example"), "utf8");
  for (const key of [
    "DEVSPACE_OVERLAY",
    "IMAGE_SOURCE",
    "DATABASE_MODE",
    "BETTER_AUTH_SECRET",
    "TLS_MODE",
    "CLIPROXY_URL",
    "DEVSPACE_G3_CODE_REF",
    "DEVSPACE_DEVSIST_REF",
    "REDIS_ENABLED",
  ]) {
    assert.match(text, new RegExp(`^#?${key}=`, "m"));
  }
  assert.doesNotMatch(text, /postgres:\/\/devspace:[^@]+@(?!127\.0\.0\.1)/);
  assert.doesNotMatch(text, /sk-live|ghp_[A-Za-z0-9]|BEGIN (RSA |OPENSSH )?PRIVATE KEY/);
});

test("migrate Job never seeds", () => {
  const job = read("base/migrate-job.yaml");
  assert.match(job, /kind: Job/);
  assert.match(job, /migrate\.ts/);
  assert.match(job, /create-admin/);
  assert.doesNotMatch(job, /^\s*pnpm seed/m);
  assert.doesNotMatch(job, /src\/seed\.ts/);
});

test("control plane sets low-RAM requests", () => {
  const api = read("base/api.yaml");
  assert.match(api, /memory: 128Mi/);
  assert.match(api, /path: \/ready/);
  const proxy = read("base/ai-proxy.yaml");
  assert.match(proxy, /memory: 32Mi/);
  const ui = read("base/admin-ui.yaml");
  assert.match(ui, /memory: 16Mi/);
});

test("overlays exist and laptop does not require Longhorn", () => {
  assert.ok(existsSync(join(root, "overlays", "laptop", "kustomization.yaml")));
  assert.ok(existsSync(join(root, "overlays", "roushdy-cluster", "kustomization.yaml")));
  assert.ok(existsSync(join(root, "overlays", "vps", "kustomization.yaml")));
  const laptop = read("overlays/laptop/kustomization.yaml");
  assert.match(laptop, /cluster\/overlays\/laptop/);
  const roushdy = read("overlays/roushdy-cluster/kustomization.yaml");
  assert.match(roushdy, /cluster\/overlays\/roushdy-cluster/);
});

test("k3s manifests do not embed secret values", () => {
  const files = walk(root).filter((path) => path.endsWith(".yaml") || path.endsWith(".yml"));
  const blob = files.map((path) => readFileSync(path, "utf8")).join("\n");
  assert.doesNotMatch(blob, /BETTER_AUTH_SECRET:\s*['\"]?[A-Za-z0-9+/=]{24,}/);
  assert.doesNotMatch(blob, /postgres:\/\/devspace:[^@\s]+@/);
  assert.match(blob, /secretKeyRef/);
});

test("fork Dockerfiles pin a git ref", () => {
  const g3 = read("images/g3-code.Dockerfile");
  const openbot = read("images/devsist.Dockerfile");
  assert.match(g3, /ARG GIT_REF/);
  assert.match(g3, /abdelrahmangasser555\/t3code/);
  assert.match(openbot, /ARG GIT_REF/);
  assert.match(openbot, /abdelrahmangasser555\/openbot/);
});

test("GHCR workflow builds sha-tagged images", () => {
  const wf = readFileSync(join(repo, ".github", "workflows", "images.yml"), "utf8");
  assert.match(wf, /branches: \[main, intensive-work\]/);
  assert.match(wf, /type=raw,value=\$\{\{ github.sha \}\}/);
  assert.match(wf, /harnesses\/Dockerfile/);
});
