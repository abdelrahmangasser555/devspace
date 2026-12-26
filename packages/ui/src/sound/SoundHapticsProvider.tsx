import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from "react";
import {
  configureSoundHaptics,
  installSoundHapticsUnlock,
  playHaptic,
  resolveSoundProfile,
  type HapticKind,
  type SoundProfileId,
  type SoundProfileSetting,
} from "./engine.js";

type SoundContextValue = {
  play: (kind: HapticKind, options?: { step?: number }) => void;
  enabled: boolean;
  volume: number;
  profileSetting: SoundProfileSetting;
  activeProfile: SoundProfileId;
};

const SoundContext = createContext<SoundContextValue>({
  play: () => undefined,
  enabled: true,
  volume: 60,
  profileSetting: "auto",
  activeProfile: "mechanical",
});

export function SoundHapticsProvider(props: {
  enabled: boolean;
  volume: number;
  profile: SoundProfileSetting;
  themeId: string;
  children: ReactNode;
}) {
  const activeProfile = resolveSoundProfile(props.profile, props.themeId);
  useEffect(() => installSoundHapticsUnlock(), []);
  useEffect(() => {
    configureSoundHaptics({ enabled: props.enabled, volume: props.volume / 100, profile: activeProfile });
  }, [props.enabled, props.volume, activeProfile]);

  const play = useCallback((kind: HapticKind, options?: { step?: number }) => playHaptic(kind, options), []);
  const value = useMemo<SoundContextValue>(
    () => ({ play, enabled: props.enabled, volume: props.volume, profileSetting: props.profile, activeProfile }),
    [play, props.enabled, props.volume, props.profile, activeProfile],
  );
  return <SoundContext.Provider value={value}>{props.children}</SoundContext.Provider>;
}

export function useSoundHaptics(): SoundContextValue {
  return useContext(SoundContext);
}

export { playHaptic } from "./engine.js";
export type { HapticKind, SoundProfileId, SoundProfileSetting } from "./engine.js";
