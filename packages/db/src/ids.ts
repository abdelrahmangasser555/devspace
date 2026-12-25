import { randomBytes, createHash } from "node:crypto";

export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(12).toString("hex")}`;
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function mintDevspaceToken(): { token: string; prefix: string; hash: string } {
  const token = `dsp_${randomBytes(24).toString("base64url")}`;
  return { token, prefix: token.slice(0, 12), hash: hashToken(token) };
}
