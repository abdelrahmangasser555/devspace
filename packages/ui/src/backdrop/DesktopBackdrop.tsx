import { Suspense, useId } from "react";
import { useDocumentMotionGate } from "../hooks/useDocumentMotionGate.js";
import { DEFAULT_SCENE_ID, SCENE_REGISTRY } from "./scenes.js";

/**
 * Persistent live background. Renders the active inline-SVG scene and pauses
 * its CSS animations when the tab is hidden/minimized, when the user prefers
 * reduced motion, or when the user pauses the backdrop.
 */
export type BackdropBootPhase = "idle" | "spinup" | "run";

export function DesktopBackdrop(props: {
  sceneId?: string | null;
  paused?: boolean;
  bootPhase?: BackdropBootPhase;
  bootLive?: boolean;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const motion = useDocumentMotionGate();

  const scene = (props.sceneId && SCENE_REGISTRY[props.sceneId]) || SCENE_REGISTRY[DEFAULT_SCENE_ID];
  if (!scene) return null;
  const Scene = scene.Component;
  const paused = Boolean(props.paused) || motion.paused;

  return (
    <div
      className="ds-backdrop"
      data-paused={paused ? "true" : "false"}
      data-boot-phase={props.bootPhase ?? "run"}
      data-boot-live={props.bootLive ? "true" : "false"}
      data-scene={scene.id}
      aria-hidden="true"
    >
      <Suspense fallback={null}><Scene uid={`ds${uid}`} /></Suspense>
    </div>
  );
}

export { SCENE_REGISTRY, DEFAULT_SCENE_ID, listScenes } from "./scenes.js";
