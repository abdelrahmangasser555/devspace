import type { BackdropSceneDefinition } from "../theme/types.js";
import { GamingTurboRigScene } from "./GamingTurboRigScene.js";
import { HexCoreReactorScene } from "./HexCoreReactorScene.js";
import { SiliconBusMatrixScene } from "./SiliconBusMatrixScene.js";
import { StealthHorizonScene } from "./StealthHorizonScene.js";

/** Backdrop scenes. Add a scene by registering one definition here. */
export const SCENE_REGISTRY: Record<string, BackdropSceneDefinition> = {
  "gaming-turbo-rig": {
    id: "gaming-turbo-rig",
    name: "Turbo Rig",
    themeIds: ["gaming"],
    Component: GamingTurboRigScene,
  },
  "hex-core-reactor": {
    id: "hex-core-reactor",
    name: "Hex Core Reactor",
    themeIds: ["gaming"],
    Component: HexCoreReactorScene,
  },
  "silicon-bus-matrix": {
    id: "silicon-bus-matrix",
    name: "Silicon Bus Matrix",
    themeIds: ["gaming"],
    Component: SiliconBusMatrixScene,
  },
  "stealth-horizon": {
    id: "stealth-horizon",
    name: "Stealth Horizon",
    themeIds: ["gaming"],
    Component: StealthHorizonScene,
  },
};

export const DEFAULT_SCENE_ID = "gaming-turbo-rig";

export function listScenes(): BackdropSceneDefinition[] {
  return Object.values(SCENE_REGISTRY);
}
