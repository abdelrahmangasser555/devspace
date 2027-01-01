#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));

function arg(name, fallback = "") {
  const index = process.argv.indexOf(name);
  if (index === -1) return fallback;
  return process.argv[index + 1] ?? fallback;
}

export function renderTemplate(source, values) {
  return source
    .replaceAll("USER_ID", values.userId)
    .replaceAll("NODE_NAME", values.nodeName)
    .replaceAll("TOKEN_SECRET", values.secretName);
}

export function renderUserPods({ userId, nodeName, secretName }) {
  if (!userId || !nodeName || !secretName) {
    throw new Error("userId, nodeName, and secretName are required");
  }
  const values = { userId, nodeName, secretName };
  return {
    pvc: renderTemplate(readFileSync(join(root, "longhorn/pvc.yaml"), "utf8"), values),
    workspaces: renderTemplate(readFileSync(join(root, "longhorn/workspaces-pvc.yaml"), "utf8"), values),
    openbot: renderTemplate(readFileSync(join(root, "pods/openbot.yaml"), "utf8"), values),
    t3code: renderTemplate(readFileSync(join(root, "pods/t3code.yaml"), "utf8"), values),
  };
}

const invoked = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (invoked) {
  const rendered = renderUserPods({
    userId: arg("--user"),
    nodeName: arg("--node"),
    secretName: arg("--secret"),
  });
  process.stdout.write(
    `${rendered.pvc}\n---\n${rendered.workspaces}\n---\n${rendered.openbot}\n---\n${rendered.t3code}\n`,
  );
}
