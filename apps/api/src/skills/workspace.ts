import { adaptersFor, materialiseSkill, removeMaterialisedSkill, type CanonicalSkill, type SkillAdapter } from "@devspace/skills-kit";
import { userWorkspaceRoot } from "@devspace/workspace";

export { userWorkspaceRoot };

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
