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

export function launchAnnotations(appId: LauncherAppId, userId: string): Record<string, string> {
  return {
    "devspace.io/user-id": userId,
    "devspace.io/app": appId,
  };
}

/** Recover the original user id from a DNS-safe label when the annotation is missing. */
export function recoverUserId(label: string | undefined, annotation?: string | undefined): string {
  const fromAnnotation = annotation?.trim();
  if (fromAnnotation) return fromAnnotation;
  if (!label) return "";
  if (label.startsWith("usr-")) return `usr_${label.slice(4).replace(/-/g, "_")}`;
  return label;
}
