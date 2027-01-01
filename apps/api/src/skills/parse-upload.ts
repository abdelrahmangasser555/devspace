import type { SkillSourceFormat, SkillUploadRequest } from "@devspace/contracts";
import { parseSkill, SkillError, SKILL_LIMITS, type CanonicalSkill } from "@devspace/skills-kit";

export function skillErrorStatus(error: SkillError): number {
  if (error.code === "too_large" || error.code === "too_many_files") return 400;
  return 400;
}

export function parseUploadBody(body: SkillUploadRequest): CanonicalSkill {
  const zipBase64 = typeof body.zipBase64 === "string" ? body.zipBase64 : undefined;
  const content = typeof body.content === "string" ? body.content : undefined;
  let contentBytes: Buffer | undefined;
  if (zipBase64) {
    if (zipBase64.length > SKILL_LIMITS.maxZipBytes * 2) {
      throw new SkillError("too_large", `Zip uploads must be at most ${SKILL_LIMITS.maxZipBytes} bytes.`);
    }
    contentBytes = Buffer.from(zipBase64, "base64");
  }
  return parseSkill({
    filename: body.filename,
    content,
    contentBytes,
    files: body.files,
    sourceFormat: body.sourceFormat as SkillSourceFormat | undefined,
  });
}
