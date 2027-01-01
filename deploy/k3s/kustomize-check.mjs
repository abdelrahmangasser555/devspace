#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const overlays = ["laptop", "roushdy-cluster", "vps"];

function hasBin(name) {
  for (const args of [["version"], ["-v"], ["--version"]]) {
    const result = spawnSync(name, args, { encoding: "utf8" });
    if (result.status === 0 || result.status === 1) return true;
  }
  return false;
}

function kustomizeBin() {
  if (hasBin("kustomize")) return ["kustomize"];
  const kubectl = spawnSync("kubectl", ["kustomize", "--help"], { encoding: "utf8" });
  if (kubectl.status === 0) return ["kubectl", "kustomize"];
  return null;
}

function bashN(file) {
  const result = spawnSync("bash", ["-n", file], { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`bash -n ${file}: ${result.stderr}`);
  }
}

bashN(join(root, "install-k3s.sh"));
bashN(join(root, "..", "..", "scripts", "devspace-k3s.sh"));

const migrate = readFileSync(join(root, "base", "migrate-job.yaml"), "utf8");
assert.match(migrate, /create-admin/);
assert.doesNotMatch(migrate, /^\s*pnpm seed/m);
assert.doesNotMatch(migrate, /src\/seed\.ts/);

const envExample = readFileSync(join(root, "..", "..", ".env.k3s.example"), "utf8");
for (const key of [
  "DEVSPACE_OVERLAY",
  "DEVSPACE_DOMAIN",
  "IMAGE_SOURCE",
  "DATABASE_MODE",
  "BETTER_AUTH_SECRET",
  "DATABASE_URL",
  "TLS_MODE",
  "DEVSPACE_G3_CODE_REF",
  "DEVSPACE_DEVSIST_REF",
]) {
  assert.match(envExample, new RegExp(key));
}
assert.doesNotMatch(envExample, /postgres:\/\/[^:]+:[^@]+@(?!HOST)/);

const bin = kustomizeBin();
let failures = 0;
for (const name of overlays) {
  const overlay = join(root, "overlays", name);
  assert.ok(existsSync(join(overlay, "kustomization.yaml")), `${name} kustomization`);
  if (!bin) {
    console.log(`kustomize not installed; skipped build for ${name}`);
    continue;
  }
  const work = join(root, ".work-check", name);
  mkdirSync(work, { recursive: true });
  writeFileSync(
    join(work, "kustomization.yaml"),
    `apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
  - ../../overlays/${name}
  - ../../components/postgres
  - ../../components/mock-cliproxy
`,
  );
  try {
    const built = execFileSync(bin[0], [...bin.slice(1), "build", work], {
      encoding: "utf8",
      env: process.env,
    });
    assert.ok(built.includes("kind: Deployment"), `${name} missing Deployment`);
    assert.ok(built.includes("devspace-api"), `${name} missing api`);
    assert.ok(built.includes("devspace-ai-proxy"), `${name} missing proxy`);
    assert.ok(built.includes("devspace-mcp-gateway"), `${name} missing gateway`);
    assert.ok(built.includes("kind: Ingress"), `${name} missing Ingress`);
    assert.ok(built.includes("kind: ServiceAccount"), `${name} missing API ServiceAccount`);
    assert.ok(built.includes("kind: Role"), `${name} missing launcher Role`);
    assert.ok(built.includes("devspace-launcher"), `${name} missing launcher RBAC name`);
    assert.ok(built.includes("serviceAccountName: devspace-api"), `${name} API missing serviceAccountName`);
    assert.ok(built.includes("devspace-postgres"), `${name} missing postgres`);
    assert.doesNotMatch(built, /^\s*pnpm seed/m);
    assert.doesNotMatch(built, /src\/seed\.ts/);
    assert.doesNotMatch(built, /replace-me-with-at-least-32/);
    if (name === "laptop") {
      assert.match(built, /rancher\.io\/local-path/);
      assert.doesNotMatch(built, /driver\.longhorn\.io/);
    } else {
      assert.match(built, /driver\.longhorn\.io/);
    }
    if (hasBin("kubeconform")) {
      const lint = spawnSync("kubeconform", ["-strict", "-summary", "-"], {
        input: built,
        encoding: "utf8",
      });
      if (lint.status !== 0) {
        console.error(`kubeconform ${name}:`, lint.stdout, lint.stderr);
        failures += 1;
      } else {
        console.log(`kubeconform ${name}: ok`);
      }
    }
    console.log(`kustomize build k3s overlays/${name}: ok (${built.split("\n").length} lines)`);
  } catch (err) {
    console.error(`kustomize build k3s overlays/${name} failed:`, err.message);
    failures += 1;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (failures) process.exit(1);
console.log("k3s kustomize overlays ok");
