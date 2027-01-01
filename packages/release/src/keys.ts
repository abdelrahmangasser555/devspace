import { createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject } from "node:crypto";

export type ReleaseKeyPair = {
  publicKeyPem: string;
  privateKeyPem: string;
  publicKeyRawB64: string;
};

export function generateReleaseKeyPair(): ReleaseKeyPair {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    publicKeyRawB64: rawPublicB64(publicKey),
  };
}

export function loadPrivateKey(input: string): KeyObject {
  const trimmed = input.trim();
  if (trimmed.includes("BEGIN")) return createPrivateKey(trimmed);
  const der = Buffer.from(trimmed, "base64");
  return createPrivateKey({ key: der, format: "der", type: "pkcs8" });
}

export function loadPublicKey(input: string): KeyObject {
  const trimmed = input.trim();
  if (trimmed.includes("BEGIN")) return createPublicKey(trimmed);
  const raw = Buffer.from(trimmed, "base64");
  if (raw.length === 32) {
    const spki = Buffer.concat([
      Buffer.from("302a300506032b6570032100", "hex"),
      raw,
    ]);
    return createPublicKey({ key: spki, format: "der", type: "spki" });
  }
  return createPublicKey({ key: raw, format: "der", type: "spki" });
}

export function rawPublicB64(key: KeyObject): string {
  const der = key.export({ type: "spki", format: "der" });
  return der.subarray(der.length - 32).toString("base64");
}

export function publicKeyPemFromRawB64(b64: string): string {
  return loadPublicKey(b64).export({ type: "spki", format: "pem" }).toString();
}
