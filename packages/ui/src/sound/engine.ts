/**
 * Procedural Web Audio sound haptics. No audio files: every sound is
 * synthesized, so it is offline-ready and adds no network requests.
 * Sounds only start after a user gesture (browser autoplay policy) and are a
 * safe no-op when Web Audio is unavailable (SSR, headless without audio).
 */

export type HapticKind =
  | "hover"
  | "click"
  | "windowOpen"
  | "windowClose"
  | "toggleOn"
  | "toggleOff"
  | "powerStep"
  | "widgetDrop"
  | "success"
  | "error"
  | "themeSwitch"
  | "turbineBoot";

export type SoundProfileId = "mechanical" | "paper" | "glass";
export type SoundProfileSetting = "auto" | SoundProfileId;

type Tone = {
  freq: number;
  to?: number;
  dur: number;
  type?: OscillatorType;
  gain?: number;
  delay?: number;
  attack?: number;
};

type Noise = {
  dur: number;
  gain?: number;
  delay?: number;
  /** Band-pass center frequency. */
  freq: number;
  q?: number;
  sweepTo?: number;
};

type Voice = { tones?: Tone[]; noise?: Noise[] };

type Profile = Record<HapticKind, Voice>;

const mechanical: Profile = {
  hover: { tones: [{ freq: 2400, dur: 0.018, type: "square", gain: 0.05 }] },
  click: {
    noise: [{ dur: 0.03, freq: 3200, q: 1.2, gain: 0.35 }],
    tones: [{ freq: 180, to: 90, dur: 0.05, type: "triangle", gain: 0.35, delay: 0.004 }],
  },
  windowOpen: {
    noise: [{ dur: 0.22, freq: 600, sweepTo: 2600, q: 0.8, gain: 0.16 }],
    tones: [{ freq: 320, to: 640, dur: 0.18, type: "sine", gain: 0.12 }],
  },
  windowClose: {
    noise: [{ dur: 0.16, freq: 2200, sweepTo: 500, q: 0.8, gain: 0.14 }],
    tones: [{ freq: 420, to: 180, dur: 0.14, type: "sine", gain: 0.12 }],
  },
  toggleOn: {
    noise: [{ dur: 0.025, freq: 2800, gain: 0.3 }],
    tones: [{ freq: 520, dur: 0.05, type: "square", gain: 0.08, delay: 0.03 }, { freq: 780, dur: 0.05, type: "square", gain: 0.07, delay: 0.06 }],
  },
  toggleOff: {
    noise: [{ dur: 0.025, freq: 2200, gain: 0.3 }],
    tones: [{ freq: 700, dur: 0.05, type: "square", gain: 0.07, delay: 0.03 }, { freq: 440, dur: 0.05, type: "square", gain: 0.07, delay: 0.06 }],
  },
  powerStep: { tones: [{ freq: 600, dur: 0.035, type: "square", gain: 0.07 }], noise: [{ dur: 0.015, freq: 4000, gain: 0.12 }] },
  widgetDrop: {
    noise: [{ dur: 0.04, freq: 1800, gain: 0.3 }],
    tones: [{ freq: 140, to: 70, dur: 0.09, type: "triangle", gain: 0.4 }],
  },
  success: {
    tones: [
      { freq: 660, dur: 0.08, type: "triangle", gain: 0.16 },
      { freq: 880, dur: 0.08, type: "triangle", gain: 0.16, delay: 0.07 },
      { freq: 1320, dur: 0.14, type: "triangle", gain: 0.14, delay: 0.14 },
    ],
  },
  error: {
    tones: [
      { freq: 220, dur: 0.09, type: "sawtooth", gain: 0.12 },
      { freq: 165, dur: 0.14, type: "sawtooth", gain: 0.12, delay: 0.09 },
    ],
  },
  themeSwitch: {
    noise: [{ dur: 0.18, freq: 900, sweepTo: 3000, q: 1, gain: 0.12 }],
    tones: [{ freq: 440, to: 880, dur: 0.16, type: "triangle", gain: 0.1 }],
  },
  turbineBoot: {
    noise: [
      { dur: 0.55, freq: 120, sweepTo: 480, q: 0.5, gain: 0.22, delay: 0 },
      { dur: 2.8, freq: 280, sweepTo: 980, q: 0.85, gain: 0.16, delay: 0.35 },
      { dur: 2.2, freq: 520, sweepTo: 1600, q: 1.1, gain: 0.12, delay: 1.1 },
    ],
    tones: [
      { freq: 42, to: 78, dur: 0.9, type: "sine", gain: 0.14, attack: 0.08 },
      { freq: 68, to: 132, dur: 2.4, type: "triangle", gain: 0.09, delay: 0.2, attack: 0.12 },
      { freq: 96, to: 210, dur: 2.8, type: "sine", gain: 0.06, delay: 0.9, attack: 0.2 },
    ],
  },
};

