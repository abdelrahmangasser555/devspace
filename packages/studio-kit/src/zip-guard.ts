import { inflateRawSync } from "node:zlib";
import { StudioError } from "./errors.js";
import { STUDIO_LIMITS } from "./limits.js";

const LOCAL_SIG = 0x04034b50;
const CENTRAL_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
const S_IFLNK = 0xa000;
const S_IFMT = 0xf000;

export type ZipFileEntry = {
  name: string;
  data: Buffer;
  uncompressed: number;
};

function u16(buf: Buffer, offset: number): number {
  return buf.readUInt16LE(offset);
}

function u32(buf: Buffer, offset: number): number {
  return buf.readUInt32LE(offset);
}

function findEocd(buf: Buffer): number {
  const min = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= min; i--) {
    if (u32(buf, i) === EOCD_SIG) return i;
  }
  throw new StudioError("invalid_zip", "The archive is not a valid zip file.");
}

function assertSafeName(name: string): string {
  const normalised = name.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!normalised) throw new StudioError("zip_slip", "The archive contains an empty path.");
  if (normalised.includes("\0") || pathLooksAbsolute(normalised) || normalised.split("/").includes("..")) {
    throw new StudioError("zip_slip", "The archive contains a path that escapes the folder.");
  }
  return normalised;
}

function pathLooksAbsolute(name: string): boolean {
  return name.startsWith("/") || /^[a-zA-Z]:/.test(name) || name.startsWith("//");
}

const MACRO_NAMES = new Set(["vbaproject.bin", "vbaproject.bin.bak"]);
const MACRO_EXT = new Set([".pptm", ".xlsm", ".potm", ".xltm", ".ppsm"]);
const EXTERNAL_HINTS = ["http://", "https://", "file://", "ftp://"];

export type InspectedZip = {
  entries: ZipFileEntry[];
  names: string[];
};

/** Inspect a PPTX/XLSX zip without trusting compression ratios. */
export function inspectOfficeZip(buffer: Buffer, options: { kind?: "pptx" | "xlsx" | "any" } = {}): InspectedZip {
  if (buffer.length > STUDIO_LIMITS.maxZipBytes) {
    throw new StudioError("too_large", `Archives must be at most ${STUDIO_LIMITS.maxZipBytes} bytes.`, 413);
  }
  if (buffer.length < 22) throw new StudioError("invalid_zip", "The archive is not a valid zip file.");
  const eocd = findEocd(buffer);
  const count = u16(buffer, eocd + 10);
  const cdSize = u32(buffer, eocd + 12);
  const cdOffset = u32(buffer, eocd + 16);
  if (count > STUDIO_LIMITS.maxZipEntries) {
    throw new StudioError("too_many_files", `Archives may contain at most ${STUDIO_LIMITS.maxZipEntries} entries.`, 413);
  }
  if (cdOffset + cdSize > buffer.length) throw new StudioError("invalid_zip", "The archive central directory is truncated.");

  type Central = {
    name: string;
    method: number;
    localOffset: number;
    compressed: number;
    uncompressed: number;
    symlink: boolean;
  };
  const centrals: Central[] = [];
  let cursor = cdOffset;
  let totalUncompressed = 0;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > buffer.length || u32(buffer, cursor) !== CENTRAL_SIG) {
      throw new StudioError("invalid_zip", "The archive central directory is corrupt.");
    }
    const method = u16(buffer, cursor + 10);
    const compressed = u32(buffer, cursor + 20);
    const uncompressed = u32(buffer, cursor + 24);
    const nameLen = u16(buffer, cursor + 28);
    const extraLen = u16(buffer, cursor + 30);
    const commentLen = u16(buffer, cursor + 32);
    const externalAttrs = u32(buffer, cursor + 38);
    const localOffset = u32(buffer, cursor + 42);
    const name = assertSafeName(buffer.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8"));
    const mode = (externalAttrs >>> 16) & 0xffff;
    const symlink = (mode & S_IFMT) === S_IFLNK;
    if (symlink) throw new StudioError("invalid_zip", "Archives must not contain symlinks.");
    if (method !== 0 && method !== 8) {
      throw new StudioError("invalid_zip", "Only store and deflate compression are allowed.");
    }
    if (uncompressed > 0 && compressed > 0 && uncompressed / compressed > STUDIO_LIMITS.maxZipRatio) {
      throw new StudioError("zip_bomb", "The archive compression ratio is too high.", 413);
    }
    totalUncompressed += uncompressed;
    if (totalUncompressed > STUDIO_LIMITS.maxZipUncompressedBytes) {
      throw new StudioError("zip_bomb", "The archive is too large uncompressed.", 413);
    }
    const base = name.split("/").pop()?.toLowerCase() ?? "";
    if (MACRO_NAMES.has(base) || MACRO_EXT.has(pathExt(name))) {
      throw new StudioError("macros_forbidden", "Macro-enabled Office files are not allowed.");
    }
    if (name.toLowerCase().includes("encryptioninfo") || name.toLowerCase().includes("encryptedpackage")) {
      throw new StudioError("encrypted_archive", "Encrypted Office files are not allowed.");
    }
    centrals.push({ name, method, localOffset, compressed, uncompressed, symlink });
    cursor += 46 + nameLen + extraLen + commentLen;
  }

  const entries: ZipFileEntry[] = [];
  for (const central of centrals) {
    if (central.name.endsWith("/")) continue;
    const local = central.localOffset;
    if (local + 30 > buffer.length || u32(buffer, local) !== LOCAL_SIG) {
      throw new StudioError("invalid_zip", "A local file header is corrupt.");
    }
    const nameLen = u16(buffer, local + 26);
    const extraLen = u16(buffer, local + 28);
    const dataStart = local + 30 + nameLen + extraLen;
    const compressedBuf = buffer.subarray(dataStart, dataStart + central.compressed);
    let data: Buffer;
    if (central.method === 0) data = Buffer.from(compressedBuf);
    else {
      try {
        data = inflateRawSync(compressedBuf, { maxOutputLength: central.uncompressed || STUDIO_LIMITS.maxZipUncompressedBytes });
      } catch {
        throw new StudioError("zip_bomb", "The archive could not be inflated within limits.", 413);
      }
    }
    if (data.length > central.uncompressed && central.uncompressed > 0) {
      throw new StudioError("zip_bomb", "Inflated size exceeds the declared size.", 413);
    }
    const textPreview = data.length < 64 * 1024 ? data.toString("utf8") : "";
    if (options.kind !== "any") {
      for (const hint of EXTERNAL_HINTS) {
        if (textPreview.includes(hint) && /TargetMode\s*=\s*"External"|oleObject|externalLink/i.test(textPreview)) {
          throw new StudioError("external_relationship", "External relationships in Office files are not allowed.");
        }
      }
    }
    entries.push({ name: central.name, data, uncompressed: data.length });
  }
  return { entries, names: centrals.map((c) => c.name) };
}

function pathExt(name: string): string {
  const base = name.split("/").pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot >= 0 ? base.slice(dot).toLowerCase() : "";
}

export function zipEntry(archive: InspectedZip, name: string): Buffer | undefined {
  const found = archive.entries.find((entry) => entry.name === name || entry.name.endsWith(`/${name}`));
  return found?.data;
}
