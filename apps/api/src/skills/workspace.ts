import os from "node:os";
import path from "node:path";
import { adaptersFor, materialiseSkill, removeMaterialisedSkill, type CanonicalSkill, type SkillAdapter } from "@devspace/skills-kit";

export function userWorkspaceRoot(userId: string): string {
  const safe = userId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const base = process.env.DEVSPACE_WORKSPACE_ROOT ?? path.join(os.tmpdir(), "devspace-workspaces");
  return path.join(base, safe, "workspaces");
}

export async function writeSkillAdapters(userId: string, skill: CanonicalSkill): Promise<SkillAdapter[]> {
  const planned = adaptersFor(skill);
  try {
    return await materialiseSkill(userWorkspaceRoot(userId), skill);
  } catch {
    return planned;
  }
}

export async function removeSkillAdapters(userId: string, slug: string): Promise<void> {
  try {
    await removeMaterialisedSkill(userWorkspaceRoot(userId), slug);
  } catch {
    // Volume may be unmounted; Postgres is the source of install state.
  }
}