const paper: Profile = {
  hover: { noise: [{ dur: 0.02, freq: 5200, q: 0.7, gain: 0.06 }] },
  click: { noise: [{ dur: 0.05, freq: 2400, q: 0.6, gain: 0.32 }], tones: [{ freq: 260, to: 160, dur: 0.04, type: "sine", gain: 0.12 }] },
  windowOpen: { noise: [{ dur: 0.26, freq: 1400, sweepTo: 3600, q: 0.5, gain: 0.18 }] },
  windowClose: { noise: [{ dur: 0.2, freq: 3000, sweepTo: 1100, q: 0.5, gain: 0.16 }] },
  toggleOn: { noise: [{ dur: 0.04, freq: 3000, q: 0.6, gain: 0.28 }], tones: [{ freq: 900, dur: 0.04, type: "sine", gain: 0.06, delay: 0.03 }] },
  toggleOff: { noise: [{ dur: 0.05, freq: 1800, q: 0.6, gain: 0.26 }] },
  powerStep: { noise: [{ dur: 0.03, freq: 3600, q: 0.8, gain: 0.2 }], tones: [{ freq: 700, dur: 0.03, type: "sine", gain: 0.05 }] },
  widgetDrop: { noise: [{ dur: 0.07, freq: 1600, q: 0.5, gain: 0.34 }], tones: [{ freq: 180, to: 120, dur: 0.06, type: "sine", gain: 0.14 }] },
  success: {
    tones: [
      { freq: 784, dur: 0.1, type: "sine", gain: 0.14 },
      { freq: 988, dur: 0.1, type: "sine", gain: 0.14, delay: 0.09 },
      { freq: 1175, dur: 0.18, type: "sine", gain: 0.12, delay: 0.18 },
    ],
    noise: [{ dur: 0.05, freq: 2600, gain: 0.1 }],
  },
  error: { noise: [{ dur: 0.12, freq: 900, q: 0.5, gain: 0.3 }], tones: [{ freq: 196, dur: 0.12, type: "sine", gain: 0.1 }] },
  themeSwitch: { noise: [{ dur: 0.3, freq: 1800, sweepTo: 4200, q: 0.4, gain: 0.2 }] },
  turbineBoot: { noise: [{ dur: 0.5, freq: 400, sweepTo: 1800, q: 0.5, gain: 0.12 }] },
};

const glass: Profile = {
  hover: { tones: [{ freq: 3200, dur: 0.03, type: "sine", gain: 0.035 }] },
  click: { tones: [{ freq: 1320, to: 1180, dur: 0.09, type: "sine", gain: 0.16 }], noise: [{ dur: 0.012, freq: 5000, gain: 0.08 }] },
  windowOpen: { tones: [{ freq: 660, to: 990, dur: 0.28, type: "sine", gain: 0.12, attack: 0.04 }] },
  windowClose: { tones: [{ freq: 880, to: 520, dur: 0.24, type: "sine", gain: 0.11, attack: 0.02 }] },
  toggleOn: { tones: [{ freq: 1046, dur: 0.12, type: "sine", gain: 0.14 }, { freq: 1568, dur: 0.16, type: "sine", gain: 0.08, delay: 0.05 }] },
  toggleOff: { tones: [{ freq: 880, dur: 0.12, type: "sine", gain: 0.12 }, { freq: 587, dur: 0.16, type: "sine", gain: 0.08, delay: 0.05 }] },
  powerStep: { tones: [{ freq: 1200, dur: 0.06, type: "sine", gain: 0.09 }] },
  widgetDrop: { tones: [{ freq: 740, to: 700, dur: 0.16, type: "sine", gain: 0.16 }] },
  success: {
    tones: [
      { freq: 880, dur: 0.22, type: "sine", gain: 0.12 },
      { freq: 1108, dur: 0.24, type: "sine", gain: 0.11, delay: 0.1 },
      { freq: 1318, dur: 0.34, type: "sine", gain: 0.1, delay: 0.2 },
    ],
  },
  error: { tones: [{ freq: 330, dur: 0.2, type: "sine", gain: 0.14 }, { freq: 311, dur: 0.24, type: "sine", gain: 0.1, delay: 0.08 }] },
  themeSwitch: { tones: [{ freq: 784, to: 1175, dur: 0.3, type: "sine", gain: 0.1, attack: 0.05 }] },
  turbineBoot: { tones: [{ freq: 120, to: 420, dur: 1.2, type: "sine", gain: 0.08, attack: 0.08 }] },
};

export const SOUND_PROFILES: Record<SoundProfileId, Profile> = { mechanical, paper, glass };

export function profileForTheme(themeId: string): SoundProfileId {
  if (themeId === "sketchbook") return "paper";
  if (themeId === "studio") return "glass";
  return "mechanical";
}

