const BOOT_SESSION_KEY = "devspace.boot.played.v1";

export function shouldPlayBootSession(): boolean {
  if (typeof sessionStorage === "undefined") return false;
  return sessionStorage.getItem(BOOT_SESSION_KEY) !== "1";
}

export function markBootSessionPlayed(): void {
  if (typeof sessionStorage === "undefined") return;
  sessionStorage.setItem(BOOT_SESSION_KEY, "1");
}

export function clearBootSessionForDev(): void {
  if (typeof sessionStorage === "undefined") return;
  sessionStorage.removeItem(BOOT_SESSION_KEY);
}