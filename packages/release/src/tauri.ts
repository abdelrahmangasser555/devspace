import type { DesktopAppId, PlatformReleaseManifest, ReleaseArtifact } from "./schema.js";

/** Tauri 2 updater endpoint payload (unsigned here; artefact signatures are minisign). */
export type TauriUpdaterPlatform = {
  signature: string;
  url: string;
};

export type TauriUpdaterResponse = {
  version: string;
  notes: string;
  pub_date: string;
  platforms: Record<string, TauriUpdaterPlatform>;
};

const KIND_TO_EXT: Record<ReleaseArtifact["kind"], string> = {
  appimage: "AppImage",
  deb: "deb",
  nsis: "nsis",
  msi: "msi",
  dmg: "dmg",
};

function tauriTarget(artifact: ReleaseArtifact): string | null {
  if (artifact.os === "linux" && artifact.arch === "x86_64") {
    if (artifact.kind === "appimage") return "linux-x86_64";
    return null;
  }
  if (artifact.os === "windows" && artifact.arch === "x86_64") {
    if (artifact.kind === "nsis" || artifact.kind === "msi") return "windows-x86_64";
    return null;
  }
  if (artifact.os === "darwin") {
    return artifact.arch === "aarch64" ? "darwin-aarch64" : "darwin-x86_64";
  }
  return null;
}

export function toTauriUpdater(
  manifest: PlatformReleaseManifest,
  appId: DesktopAppId,
  signatures: Record<string, string> = {},
): TauriUpdaterResponse {
  const app = manifest.desktop[appId];
  const platforms: Record<string, TauriUpdaterPlatform> = {};
  for (const artifact of app.artifacts) {
    const target = tauriTarget(artifact);
    if (!target) continue;
    const sig = signatures[`${appId}:${artifact.kind}:${artifact.arch}`] ?? signatures[target] ?? "";
    platforms[target] = { signature: sig, url: artifact.url };
  }
  return {
    version: manifest.platformVersion,
    notes: `DevSpace ${manifest.platformVersion} (${app.displayName})`,
    pub_date: manifest.createdAt,
    platforms,
  };
}

export function artifactKindLabel(kind: ReleaseArtifact["kind"]): string {
  return KIND_TO_EXT[kind];
}
