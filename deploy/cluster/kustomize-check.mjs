#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const overlays = ["laptop", "roushdy-cluster", "vps"];

function parseResources(kustomizationPath) {
  const text = readFileSync(kustomizationPath, "utf8");
  const dir = dirname(kustomizationPath);
  const resources = [];
  let inResources = false;
  for (const line of text.split("\n")) {
    if (/^resources:\s*$/.test(line)) {
      inResources = true;
      continue;
    }
    if (inResources) {
      const item = line.match(/^\s+-\s+(\S+)/);
      if (item) resources.push(join(dir, item[1]));
      else if (/^\S/.test(line) && !line.startsWith("#")) inResources = false;
    }
  }
  return resources;
}

function collectYaml(entry, seen = new Set(), out = []) {
  const abs = join(entry);
  if (seen.has(abs) || !existsSync(abs)) return out;
  seen.add(abs);
  if (statSync(abs).isDirectory()) {
    const kust = join(abs, "kustomization.yaml");
    if (existsSync(kust)) {
      for (const res of parseResources(kust)) collectYaml(res, seen, out);
      return out;
    }
    for (const name of readdirSync(abs)) collectYaml(join(abs, name), seen, out);
    return out;
  }
  if (abs.endsWith(".yaml") && !abs.endsWith("kustomization.yaml") && !abs.endsWith("resourcequota-patch.yaml")) {
    out.push({ path: abs, text: readFileSync(abs, "utf8") });
  }
  return out;
}

function hasBin(name) {
  const result = spawnSync(name, ["version"], { encoding: "utf8" });
  return result.status === 0 || result.status === 1;
}

assert.equal(
  readFileSync(join(root, "base", "namespace.yaml"), "utf8"),
  readFileSync(join(root, "namespace.yaml"), "utf8"),
  "base/namespace.yaml must match namespace.yaml",
);
assert.equal(
  readFileSync(join(root, "base", "runtimeclass.yaml"), "utf8"),
  readFileSync(join(root, "kata", "runtimeclass.yaml"), "utf8"),
  "base/runtimeclass.yaml must match kata/runtimeclass.yaml",
);
for (const name of ["brain-digest.yaml", "studio-dispatch.yaml", "studio-reaper.yaml", "studio-networkpolicy.yaml"]) {
  const live = readFileSync(join(root, "jobs", name), "utf8");
  const copied = readFileSync(join(root, "base", "jobs", name), "utf8");
  assert.equal(copied, live, `base/jobs/${name} must match jobs/${name}`);
}

let failures = 0;
for (const name of overlays) {
  const overlay = join(root, "overlays", name);
  assert.ok(existsSync(join(overlay, "kustomization.yaml")), `${name} kustomization`);
  const files = collectYaml(overlay);
  const blob = files.map((f) => f.text).join("\n");
  assert.ok(blob.includes("kind: Namespace") || blob.includes("kind: ResourceQuota"), `${name} has quota or namespace`);
  assert.doesNotMatch(blob, /USER_ID|NODE_NAME|TOKEN_SECRET/);
  assert.doesNotMatch(blob, /ANTHROPIC_API_KEY|OPENAI_API_KEY|CLIPROXY_API_KEY/);
  if (name === "laptop") {
    assert.match(blob, /rancher\.io\/local-path/);
    assert.doesNotMatch(blob, /driver\.longhorn\.io/);
  } else {
    assert.match(blob, /driver\.longhorn\.io/);
    assert.match(blob, /kind: CronJob/);
  }
  if (hasBin("kustomize")) {
    try {
      const built = execFileSync("kustomize", ["build", overlay], { encoding: "utf8", env: process.env });
      assert.ok(built.includes("kind:"), `${name} kustomize build empty`);
      if (hasBin("kubeconform")) {
        const lint = spawnSync("kubeconform", ["-strict", "-summary", "-"], { input: built, encoding: "utf8" });
        if (lint.status !== 0) {
          console.error(`kubeconform ${name}:`, lint.stdout, lint.stderr);
          failures += 1;
        }
      }
      console.log(`kustomize build overlays/${name}: ok (${built.split("\n").length} lines)`);
    } catch (err) {
      console.error(`kustomize build overlays/${name} failed:`, err.message);
      failures += 1;
    }
  } else {
    console.log(`kustomize not installed; node overlay check passed for ${name} (${files.length} files)`);
  }
}

if (failures) process.exit(1);
console.log("kustomize overlays ok");
