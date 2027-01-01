import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import test from "node:test";
import { StudioError } from "./errors.js";
import { inspectOfficeZip } from "./zip-guard.js";
import { ffmpegArgvLooksSafe } from "./ffmpeg.js";

function zipWith(files: Array<{ name: string; data: Buffer; uncompressed?: number }>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name);
    const compressed = file.data;
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(1, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(file.uncompressed ?? compressed.length, 22);
    local.writeUInt16LE(name.length, 26);
    name.copy(local, 30);
    locals.push(local, compressed);
    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(1, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(file.uncompressed ?? compressed.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centrals.push(central);
    offset += local.length + compressed.length;
  }
  const centralDir = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralDir, eocd]);
}

test("zip-slip and macros are rejected", () => {
  assert.throws(() => inspectOfficeZip(zipWith([{ name: "../evil.txt", data: Buffer.from("x") }])), StudioError);
  assert.throws(() => inspectOfficeZip(zipWith([{ name: "xl/vbaProject.bin", data: Buffer.from("x") }])), StudioError);
});

test("zip bombs with a huge declared uncompressed size are rejected", () => {
  const tiny = deflateRawSync(Buffer.alloc(16, 1));
  assert.throws(
    () => inspectOfficeZip(zipWith([{ name: "xl/huge.xml", data: tiny, uncompressed: 80 * 1024 * 1024 }])),
    StudioError,
  );
});

test("ffmpeg argv compiler never interpolates shell or protocols", () => {
  const argv = [
    "-nostdin",
    "-protocol_whitelist",
    "file",
    "-filter_complex",
    "[0:v]scale=320:240[v]",
    "-i",
    "/tmp/a.mp4",
  ];
  assert.equal(ffmpegArgvLooksSafe(argv), true);
  assert.equal(ffmpegArgvLooksSafe(["-filter_complex", "movie=https://x"]), false);
  assert.equal(ffmpegArgvLooksSafe(["-filter_complex", "concat:file"]), false);
});
