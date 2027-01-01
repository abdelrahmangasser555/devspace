import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export type EncryptedCredential = {
  ciphertext: string;
  iv: string;
  tag: string;
  last4: string;
};

/**
 * Derives the 32-byte AES-256-GCM Key Encryption Key for pooled proxy credentials.
 * Matches apps/ai-proxy/internal/proxy/subscriptions.go byte-for-byte.
 */
export function proxyKekBytes(): Buffer {
  const raw = process.env.DEVSPACE_PROXY_KEK?.trim() || process.env.CONNECTIONS_ENCRYPTION_KEY?.trim();
  if (raw) {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, "hex");
    return createHash("sha256").update(raw, "utf8").digest();
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("DEVSPACE_PROXY_KEK must be set in production.");
  }
  const fallback = process.env.BETTER_AUTH_SECRET?.trim() || "devspace-proxy-dev-kek";
  return createHash("sha256").update(fallback, "utf8").digest();
}

export function credentialLast4(plain: string): string {
  const trimmed = plain.trim();
  if (trimmed.length <= 4) return trimmed;
  return trimmed.slice(-4);
}

export function encryptProxyCredential(plain: string): EncryptedCredential {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", proxyKekBytes(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    ciphertext: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    last4: credentialLast4(plain),
  };
}

export function decryptProxyCredential(enc: { ciphertext: string; iv: string; tag: string }): string {
  const iv = Buffer.from(enc.iv, "base64");
  const tag = Buffer.from(enc.tag, "base64");
  const encrypted = Buffer.from(enc.ciphertext, "base64");
  const decipher = createDecipheriv("aes-256-gcm", proxyKekBytes(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}
