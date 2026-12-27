import { useEffect, useId, useState } from "react";
import { DEFAULT_SCENE_ID, SCENE_REGISTRY } from "./scenes.js";

/**
 * Persistent live background. Renders the active inline-SVG scene and pauses
 * its CSS animations when the document is hidden, when the user prefers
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
  const [hidden, setHidden] = useState(() => typeof document !== "undefined" && document.visibilityState === "hidden");
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const onVisibility = () => setHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVisibility);
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMotion = () => setReduced(query.matches);
    onMotion();
    query.addEventListener("change", onMotion);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      query.removeEventListener("change", onMotion);
    };
  }, []);

  const scene = (props.sceneId && SCENE_REGISTRY[props.sceneId]) || SCENE_REGISTRY[DEFAULT_SCENE_ID];
  if (!scene) return null;
  const Scene = scene.Component;
  const paused = Boolean(props.paused) || hidden || reduced;

  return (
    <div
      className="ds-backdrop"
      data-paused={paused ? "true" : "false"}
      data-boot-phase={props.bootPhase ?? "run"}
      data-boot-live={props.bootLive ? "true" : "false"}
      data-scene={scene.id}
      aria-hidden="true"
    >
      <Scene uid={`ds${uid}`} />
    </div>
  );
}

export { SCENE_REGISTRY, DEFAULT_SCENE_ID, listScenes } from "./scenes.js";
