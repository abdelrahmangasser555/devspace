import { promises as fs } from "node:fs";
import path from "node:path";
import {
  StudioError,
  generateSyntheticClip,
  resolveInside,
  virtualStudioPath,
  writeAtomic,
} from "@devspace/studio-kit";
import { userWorkspaceRoot } from "../skills/workspace.js";

type StudioKind = "video" | "presentations" | "finance" | "documents" | "diagrams" | "data" | "images" | "audio";

export { userWorkspaceRoot };

export async function artifactDir(userId: string, kind: StudioKind, slug: string, project?: string | null): Promise<{
  root: string;
  dir: string;
  virtual: string;
}> {
  const root = userWorkspaceRoot(userId);
  const virtual = virtualStudioPath(kind, slug, project ?? null);
  const dir = await resolveInside(root, virtual);
  await fs.mkdir(dir, { recursive: true });
  await fs.mkdir(path.join(dir, "assets"), { recursive: true });
  await fs.mkdir(path.join(dir, "exports"), { recursive: true });
  await fs.mkdir(path.join(dir, "history"), { recursive: true });
  return { root, dir, virtual };
}

export async function writeJsonFile(abs: string, value: unknown): Promise<void> {
  await writeAtomic(abs, `${JSON.stringify(value, null, 2)}\n`);
}

export async function rotateHistory(dir: string, name: string, revision: number): Promise<void> {
  const src = path.join(dir, name);
  try {
    await fs.copyFile(src, path.join(dir, "history", `${revision}-${name}`));
  } catch {
    return;
  }
  const files = (await fs.readdir(path.join(dir, "history"))).filter((f) => f.endsWith(`-${name}`)).sort();
  while (files.length > 5) {
    const drop = files.shift();
    if (drop) await fs.rm(path.join(dir, "history", drop), { force: true });
  }
}

export async function seedSyntheticClips(dir: string): Promise<Array<{ id: string; src: string; abs: string }>> {
  const a = path.join(dir, "assets", "clip-a.mp4");
  const b = path.join(dir, "assets", "clip-b.mp4");
  await generateSyntheticClip(a, 2);
  await generateSyntheticClip(b, 2);
  return [
    { id: "c1", src: "assets/clip-a.mp4", abs: a },
    { id: "c2", src: "assets/clip-b.mp4", abs: b },
  ];
}

export function asStudioError(err: unknown): StudioError | null {
  return err instanceof StudioError ? err : null;
}
