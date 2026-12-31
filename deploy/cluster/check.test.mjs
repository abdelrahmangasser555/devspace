import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { renderUserPods } from "./render.mjs";

const root = dirname(fileURLToPath(import.meta.url));

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, files);
    else files.push(path);
  }
  return files;
}

function read(rel) {
  return readFileSync(join(root, rel), "utf8");
}

test("cluster folder describes k3s and the two on-demand pods", () => {
  const readme = read("README.md");
  assert.match(readme, /k3s/);
  assert.match(readme, /OpenBot/);
  assert.match(readme, /T3 Code/);
  assert.match(readme, /BuildKit/);
});

test("Longhorn V1 storage is 2 replicas and ReadWriteOnce", () => {
  const storage = read("longhorn/storageclass.yaml");
  assert.match(storage, /driver.longhorn.io/);
  assert.match(storage, /numberOfReplicas: "2"/);
  const pvc = read("longhorn/pvc.yaml");
  assert.match(pvc, /ReadWriteOnce/);
  assert.match(pvc, /longhorn-rwo/);
});

test("workspaces volume is Longhorn RWX mounted at /workspaces", () => {
  const storage = read("longhorn/storageclass-rwx.yaml");
  assert.match(storage, /name: longhorn-rwx/);
  assert.match(storage, /numberOfReplicas: "2"/);
  const pvc = read("longhorn/workspaces-pvc.yaml");
  assert.match(pvc, /ReadWriteMany/);
  assert.match(pvc, /longhorn-rwx/);
  const rendered = renderUserPods({
    userId: "usr_123",
    nodeName: "roushdy-pc-1",
    secretName: "dsp-usr-123",
  });
  assert.match(rendered.workspaces, /user-usr_123-workspaces/);
  assert.match(rendered.t3code, /mountPath: \/workspaces/);
  assert.match(rendered.openbot, /mountPath: \/workspaces/);
  assert.match(rendered.t3code, /DEVSPACE_SKILLS_DIR/);
  assert.match(rendered.openbot, /DEVSPACE_BRAIN_DIR/);
  assert.match(rendered.t3code, /DEVSPACE_STUDIO_DIR/);
  assert.match(rendered.openbot, /DEVSPACE_LAUNCHER_DIR/);
  assert.match(rendered.t3code, /path: \/health/);
  assert.match(rendered.openbot, /workingDir: \/workspaces/);
  assert.match(rendered.t3code, /memory: "512Mi"/);
  assert.match(rendered.t3code, /memory: "2Gi"/);
});

test("Kata runtime class is required for user pods", () => {
  const runtime = read("kata/runtimeclass.yaml");
  assert.match(runtime, /name: kata/);
  assert.match(read("pods/openbot.yaml"), /runtimeClassName: kata/);
  assert.match(read("pods/t3code.yaml"), /runtimeClassName: kata/);
  const config = read("k3s/config.yaml");
  assert.match(config, /write-kubeconfig-mode: "600"/);
  assert.match(config, /devspace.io\/runtime=kata/);
  assert.doesNotMatch(config, /runtime-classes:/);
  const tmpl = read("k3s/containerd-kata.toml.tmpl");
  assert.match(tmpl, /\{\{ template "base" \. \}\}/);
  assert.match(tmpl, /plugins\."io\.containerd\.grpc\.v1\.cri"\.containerd\.runtimes\.kata/);
  assert.match(tmpl, /runtime_type = "io.containerd.kata.v2"/);
  assert.match(tmpl, /ConfigPath = "\/opt\/kata\/share\/defaults\/kata-containers\/configuration.toml"/);
});

test("only OpenBot and T3 Code user pods exist, pinned to the same node", () => {
  const rendered = renderUserPods({
    userId: "usr_123",
    nodeName: "roushdy-pc-1",
    secretName: "dsp-usr-123",
  });
  assert.match(rendered.openbot, /name: openbot-usr_123/);
  assert.match(rendered.t3code, /name: t3code-usr_123/);
  assert.match(rendered.openbot, /kubernetes.io\/hostname: roushdy-pc-1/);
  assert.match(rendered.t3code, /kubernetes.io\/hostname: roushdy-pc-1/);
  assert.match(rendered.openbot, /devspace.io\/on-demand: "true"/);
  assert.match(rendered.t3code, /DEVSPACE_TOKEN/);
  assert.doesNotMatch(rendered.openbot, /USER_ID|NODE_NAME|TOKEN_SECRET/);
});

test("studio render jobs are on-demand Kata Jobs with deny-egress and no tokens", () => {
  const job = read("jobs/studio-render.yaml");
  assert.match(job, /kind: Job/);
  assert.match(job, /runtimeClassName: kata/);
  assert.match(job, /ttlSecondsAfterFinished: 120/);
  assert.match(job, /automountServiceAccountToken: false/);
  assert.match(job, /readOnlyRootFilesystem: true/);
  assert.doesNotMatch(job, /DEVSPACE_TOKEN/);
  assert.doesNotMatch(job, /ANTHROPIC_API_KEY|OPENAI_API_KEY|CLIPROXY_API_KEY/);
  const net = read("jobs/studio-networkpolicy.yaml");
  assert.match(net, /studio-render-deny-egress/);
  assert.match(net, /policyTypes:/);
  assert.match(net, /Egress/);
  const reaper = read("jobs/studio-reaper.yaml");
  assert.match(reaper, /kind: CronJob/);
  assert.match(reaper, /\/internal\/studio\/jobs\/reap/);
  const dispatch = read("jobs/studio-dispatch.yaml");
  assert.match(dispatch, /\/internal\/studio\/jobs\/dispatch/);
});

test("studio-worker Dockerfile is non-root and lists ffmpeg, LibreOffice, Chromium, poppler-utils", () => {
  const docker = read("jobs/studio-worker.Dockerfile");
  assert.match(docker, /USER 1000/);
  assert.match(docker, /ffmpeg/);
  assert.match(docker, /libreoffice-impress/);
  assert.match(docker, /chromium/);
  assert.match(docker, /poppler-utils/);
});

test("kustomize overlays exist for laptop, roushdy-cluster, and vps", () => {
  const laptop = read("overlays/laptop/storageclass.yaml");
  assert.match(laptop, /rancher\.io\/local-path/);
  assert.doesNotMatch(laptop, /driver\.longhorn\.io/);
  const roushdy = read("overlays/roushdy-cluster/example-pvc.yaml");
  assert.match(roushdy, /ReadWriteMany/);
  assert.match(roushdy, /longhorn-rwx/);
  const vps = read("overlays/vps/storageclass-rwx.yaml");
  assert.match(vps, /numberOfReplicas: "1"/);
  assert.match(read("RESTORE.md"), /workspace:doctor/);
});

test("manifests exclude BuildKit, user-container pods, and real AI credentials", () => {
  const files = walk(root).filter(
    (path) =>
      !path.endsWith("check.test.mjs") &&
      !path.endsWith("kustomize-check.mjs") &&
      !path.endsWith("render.mjs") &&
      !path.endsWith("README.md"),
  );
  const blob = files.map((path) => readFileSync(path, "utf8")).join("\n");
  assert.doesNotMatch(blob, /buildkit/i);
  assert.doesNotMatch(blob, /kind:\s*Deployment[\s\S]*user-container/);
  assert.doesNotMatch(blob, /ANTHROPIC_API_KEY|OPENAI_API_KEY|CLIPROXY_API_KEY/);
  const podFiles = readdirSync(join(root, "pods")).filter((name) => name.endsWith(".yaml"));
  assert.deepEqual(podFiles.sort(), ["openbot.yaml", "t3code.yaml"]);
});
