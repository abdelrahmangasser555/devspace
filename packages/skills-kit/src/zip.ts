import { inflateRawSync, deflateRawSync } from "node:zlib";
import { crc32 } from "./crc32.js";
import { SKILL_LIMITS } from "./limits.js";
import { isSafeRelativePath } from "./sanitise.js";
import { SkillError } from "./types.js";

const S_IFLNK = 0xa000;
const S_IFMT = 0xf000;
const UNIX_MADE_BY = 3;

export type ZipEntry = {
  name: string;
  data: Buffer;
  symlink?: boolean;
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
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) return i;
  }
  throw new SkillError("invalid_zip", "The archive is not a valid zip file.");
}

function isSymlink(_madeBy: number, externalAttrs: number): boolean {
  const mode = (externalAttrs >>> 16) & 0xffff;
  return (mode & S_IFMT) === S_IFLNK;
}

function assertSafeName(name: string): string {
  const normalised = name.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!normalised || normalised.endsWith("/")) return normalised;
  if (normalised.includes("\0") || !isSafeRelativePath(normalised)) {
    throw new SkillError("zip_slip", "The archive contains a path that escapes the skill folder.");
  }
  return normalised;
}

function stripCommonRoot(names: string[]): string | null {
  const files = names.filter((name) => name && !name.endsWith("/"));
  if (files.length === 0) return null;
  const first = files[0].split("/")[0];
  if (!first) return null;
  if (files.every((name) => name === first || name.startsWith(`${first}/`))) {
    const hasSkillAtRoot = files.some((name) => name === "SKILL.md" || name.toLowerCase() === "skill.md");
    if (hasSkillAtRoot) return null;
    return first;
  }
  return null;
}

/** Read a zip into a map of relative text files. Rejects zip-slip, symlinks, and oversize archives. */
export function unzipSkillArchive(buffer: Buffer): Record<string, string> {
  if (buffer.length > SKILL_LIMITS.maxZipBytes) {
    throw new SkillError("too_large", `Zip uploads must be at most ${SKILL_LIMITS.maxZipBytes} bytes.`);
  }
  if (buffer.length < 22) throw new SkillError("invalid_zip", "The archive is not a valid zip file.");
  const eocd = findEocd(buffer);
  const count = u16(buffer, eocd + 10);
  const cdSize = u32(buffer, eocd + 12);
  const cdOffset = u32(buffer, eocd + 16);
  if (count > SKILL_LIMITS.maxFiles) {
    throw new SkillError("too_many_files", `A skill may contain at most ${SKILL_LIMITS.maxFiles} files.`);
  }
  if (cdOffset + cdSize > buffer.length) throw new SkillError("invalid_zip", "The archive central directory is truncated.");

  type Central = { name: string; method: number; localOffset: number; compressed: number; uncompressed: number; symlink: boolean };
  const centrals: Central[] = [];
  let cursor = cdOffset;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > buffer.length || u32(buffer, cursor) !== 0x02014b50) {
      throw new SkillError("invalid_zip", "The archive central directory is corrupt.");
    }
    const madeBy = u16(buffer, cursor + 4);
    const method = u16(buffer, cursor + 10);
    const compressed = u32(buffer, cursor + 20);
    const uncompressed = u32(buffer, cursor + 24);
    const nameLen = u16(buffer, cursor + 28);
    const extraLen = u16(buffer, cursor + 30);
    const commentLen = u16(buffer, cursor + 32);
    const external = u32(buffer, cursor + 38);
    const localOffset = u32(buffer, cursor + 42);
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8");
    cursor += 46 + nameLen + extraLen + commentLen;
    centrals.push({
      name,
      method,
      localOffset,
      compressed,
      uncompressed,
      symlink: isSymlink(madeBy, external),
    });
  }

  const names = centrals.map((entry) => entry.name.replace(/\\/g, "/"));
  const root = stripCommonRoot(names);
  const files: Record<string, string> = {};
  let unzipped = 0;

  for (const entry of centrals) {
    const rawName = entry.name.replace(/\\/g, "/");
    if (!rawName || rawName.endsWith("/")) continue;
    if (entry.symlink) throw new SkillError("symlink_rejected", "Archives must not contain symbolic links.");
    if (entry.method !== 0 && entry.method !== 8) {
      throw new SkillError("invalid_zip", "Only store and deflate compression are allowed.");
    }
    if (entry.uncompressed > SKILL_LIMITS.maxFileBytes) {
      throw new SkillError("too_large", `Each file must be at most ${SKILL_LIMITS.maxFileBytes} bytes.`);
    }
    unzipped += entry.uncompressed;
    if (unzipped > SKILL_LIMITS.maxUnzippedBytes) {
      throw new SkillError("too_large", `Unzipped skills must be at most ${SKILL_LIMITS.maxUnzippedBytes} bytes.`);
    }
    const local = entry.localOffset;
    if (local + 30 > buffer.length || u32(buffer, local) !== 0x04034b50) {
      throw new SkillError("invalid_zip", "A zip local header is corrupt.");
    }
    const nameLen = u16(buffer, local + 26);
    const extraLen = u16(buffer, local + 28);
    const dataStart = local + 30 + nameLen + extraLen;
    const dataEnd = dataStart + entry.compressed;
    if (dataEnd > buffer.length) throw new SkillError("invalid_zip", "A zip file entry is truncated.");
    const compressed = buffer.subarray(dataStart, dataEnd);
    const data = entry.method === 8 ? inflateRawSync(compressed) : Buffer.from(compressed);
    if (data.length !== entry.uncompressed && entry.uncompressed !== 0) {
      // Some writers leave uncompressed=0 with a data descriptor; still cap size.
      if (data.length > SKILL_LIMITS.maxFileBytes) {
        throw new SkillError("too_large", `Each file must be at most ${SKILL_LIMITS.maxFileBytes} bytes.`);
      }
    }
    let name = assertSafeName(rawName);
    if (root && (name === root || name.startsWith(`${root}/`))) name = name.slice(root.length + 1);
    if (!name) continue;
    assertSafeName(name);
    files[name] = data.toString("utf8");
  }
  if (Object.keys(files).length === 0) throw new SkillError("empty_skill", "The archive did not contain any skill files.");
  if (Object.keys(files).length > SKILL_LIMITS.maxFiles) {
    throw new SkillError("too_many_files", `A skill may contain at most ${SKILL_LIMITS.maxFiles} files.`);
  }
  return files;
}

/** Build a zip. Test helper and upload fixture factory. `allowUnsafeName` is only for zip-slip tests. */
export function buildZip(entries: ZipEntry[], options: { unixSymlink?: boolean; allowUnsafeName?: boolean } = {}): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const data = entry.data;
    const compressed = deflateRawSync(data);
    const crc = crc32(data);
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    locals.push(local, compressed);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    const madeBy = options.unixSymlink || entry.symlink ? (UNIX_MADE_BY << 8) | 20 : 20;
    central.writeUInt16LE(madeBy, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    const mode = entry.symlink || options.unixSymlink ? (S_IFLNK | 0o777) : 0o100644;
    central.writeUInt32LE(((mode & 0xffff) * 0x10000) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centrals.push(central);
    offset += local.length + compressed.length;
  }
  const cd = Buffer.concat(centrals);
  const cdOffset = offset;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}
