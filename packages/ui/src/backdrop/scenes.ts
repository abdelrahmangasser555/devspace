import type { BackdropSceneDefinition } from "../theme/types.js";
import { GamingTurboRigScene } from "./GamingTurboRigScene.js";

/** Backdrop scenes. Add a scene by registering one definition here. */
export const SCENE_REGISTRY: Record<string, BackdropSceneDefinition> = {
  "gaming-turbo-rig": {
    id: "gaming-turbo-rig",
    name: "Turbo Rig",
    themeIds: ["gaming"],
    Component: GamingTurboRigScene,
  },
};

export const DEFAULT_SCENE_ID = "gaming-turbo-rig";

export function listScenes(): BackdropSceneDefinition[] {
  return Object.values(SCENE_REGISTRY);
}
