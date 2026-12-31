import { sign as cryptoSign, verify as cryptoVerify, type KeyObject } from "node:crypto";
import { canonicalJson } from "./canonical.js";
import { loadPrivateKey, loadPublicKey } from "./keys.js";

export const RELEASE_SIGNATURE_ALGORITHM = "ed25519" as const;

export function signCanonical(body: unknown, privateKey: KeyObject | string): string {
  const key = typeof privateKey === "string" ? loadPrivateKey(privateKey) : privateKey;
  const bytes = Buffer.from(canonicalJson(body), "utf8");
  return cryptoSign(null, bytes, key).toString("base64");
}

export function verifyCanonical(body: unknown, signatureB64: string, publicKey: KeyObject | string): boolean {
  if (!signatureB64 || typeof signatureB64 !== "string") return false;
  try {
    const key = typeof publicKey === "string" ? loadPublicKey(publicKey) : publicKey;
    const bytes = Buffer.from(canonicalJson(body), "utf8");
    const sig = Buffer.from(signatureB64, "base64");
    if (sig.length !== 64) return false;
    return cryptoVerify(null, bytes, key, sig);
  } catch {
    return false;
  }
}

export class ReleaseSignatureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReleaseSignatureError";
  }
}

export function assertValidSignature(body: unknown, signatureB64: string | null | undefined, publicKey: KeyObject | string): void {
  if (!signatureB64) throw new ReleaseSignatureError("unsigned release manifest");
  if (!verifyCanonical(body, signatureB64, publicKey)) {
    throw new ReleaseSignatureError("release manifest signature is invalid or the body was tampered with");
  }
}
