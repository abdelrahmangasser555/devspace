import type { LauncherAppStatus } from "@devspace/contracts";

type Listener = (status: LauncherAppStatus) => void;

const listeners = new Map<string, Set<Listener>>();

function key(userId: string, appId: string): string {
  return `${userId}:${appId}`;
}

export function subscribeLauncherEvents(userId: string, appId: string, listener: Listener): () => void {
  const id = key(userId, appId);
  let set = listeners.get(id);
  if (!set) {
    set = new Set();
    listeners.set(id, set);
  }
  set.add(listener);
  return () => {
    set!.delete(listener);
    if (set!.size === 0) listeners.delete(id);
  };
}

export function emitLauncherEvent(userId: string, appId: string, status: LauncherAppStatus): void {
  const set = listeners.get(key(userId, appId));
  if (!set) return;
  for (const listener of set) listener(status);
}

export function launcherEventListenerCount(): number {
  let n = 0;
  for (const set of listeners.values()) n += set.size;
  return n;
}
