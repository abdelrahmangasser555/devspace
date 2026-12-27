type SceneListener = (sceneId: string) => void;

let listener: SceneListener | null = null;

export function registerBootSceneListener(fn: SceneListener): () => void {
  listener = fn;
  return () => {
    if (listener === fn) listener = null;
  };
}

export function syncBootBackdropScene(sceneId: string) {
  listener?.(sceneId);
}