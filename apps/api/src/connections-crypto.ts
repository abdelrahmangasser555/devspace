import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

function keyBytes(): Buffer {
  const raw = process.env.CONNECTIONS_ENCRYPTION_KEY?.trim();
  if (raw) {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, "hex");
    return createHash("sha256").update(raw).digest();
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("CONNECTIONS_ENCRYPTION_KEY must be set in production.");
  }
  const fallback = process.env.BETTER_AUTH_SECRET?.trim() || "devspace-connections-dev-key";
  return createHash("sha256").update(fallback).digest();
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyBytes(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64url");
}

export function decryptSecret(payload: string): string {
  const buf = Buffer.from(payload, "base64url");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const encrypted = buf.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", keyBytes(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}

export function gatewaySecret(): string {
  const configured = process.env.GATEWAY_INTERNAL_SECRET?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new Error("GATEWAY_INTERNAL_SECRET must be set in production.");
  }
  return "local-gateway-internal-secret";
}

export function secretsEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function readGatewaySecret(header: string | string[] | undefined): string | null {
  if (typeof header === "string" && header) return header;
  return null;
}

/** Fail fast at startup instead of on the first connection request. */
export function assertProductionSecrets(): void {
  if (process.env.NODE_ENV !== "production") return;
  const missing = ["CONNECTIONS_ENCRYPTION_KEY", "GATEWAY_INTERNAL_SECRET"].filter(
    (name) => !process.env[name]?.trim(),
  );
  if (missing.length) {
    throw new Error(`${missing.join(" and ")} must be set in production.`);
  }
}
