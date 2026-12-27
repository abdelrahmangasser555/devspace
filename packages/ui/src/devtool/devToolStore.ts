/** Local-only developer panel state (session boot replay). */
export type DevToolCorner = "bottom-right" | "bottom-left" | "top-right" | "top-left";

type Listener = () => void;

type DevToolState = {
  open: boolean;
  corner: DevToolCorner;
  forceBoot: boolean;
  bootReplayNonce: number;
};

const STORAGE_KEY = "devspace.devtool.v1";

const listeners = new Set<Listener>();

let state: DevToolState = load();

function load(): DevToolState {
  const fallback: DevToolState = {
    open: false,
    corner: "bottom-right",
    forceBoot: false,
    bootReplayNonce: 0,
  };
  if (typeof localStorage === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as Partial<DevToolState>) };
  } catch {
    return fallback;
  }
}

function persist() {
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }
  listeners.forEach((fn) => fn());
}

export function getDevToolState(): DevToolState {
  return state;
}

export function subscribeDevTool(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setDevToolOpen(open: boolean) {
  state = { ...state, open };
  persist();
}

export function setDevToolCorner(corner: DevToolCorner) {
  state = { ...state, corner };
  persist();
}

export function requestBootReplay() {
  if (typeof sessionStorage !== "undefined") sessionStorage.removeItem("devspace.boot.played.v1");
  state = { ...state, bootReplayNonce: state.bootReplayNonce + 1, forceBoot: true };
  persist();
}

export function clearForceBoot() {
  state = { ...state, forceBoot: false };
  persist();
}