import { lazy } from "react";
import type { BackdropSceneDefinition } from "../theme/types.js";
import { GamingTurboRigScene } from "./GamingTurboRigScene.js";
import { SketchbookStudioScene } from "./SketchbookStudioScene.js";
import { StudioAuroraGridScene } from "./StudioAuroraGridScene.js";

const HexCoreReactorScene = lazy(() =>
  import("./HexCoreReactorScene.js").then((m) => ({ default: m.HexCoreReactorScene })),
);
const SiliconBusMatrixScene = lazy(() =>
  import("./SiliconBusMatrixScene.js").then((m) => ({ default: m.SiliconBusMatrixScene })),
);
const StealthHorizonScene = lazy(() =>
  import("./StealthHorizonScene.js").then((m) => ({ default: m.StealthHorizonScene })),
);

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
  "sketchbook-studio": {
    id: "sketchbook-studio",
    name: "Drafting Desk",
    themeIds: ["sketchbook"],
    Component: SketchbookStudioScene,
  },
  "studio-aurora-grid": {
    id: "studio-aurora-grid",
    name: "Aurora Grid",
    themeIds: ["studio"],
    Component: StudioAuroraGridScene,
  },
};

export const DEFAULT_SCENE_ID = "gaming-turbo-rig";

export function listScenes(): BackdropSceneDefinition[] {
  return Object.values(SCENE_REGISTRY);
}
