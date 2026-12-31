import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { compileTimeline, ffmpegArgvLooksSafe, generateSyntheticClip, runFfprobe, summariseProbe } from "./ffmpeg.js";
import { emptyTimeline, parseTimeline } from "./timeline.js";
import { commandAvailable, spawnArgv } from "./spawn.js";

test("timeline parser rejects remote URLs and concat playlists", () => {
  const base = emptyTimeline("16:9");
  assert.throws(() => parseTimeline({ ...base, video: [{ id: "c1", src: "https://x/a.mp4", inMs: 0, outMs: 1000 }] }));
  assert.throws(() => parseTimeline({ ...base, video: [{ id: "c1", src: "concat:a.mp4", inMs: 0, outMs: 1000 }] }));
  assert.throws(() => parseTimeline({ ...base, video: [{ id: "c1", src: "/workspaces/a.m3u8", inMs: 0, outMs: 1000 }] }));
});

test("C1 golden: two clips plus a title render with expected duration and streams", async (t) => {
  if (!(await commandAvailable("ffmpeg"))) {
    t.skip("ffmpeg is not installed");
    return;
  }
  const dir = await mkdtemp(path.join(os.tmpdir(), "studio-ff-"));
  const clip1 = path.join(dir, "c1.mp4");
  const clip2 = path.join(dir, "c2.mp4");
  await generateSyntheticClip(clip1, 2);
  await generateSyntheticClip(clip2, 2);
  const timeline = parseTimeline({
    schemaVersion: 1,
    width: 320,
    height: 240,
    fps: 30,
    video: [
      { id: "c1", src: "/workspaces/c1.mp4", inMs: 0, outMs: 2000, fit: "contain", speed: 1, volume: 1 },
      { id: "c2", src: "/workspaces/c2.mp4", inMs: 0, outMs: 2000, fit: "contain", speed: 1, volume: 1 },
    ],
    audio: [],
    overlays: [{ id: "t1", type: "title", text: "Product demo; rm -rf /", startMs: 0, endMs: 1000, position: "center" }],
    captions: [],
  });
  const out = path.join(dir, "out.mp4");
  const plan = await compileTimeline({
    timeline,
    workDir: dir,
    outputPath: out,
    inputs: [
      { id: "c1", absPath: clip1 },
      { id: "c2", absPath: clip2 },
    ],
  });
  assert.equal(ffmpegArgvLooksSafe(plan.argv), true);
  assert.ok(!plan.argv.some((a) => a.includes("rm -rf")));
  const started = Date.now();
  const spawned = spawnArgv("ffmpeg", plan.argv, { timeoutMs: 60_000, cwd: dir });
  let peakRss = 0;
  const pid = spawned.child?.pid;
  const sampler = setInterval(() => {
    if (!pid) return;
    try {
      const status = readFileSync(`/proc/${pid}/status`, "utf8");
      const match = status.match(/VmHWM:\s+(\d+)\s+kB/);
      if (match) peakRss = Math.max(peakRss, Number(match[1]) * 1024);
    } catch {
      // process already exited
    }
  }, 15);
  const result = await spawned;
  clearInterval(sampler);
  assert.equal(result.timedOut, false);
  assert.equal(result.code, 0, result.stderr);
  const wallMs = Date.now() - started;
  const probe = summariseProbe(await runFfprobe(out));
  const frame = 1 / 30;
  assert.ok(probe.hasVideo && probe.hasAudio);
  assert.ok(Math.abs(probe.durationSec - 4) <= frame + 0.15, `duration ${probe.durationSec}`);
  assert.ok(wallMs < 60_000, `wall ${wallMs}ms`);
  assert.ok(peakRss < 256 * 1024 * 1024, `ffmpeg peak RSS ${peakRss}`);
  console.log(`video golden wallMs=${wallMs} duration=${probe.durationSec} ffmpegPeakRss=${peakRss}`);
});