export function resolveSoundProfile(setting: SoundProfileSetting | undefined, themeId: string): SoundProfileId {
  if (setting && setting !== "auto") return setting;
  return profileForTheme(themeId);
}

type AudioContextCtor = typeof AudioContext;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let unlocked = false;
let noiseBuffer: AudioBuffer | null = null;

const settings = {
  enabled: true,
  volume: 0.6,
  profile: "mechanical" as SoundProfileId,
};

export function configureSoundHaptics(next: { enabled?: boolean; volume?: number; profile?: SoundProfileId }) {
  if (next.enabled !== undefined) settings.enabled = next.enabled;
  if (next.volume !== undefined) settings.volume = Math.max(0, Math.min(1, next.volume));
  if (next.profile !== undefined) settings.profile = next.profile;
  if (master && ctx) master.gain.setTargetAtTime(settings.volume, ctx.currentTime, 0.01);
}

export function getSoundHapticsSettings() {
  return { ...settings };
}

function getContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (ctx) return ctx;
  const ctor: AudioContextCtor | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
  if (!ctor) return null;
  try {
    ctx = new ctor({ latencyHint: "interactive" });
    master = ctx.createGain();
    master.gain.value = settings.volume;
    master.connect(ctx.destination);
  } catch {
    ctx = null;
  }
  return ctx;
}

/** Call from a user gesture to satisfy autoplay policies. Safe to call often. */
export function unlockSoundHaptics() {
  const audio = getContext();
  if (!audio) return;
  if (audio.state === "suspended") void audio.resume().catch(() => undefined);
  unlocked = true;
}

/** Resume the audio graph when allowed; used for boot sequence playback. */
export async function ensureSoundHapticsReady(): Promise<boolean> {
  unlockSoundHaptics();
  const audio = getContext();
  if (!audio || !master) return false;
  if (audio.state === "suspended") {
    try {
      await audio.resume();
    } catch {
      return false;
    }
  }
  return audio.state === "running";
}

export function installSoundHapticsUnlock() {
  if (typeof window === "undefined") return () => undefined;
  const onGesture = () => unlockSoundHaptics();
  window.addEventListener("pointerdown", onGesture, { passive: true });
  window.addEventListener("keydown", onGesture, { passive: true });
  return () => {
    window.removeEventListener("pointerdown", onGesture);
    window.removeEventListener("keydown", onGesture);
  };
}

function getNoise(audio: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === audio.sampleRate) return noiseBuffer;
  const length = Math.floor(audio.sampleRate * 0.5);
  const buffer = audio.createBuffer(1, length, audio.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  noiseBuffer = buffer;
  return buffer;
}

let lastHover = 0;

/**
 * Play a haptic sound. `step` (0–1) raises the pitch of `powerStep` as a
 * power-bar quota is dragged higher.
 */
export function playHaptic(kind: HapticKind, options?: { step?: number; profile?: SoundProfileId; force?: boolean }) {
  if ((!settings.enabled || settings.volume <= 0) && !options?.force) return;
  const audio = getContext();
  if (!audio || !master) return;
  if (audio.state !== "running") {
    if (!unlocked) return;
    void audio.resume().catch(() => undefined);
  }
  if (kind === "hover") {
    const now = performance.now();
    if (now - lastHover < 60) return;
    lastHover = now;
  }
  const profile = SOUND_PROFILES[options?.profile ?? settings.profile];
  const voice = profile[kind];
  if (!voice) return;
  const t0 = audio.currentTime + 0.002;
  const pitch = kind === "powerStep" && options?.step !== undefined ? 0.7 + Math.max(0, Math.min(1, options.step)) * 1.1 : 1;

  for (const tone of voice.tones ?? []) {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    const start = t0 + (tone.delay ?? 0);
    osc.type = tone.type ?? "sine";
    osc.frequency.setValueAtTime(tone.freq * pitch, start);
    if (tone.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, tone.to * pitch), start + tone.dur);
    const peak = tone.gain ?? 0.15;
    const attack = tone.attack ?? 0.003;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + tone.dur);
    osc.connect(gain).connect(master);
    osc.start(start);
    osc.stop(start + tone.dur + 0.02);
  }

  for (const n of voice.noise ?? []) {
    const src = audio.createBufferSource();
    src.buffer = getNoise(audio);
    const filter = audio.createBiquadFilter();
    filter.type = "bandpass";
    const start = t0 + (n.delay ?? 0);
    filter.frequency.setValueAtTime(n.freq, start);
    if (n.sweepTo) filter.frequency.exponentialRampToValueAtTime(n.sweepTo, start + n.dur);
    filter.Q.value = n.q ?? 1;
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(n.gain ?? 0.2, start + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + n.dur);
    src.connect(filter).connect(gain).connect(master);
    src.start(start);
    src.stop(start + n.dur + 0.02);
  }
}
