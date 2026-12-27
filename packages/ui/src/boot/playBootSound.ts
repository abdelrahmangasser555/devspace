import {
  configureSoundHaptics,
  ensureSoundHapticsReady,
  getSoundHapticsSettings,
  playHaptic,
  type HapticKind,
} from "../sound/engine.js";

/** Boot sounds bypass mute prefs and force an audible level when the audio context is allowed to run. */
export async function playBootSequenceSound(kind: HapticKind = "turbineBoot") {
  const prior = getSoundHapticsSettings();
  configureSoundHaptics({
    enabled: true,
    volume: Math.max(prior.volume, 0.58),
  });
  const ready = await ensureSoundHapticsReady();
  if (!ready) return;
  playHaptic(kind, { force: true });
}