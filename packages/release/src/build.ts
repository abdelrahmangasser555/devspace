import { PLATFORM_VERSION } from "@devspace/contracts";
import {
  IMAGE_REPOSITORY_PREFIX,
  imageRef,
  RELEASE_IMAGE_IDS,
  type ForkRelease,
  type ImageRelease,
  type PlatformChannel,
  type PlatformReleaseManifest,
  type ReleaseArtifact,
  type ReleaseImageId,
} from "./schema.js";

export type CompatibilityFile = {
  schemaVersion: number;
  devspaceVersion: string;
  contracts: { launch: number; status: number; mcp: number };
  apps: Record<
    string,
    {
      displayName: string;
      repository: string;
      version: string;
      commit: string;
      channel: "stable" | "beta" | "canary";
      image: string;
      imageDigest: string | null;
      previousVersion: string | null;
      contracts: { launch: number; status: number; mcp: number };
    }
  >;
};

export type ArtifactOverrides = Partial<Record<string, Partial<ReleaseArtifact>[]>>;
export type ImageOverrides = Partial<Record<ReleaseImageId, Partial<ImageRelease>>>;

function defaultDesktopArtifacts(app: "dev-box" | "admin-desktop", version: string): ReleaseArtifact[] {
  // Filenames match Tauri 2 `productName` + version + arch (spaces included).
  const product = app === "dev-box" ? "DevSpace Dev Box" : "DevSpace Admin";
  const base = `https://github.com/abdelrahmangasser555/devspace/releases/download/v${version}`;
  const file = (name: string) => ({ filename: name, url: `${base}/${encodeURIComponent(name)}` });
  const linuxAppImage = file(`${product}_${version}_amd64.AppImage`);
  const linuxDeb = file(`${product}_${version}_amd64.deb`);
  const winNsis = file(`${product}_${version}_x64-setup.exe`);
  const winMsi = file(`${product}_${version}_x64_en-US.msi`);
  return [
    { os: "linux", arch: "x86_64", kind: "appimage", ...linuxAppImage, sha256: null },
    { os: "linux", arch: "x86_64", kind: "deb", ...linuxDeb, sha256: null },
    { os: "windows", arch: "x86_64", kind: "nsis", ...winNsis, sha256: null },
    { os: "windows", arch: "x86_64", kind: "msi", ...winMsi, sha256: null },
  ];
}

function defaultImages(version: string): Record<ReleaseImageId, ImageRelease> {
  const images = {} as Record<ReleaseImageId, ImageRelease>;
  for (const id of RELEASE_IMAGE_IDS) {
    images[id] = {
      id,
      image: `${IMAGE_REPOSITORY_PREFIX}-${id}`,
      tag: version,
      digest: null,
      sha256: null,
    };
  }
  return images;
}

function forkFromCompat(id: "t3code" | "openbot", compat: CompatibilityFile): ForkRelease {
  const app = compat.apps[id];
  if (!app) throw new Error("compatibility.json is missing " + id);
  return {
    id,
    displayName: app.displayName,
    version: app.version,
    minVersion: app.version,
    channel: app.channel,
    repository: app.repository,
    commit: app.commit,
    image: app.image,
    imageDigest: app.imageDigest,
    sha256: null,
    contracts: app.contracts,
  };
}

export function buildPlatformManifest(options: {
  channel: PlatformChannel;
  compatibility: CompatibilityFile;
  gitCommit?: string | null;
  createdAt?: string;
  platformVersion?: string;
  minPlatformVersion?: string;
  artifacts?: ArtifactOverrides;
  images?: ImageOverrides;
}): PlatformReleaseManifest {
  const version = options.platformVersion ?? options.compatibility.devspaceVersion ?? PLATFORM_VERSION;
  if (options.compatibility.devspaceVersion !== version) {
    throw new Error(
      "compatibility.json devspaceVersion " + options.compatibility.devspaceVersion + " != " + version,
    );
  }
  const images = defaultImages(version);
  if (options.images) {
    for (const [id, patch] of Object.entries(options.images) as [ReleaseImageId, Partial<ImageRelease>][]) {
      images[id] = { ...images[id], ...patch, id };
    }
  }
  const desktopBox = defaultDesktopArtifacts("dev-box", version);
  const desktopAdmin = defaultDesktopArtifacts("admin-desktop", version);
  return {
    schemaVersion: 1,
    platformVersion: version,
    channel: options.channel,
    createdAt: options.createdAt ?? new Date().toISOString(),
    gitCommit: options.gitCommit ?? null,
    minPlatformVersion: options.minPlatformVersion ?? version,
    contracts: options.compatibility.contracts,
    desktop: {
      "dev-box": {
        id: "dev-box",
        displayName: "DevSpace Dev Box",
        version,
        identifier: "com.devspace.devbox",
        minVersion: options.minPlatformVersion ?? version,
        artifacts: options.artifacts?.["dev-box"]
          ? desktopBox.map((row, i) => ({ ...row, ...(options.artifacts!["dev-box"]![i] ?? {}) }))
          : desktopBox,
      },
      "admin-desktop": {
        id: "admin-desktop",
        displayName: "DevSpace Admin",
        version,
        identifier: "com.devspace.admin",
        minVersion: options.minPlatformVersion ?? version,
        artifacts: options.artifacts?.["admin-desktop"]
          ? desktopAdmin.map((row, i) => ({ ...row, ...(options.artifacts!["admin-desktop"]![i] ?? {}) }))
          : desktopAdmin,
      },
    },
    images,
    forks: {
      t3code: forkFromCompat("t3code", options.compatibility),
      openbot: forkFromCompat("openbot", options.compatibility),
    },
  };
}

export { imageRef };
