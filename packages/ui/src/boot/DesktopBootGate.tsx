import { useEffect, useMemo, useState, type ReactNode } from "react";
import { DesktopBackdrop } from "../backdrop/DesktopBackdrop.js";
import { DEFAULT_SCENE_ID } from "../backdrop/scenes.js";
import { installSoundHapticsUnlock, unlockSoundHaptics } from "../sound/engine.js";
import { markBootSessionPlayed, shouldPlayBootSession } from "./bootSession.js";
import { BOOT_TIMINGS } from "./bootTimings.js";
import type { BootPhase } from "./bootTypes.js";
import { GamingBootOverlay } from "./GamingBootOverlay.js";
import { getDevToolState, subscribeDevTool, clearForceBoot } from "../devtool/devToolStore.js";
import { DevSpaceDevTool } from "../devtool/DevSpaceDevTool.js";
import { registerBootSceneListener } from "./bootBackdropSync.js";
import { playBootSequenceSound } from "./playBootSound.js";

const ENGINE_SCENE_ID = "gaming-turbo-rig";

export type DesktopBootGateProps = {
  themeId: string;
  sceneId?: string | null;
  userName?: string | null;
  children: ReactNode;
};

export function DesktopBootGate(props: DesktopBootGateProps) {
  const [devTick, setDevTick] = useState(0);
  const dev = useMemo(() => getDevToolState(), [devTick]);
  const [reduced, setReduced] = useState(false);
  const bootOnMount = typeof window !== "undefined" && shouldPlayBootSession();
  const [phase, setPhase] = useState<BootPhase>(bootOnMount ? "terminal" : "complete");
  const [contentReady, setContentReady] = useState(!bootOnMount);
  const [playBoot, setPlayBoot] = useState(bootOnMount);
  const [terminalVisible, setTerminalVisible] = useState<"on" | "fade" | "off">(bootOnMount ? "on" : "off");
  const userScene = props.sceneId ?? DEFAULT_SCENE_ID;
  const [sceneId, setSceneId] = useState(bootOnMount ? ENGINE_SCENE_ID : userScene);
  const showDevTool =
    typeof import.meta !== "undefined" && Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);

  useEffect(() => subscribeDevTool(() => setDevTick((n) => n + 1)), []);

  useEffect(() => {
    const removeUnlock = installSoundHapticsUnlock();
    return removeUnlock;
  }, []);

  useEffect(() => registerBootSceneListener(setSceneId), []);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduced(query.matches);
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    const wants = dev.forceBoot || shouldPlayBootSession();
    if (!wants || reduced) {
      setPhase("complete");
      setContentReady(true);
      setTerminalVisible("off");
      setPlayBoot(false);
      setSceneId(userScene);
      if (dev.forceBoot) clearForceBoot();
      return;
    }
    setPlayBoot(true);
    setPhase("terminal");
    setTerminalVisible("on");
    setContentReady(false);
    setSceneId(ENGINE_SCENE_ID);
    unlockSoundHaptics();
  }, [dev.forceBoot, dev.bootReplayNonce, reduced, userScene]);

  useEffect(() => {
    if (!playBoot || phase !== "spinup") return;
    void playBootSequenceSound("turbineBoot");
    const showUi = window.setTimeout(() => setContentReady(true), BOOT_TIMINGS.contentStartDelayMs);
    const done = window.setTimeout(() => {
      setPhase("complete");
      setSceneId(userScene);
      markBootSessionPlayed();
      clearForceBoot();
    }, BOOT_TIMINGS.fanSpinupMs);
    return () => {
      window.clearTimeout(showUi);
      window.clearTimeout(done);
    };
  }, [phase, playBoot, userScene]);

  function onTerminalTypedDone() {
    setTerminalVisible("fade");
    window.setTimeout(() => {
      setTerminalVisible("off");
      setPhase("backdrop-idle");
      void playBootSequenceSound("windowOpen");
      window.setTimeout(() => setPhase("spinup"), BOOT_TIMINGS.backdropIdleHoldMs);
    }, BOOT_TIMINGS.terminalFadeMs);
  }

  const backdropBoot =
    phase === "terminal" || phase === "backdrop-idle"
      ? "idle"
      : phase === "spinup"
        ? "spinup"
        : "run";

  const showTerminal = playBoot && terminalVisible !== "off";

  return (
    <div
      className={`ds-boot-root${playBoot && phase !== "complete" ? " is-booting" : ""}`}
      style={{ ["--ds-boot-fade" as string]: `${BOOT_TIMINGS.contentFadeMs}ms` }}
    >
      <DesktopBackdrop
        sceneId={sceneId}
        bootPhase={backdropBoot}
        bootLive={playBoot && (phase === "spinup" || phase === "complete")}
      />
      <div className={`ds-boot-content${contentReady ? " is-ready" : ""}`}>{props.children}</div>
      {showTerminal ? (
        <GamingBootOverlay
          userName={props.userName}
          fading={terminalVisible === "fade"}
          onTerminalDone={onTerminalTypedDone}
        />
      ) : null}
      {playBoot && phase !== "terminal" ? (
        <div className={`ds-boot-vignette${contentReady || phase === "complete" ? " is-out" : ""}`} aria-hidden="true" />
      ) : null}
      {showDevTool ? <DevSpaceDevTool /> : null}
    </div>
  );
}