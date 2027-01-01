import { StudioError } from "./errors.js";
import { STUDIO_LIMITS } from "./limits.js";
import { commandAvailable, spawnArgv } from "./spawn.js";
import { flagEnabled } from "./metrics.js";
import path from "node:path";

export type ImageInfo = {
  width: number;
  height: number;
  format: string;
  size: number;
  hasExif: boolean;
  megapixels: number;
};

export type ImageTransform = {
  width?: number;
  height?: number;
  crop?: { left: number; top: number; width: number; height: number };
  format?: "jpeg" | "png" | "webp" | "avif";
  quality?: number;
  thumbnail?: boolean;
  watermark?: string;
  stripMeta?: boolean;
};

function assertDim(n: number, label: string): number {
  if (!Number.isFinite(n) || n < 1 || n > STUDIO_LIMITS.maxImageEdge) {
    throw new StudioError("image_too_large", `${label} must be between 1 and ${STUDIO_LIMITS.maxImageEdge} px.`, 413);
  }
  return Math.floor(n);
}

export async function inspectImage(file: string, size: number): Promise<ImageInfo> {
  if (size > STUDIO_LIMITS.maxImageBytes) throw new StudioError("too_large", "The image is too large.", 413);
  const sharp = (await import("sharp")).default;
  let meta;
  try {
    meta = await sharp(file, { limitInputPixels: STUDIO_LIMITS.maxImagePixels, failOn: "error", sequentialRead: true }).metadata();
  } catch (err) {
    const msg = err instanceof Error ? err.message : "invalid";
    if (/exceed|pixel|memory|limit/i.test(msg)) throw new StudioError("image_too_large", "The image exceeds the pixel limit.", 413);
    throw new StudioError("invalid_image", "The file is not a valid image.");
  }
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (width > STUDIO_LIMITS.maxImageEdge || height > STUDIO_LIMITS.maxImageEdge) {
    throw new StudioError("image_too_large", "Image dimensions are too large.", 413);
  }
  const megapixels = (width * height) / 1_000_000;
  if (width * height > STUDIO_LIMITS.maxImagePixels) {
    throw new StudioError("image_too_large", "The image exceeds the pixel limit.", 413);
  }
  const hasExif = Boolean(meta.exif && meta.exif.length > 0) || Boolean(meta.icc);
  return { width, height, format: meta.format ?? "unknown", size, hasExif, megapixels };
}

export async function transformImage(inputPath: string, outputPath: string, op: ImageTransform): Promise<ImageInfo> {
  const sharp = (await import("sharp")).default;
  const info = await inspectImage(inputPath, (await import("node:fs")).statSync(inputPath).size);
  let pipeline = sharp(inputPath, {
    limitInputPixels: STUDIO_LIMITS.maxImagePixels,
    failOn: "error",
    sequentialRead: true,
  }).rotate();
  if (op.crop) {
    pipeline = pipeline.extract({
      left: Math.max(0, Math.floor(op.crop.left)),
      top: Math.max(0, Math.floor(op.crop.top)),
      width: assertDim(op.crop.width, "crop width"),
      height: assertDim(op.crop.height, "crop height"),
    });
  }
  if (op.thumbnail) {
    pipeline = pipeline.resize({
      width: Math.min(op.width ?? 256, 256),
      height: Math.min(op.height ?? 256, 256),
      fit: "inside",
      withoutEnlargement: true,
    });
  } else if (op.width || op.height) {
    pipeline = pipeline.resize({
      width: op.width ? assertDim(op.width, "width") : undefined,
      height: op.height ? assertDim(op.height, "height") : undefined,
      fit: "inside",
      withoutEnlargement: false,
    });
  }
  if (op.watermark) {
    const text = op.watermark.slice(0, 80).replace(/[<>&]/g, "");
    const w = Math.max(16, Math.min(info.width, 400));
    const h = Math.max(12, Math.min(info.height, 48));
    const font = Math.max(8, Math.min(24, Math.floor(h * 0.5)));
    const svg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><text x="4" y="${Math.max(10, h - 8)}" font-size="${font}" fill="#ffffff" stroke="#000000" stroke-width="0.6">${text}</text></svg>`,
    );
    pipeline = pipeline.composite([{ input: svg, gravity: "southeast" }]);
  }
  const format = op.format ?? (path.extname(outputPath).slice(1) as ImageTransform["format"]) ?? "png";
  const quality = Math.min(Math.max(op.quality ?? 80, 1), 100);
  if (format === "jpeg") pipeline = pipeline.jpeg({ quality, mozjpeg: true });
  else if (format === "webp") pipeline = pipeline.webp({ quality });
  else if (format === "avif") pipeline = pipeline.avif({ quality });
  else pipeline = pipeline.png({ compressionLevel: 9 });
  // Default sharp output strips EXIF; stripMeta is therefore always applied.
  void op.stripMeta;
  await pipeline.toFile(outputPath);
  const { statSync } = await import("node:fs");
  return inspectImage(outputPath, statSync(outputPath).size);
}

export async function stripImageMeta(inputPath: string, outputPath: string): Promise<ImageInfo> {
  return transformImage(inputPath, outputPath, { stripMeta: true, format: "png" });
}

export async function removeImageBackground(inputPath: string, outputPath: string, workDir: string): Promise<void> {
  if (!flagEnabled("DEVSPACE_STUDIO_BG_REMOVE")) {
    throw new StudioError("unsupported_conversion", "Background removal is disabled.", 400);
  }
  if (!(await commandAvailable("rembg"))) {
    throw new StudioError("unsupported_conversion", "rembg is not installed.", 400);
  }
  const result = await spawnArgv("rembg", ["i", inputPath, outputPath], { timeoutMs: 60_000, cwd: workDir });
  if (result.timedOut) throw new StudioError("timeout", "Background removal timed out.", 500);
  if (result.code !== 0) throw new StudioError("bg_remove_failed", "rembg failed.", 400);
}
