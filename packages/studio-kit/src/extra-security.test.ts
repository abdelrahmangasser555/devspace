import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { StudioError } from "./errors.js";
import { inspectOfficeZip } from "./zip-guard.js";
import { assertSafeDuckSql } from "./sql-guard.js";
import { assertLocalFileSrc } from "./media-src.js";
import { extractPdfText, inspectDocxOrThrow } from "./documents.js";
import { transformImage, inspectImage } from "./images-engine.js";
import { queryDataFile } from "./data.js";
import { trimAudio } from "./audio-engine.js";
import { STUDIO_LIMITS } from "./limits.js";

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

test("X9 local src rejects remote URLs and concat", () => {
  assert.throws(() => assertLocalFileSrc("https://evil.example/a.pdf"), StudioError);
  assert.throws(() => assertLocalFileSrc("concat:file"), StudioError);
  assert.throws(() => assertLocalFileSrc("file:///etc/passwd"), StudioError);
  assert.equal(assertLocalFileSrc("/workspaces/a.pdf"), "/workspaces/a.pdf");
});

test("X9 zip bomb DOCX is rejected", async () => {
  const tiny = deflateRawSync(Buffer.alloc(16, 1));
  const bomb = zipWith([{ name: "word/document.xml", data: tiny, uncompressed: 80 * 1024 * 1024 }]);
  assert.throws(() => inspectOfficeZip(bomb, { kind: "any" }), StudioError);
  await assert.rejects(() => inspectDocxOrThrow(bomb), StudioError);
});

test("X9 malformed PDF is rejected", async () => {
  await assert.rejects(() => extractPdfText(Buffer.from("not a pdf")), StudioError);
});

test("X9 DuckDB cannot COPY, ATTACH, or httpfs", () => {
  assert.throws(() => assertSafeDuckSql("COPY input TO '/tmp/x'"), StudioError);
  assert.throws(() => assertSafeDuckSql("ATTACH '/etc/passwd' AS p"), StudioError);
  assert.throws(() => assertSafeDuckSql("LOAD httpfs"), StudioError);
  assert.throws(() => assertSafeDuckSql("SELECT * FROM read_csv('/workspaces/../etc/passwd')"), StudioError);
  assert.throws(() => assertSafeDuckSql("SELECT * FROM input; DROP TABLE input"), StudioError);
});

test("X9 DuckDB locked connection rejects COPY TO", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "duck-sec-"));
  const csv = path.join(dir, "a.csv");
  await writeFile(csv, "a,b\n1,2\n");
  await assert.rejects(() => queryDataFile(csv, dir, "COPY input TO '/tmp/out.csv'"), StudioError);
  await assert.rejects(() => queryDataFile(csv, dir, "SELECT * FROM read_csv_auto('/etc/passwd')"), StudioError);
});

test("X9 image edge and pixel limits", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "img-sec-"));
  const sharp = (await import("sharp")).default;
  const src = path.join(dir, "ok.png");
  await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toFile(src);
  await assert.rejects(
    () => transformImage(src, path.join(dir, "huge.jpg"), { width: STUDIO_LIMITS.maxImageEdge + 1, format: "jpeg" }),
    StudioError,
  );
  const info = await inspectImage(src, 100);
  assert.ok(info.width * info.height < STUDIO_LIMITS.maxImagePixels);
});

test("X9 malformed audio is rejected", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "aud-sec-"));
  const junk = path.join(dir, "x.wav");
  await writeFile(junk, Buffer.from("RIFF....not audio"));
  await assert.rejects(() => trimAudio(junk, path.join(dir, "out.wav"), 0, 500), StudioError);
});
