import type { LauncherAppId } from "@devspace/contracts";

export function safeDnsLabel(value: string, max = 40): string {
  const trimmed = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max);
  return trimmed || "user";
}

export function launchResourceName(appId: LauncherAppId, userId: string): string {
  const short = appId === "g3-code" ? "g3" : "ob";
  return `ds-${short}-${safeDnsLabel(userId)}`.slice(0, 63);
}

export function workspacePvcName(userId: string): string {
  return `ws-${safeDnsLabel(userId)}`.slice(0, 63);
}

export function launchSecretName(appId: LauncherAppId, userId: string): string {
  return `${launchResourceName(appId, userId)}-tok`.slice(0, 63);
}

export function launchLabels(appId: LauncherAppId, userId: string, name: string): Record<string, string> {
  return {
    app: name,
    "app.kubernetes.io/name": name,
    "app.kubernetes.io/part-of": "devspace",
    "app.kubernetes.io/component": "launcher",
    "devspace.io/app": appId,
    "devspace.io/user": safeDnsLabel(userId, 63),
    "devspace.io/launch": name,
    "devspace.io/on-demand": "true",
  };
}
