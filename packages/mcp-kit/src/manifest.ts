export type HarnessFeature = {
  id: string;
  name: string;
  tools: string[];
};

export type HarnessManifest = {
  id: string;
  name: string;
  version: string;
  minPlatformVersion: string;
  requiredPermissions: string[];
  features: HarnessFeature[];
};

export type HarnessRelease = {
  version: string;
  notes: string;
};

export type HarnessRegistryEntry = {
  id: string;
  packageName: string;
  dir: string;
  port: number;
  currentVersion: string;
  previousVersion: string | null;
  versions: HarnessRelease[];
};

export type HarnessRegistry = {
  platformVersion: string;
  tokenEnv: string;
  harnesses: HarnessRegistryEntry[];
};

const VERSION = /^\d+\.\d+\.\d+$/;

export function parseManifest(raw: unknown): HarnessManifest {
  if (!raw || typeof raw !== "object") throw new Error("Manifest must be an object.");
  const value = raw as Record<string, unknown>;
  const id = String(value.id ?? "");
  const name = String(value.name ?? "");
  const version = String(value.version ?? "");
  const minPlatformVersion = String(value.minPlatformVersion ?? "");
  if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new Error(`Invalid harness id: ${id}`);
  if (!name) throw new Error("Manifest name is required.");
  if (!VERSION.test(version)) throw new Error(`Invalid harness version: ${version}`);
  if (!VERSION.test(minPlatformVersion)) throw new Error(`Invalid minPlatformVersion: ${minPlatformVersion}`);
  if (!Array.isArray(value.requiredPermissions)) throw new Error("requiredPermissions must be an array.");
  if (!Array.isArray(value.features) || value.features.length === 0) {
    throw new Error("Manifest must list at least one feature.");
  }
  const features = value.features.map((feature, index) => {
    if (!feature || typeof feature !== "object") throw new Error(`Feature ${index} is invalid.`);
    const item = feature as Record<string, unknown>;
    const featureId = String(item.id ?? "");
    const featureName = String(item.name ?? "");
    if (!featureId || !featureName) throw new Error(`Feature ${index} needs id and name.`);
    if (!Array.isArray(item.tools) || item.tools.length === 0) {
      throw new Error(`Feature ${featureId} must list at least one MCP tool.`);
    }
    return { id: featureId, name: featureName, tools: item.tools.map((tool) => String(tool)) };
  });
  return {
    id,
    name,
    version,
    minPlatformVersion,
    requiredPermissions: value.requiredPermissions.map((item) => String(item)),
    features,
  };
}

export function manifestTools(manifest: HarnessManifest): string[] {
  return [...new Set(manifest.features.flatMap((feature) => feature.tools))];
}

export function compareVersions(a: string, b: string): number {
  const [aCore, aPre] = a.split("-", 2);
  const [bCore, bPre] = b.split("-", 2);
  const left = aCore.split(".").map(Number);
  const right = bCore.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  if (aPre === bPre) return 0;
  if (aPre === undefined) return 1;
  if (bPre === undefined) return -1;
  const aRc = /^rc\.([1-9]\d*)$/.exec(aPre);
  const bRc = /^rc\.([1-9]\d*)$/.exec(bPre);
  if (aRc && bRc) return Number(aRc[1]) - Number(bRc[1]);
  return aPre < bPre ? -1 : 1;
}

export function featuresFromReleaseNotes(notes: string): string[] {
  const lines = notes.split(/\r?\n/);
  const start = lines.findIndex((line) => /^##\s+Features\s*$/i.test(line));
  if (start === -1) return [];
  const features: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^##\s+/.test(line)) break;
    const match = line.match(/^\s*[-*]\s+`?([a-z0-9-]+)`?/i);
    if (match) features.push(match[1]);
  }
  return features;
}
