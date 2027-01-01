import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const V2 = "v2";

function kekBytes(): Buffer {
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

function aesGcmSeal(key: Buffer, plain: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]);
}

function aesGcmOpen(key: Buffer, packed: Buffer): Buffer {
  const iv = packed.subarray(0, 12);
  const tag = packed.subarray(12, 28);
  const encrypted = packed.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}

/** Envelope-encrypt a UTF-8 payload with a random DEK wrapped by the env KEK. */
export function envelopeEncrypt(plain: string): string {
  const dek = randomBytes(32);
  const wrappedDek = aesGcmSeal(kekBytes(), dek);
  const ciphertext = aesGcmSeal(dek, Buffer.from(plain, "utf8"));
  return [V2, wrappedDek.toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export function envelopeDecrypt(payload: string): string {
  if (payload.startsWith(`${V2}.`)) {
    const parts = payload.split(".");
    if (parts.length !== 3) throw new Error("Invalid envelope payload.");
    const dek = aesGcmOpen(kekBytes(), Buffer.from(parts[1]!, "base64url"));
    return aesGcmOpen(dek, Buffer.from(parts[2]!, "base64url")).toString("utf8");
  }
  // Legacy single-layer AES-GCM used by /v1/connections.
  const buf = Buffer.from(payload, "base64url");
  return aesGcmOpen(kekBytes(), buf).toString("utf8");
}

export function isEnvelopePayload(payload: string): boolean {
  return payload.startsWith(`${V2}.`);
}
