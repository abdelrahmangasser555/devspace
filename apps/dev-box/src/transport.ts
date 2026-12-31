import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { ApiTransport } from "@devspace/api-client";
import { runningInTauri } from "./runtime.js";
import * as web from "./web-session.js";
import type { CoreSnapshot, ProviderSubscription } from "./snapshot.js";

export type {
  CoreSnapshot,
  IssuedToken,
  MeUser,
  MeterView,
  PermissionsResponse,
  ProviderSubscription,
  SessionStatus,
  TokenRecord,
} from "./snapshot.js";

type ApiResult = {
  status: number;
  body: string;
};

export function tauriTransport(): ApiTransport {
  return {
    async request(path, init) {
      const result = await invoke<ApiResult>("api_request", {
        path,
        method: init?.method ?? "GET",
        body: typeof init?.body === "string" ? init.body : null,
      });
      return new Response(result.body, {
        status: result.status,
        headers: { "content-type": "application/json" },
      });
    },
  };
}

export function getApiBase(): Promise<string> {
  return runningInTauri() ? invoke("get_api_base") : web.getApiBase();
}

export function setApiBase(url: string): Promise<string> {
  return runningInTauri() ? invoke("set_api_base", { url }) : web.setApiBase(url);
}

export function loadCore(): Promise<CoreSnapshot> {
  return runningInTauri() ? invoke("core_load") : web.loadCore();
}

export function signIn(email: string, password: string): Promise<CoreSnapshot> {
  return runningInTauri() ? invoke("core_sign_in", { email, password }) : web.signIn(email, password);
}

export function verifyTwoFactor(code: string): Promise<CoreSnapshot> {
  return runningInTauri() ? invoke("core_verify_two_factor", { code }) : web.verifyTwoFactor(code);
}

export function startTwoFactorSetup(): Promise<CoreSnapshot> {
  return runningInTauri() ? invoke("core_start_two_factor_setup") : web.startTwoFactorSetup();
}

export function confirmTwoFactorSetup(code: string): Promise<CoreSnapshot> {
  return runningInTauri() ? invoke("core_confirm_two_factor_setup", { code }) : web.confirmTwoFactorSetup(code);
}

export function signOut(): Promise<CoreSnapshot> {
  return runningInTauri() ? invoke("core_sign_out") : web.signOut();
}

export function setCoreApiBase(url: string): Promise<string> {
  return setApiBase(url);
}

export function refreshDashboard(): Promise<CoreSnapshot> {
  return runningInTauri() ? invoke("core_refresh_dashboard") : web.refreshDashboard();
}

export function createToken(name: string): Promise<CoreSnapshot> {
  return runningInTauri() ? invoke("core_create_token", { name }) : web.createToken(name);
}

export function revokeToken(id: string): Promise<CoreSnapshot> {
  return runningInTauri() ? invoke("core_revoke_token", { id }) : web.revokeToken(id);
}

export function loadProxyUsage(token: string): Promise<ProviderSubscription[]> {
  return runningInTauri() ? invoke("core_load_proxy_usage", { token }) : web.loadProxyUsage();
}

/**
 * Native Tauri keeps the session cookie in Rust. Browser preview talks to the
 * local API with credentials so `pnpm open` can sign in without a desktop shell.
 */
export async function apiRequest<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  if (!runningInTauri()) return web.apiRequest<T>(path, method, body);
  const result = await invoke<ApiResult>("api_request", {
    path,
    method,
    body: body === undefined ? null : JSON.stringify(body),
  });
  if (result.status < 200 || result.status >= 300) {
    let message = `Request failed (${result.status})`;
    try {
      const parsed = JSON.parse(result.body) as { error?: string };
      if (parsed.error) message = parsed.error;
    } catch {
      // keep status message
    }
    throw new Error(message);
  }
  return JSON.parse(result.body) as T;
}

export type ExternalAppWindow = {
  label: string;
  title: string;
  url: string;
};

export async function openExternalAppWindow(opts: ExternalAppWindow): Promise<void> {
  if (!runningInTauri()) return;
  await invoke("open_external_app_window", opts);
}

export async function focusExternalAppWindow(label: string): Promise<void> {
  if (!runningInTauri()) return;
  await invoke("focus_external_app_window", { label });
}

export async function closeExternalAppWindow(label: string): Promise<void> {
  if (!runningInTauri()) return;
  await invoke("close_external_app_window", { label });
}

export async function verifyReleaseSignature(body: string, signatureB64: string, publicB64: string): Promise<void> {
  if (!runningInTauri()) return;
  await invoke("verify_release_signature", { body, signatureB64, publicB64 });
}

export function onDeepLink(handler: (url: string) => void): () => void {
  if (!runningInTauri()) return () => {};
  let unlisten: UnlistenFn | null = null;
  void listen<string>("devspace-deep-link", (event) => {
    if (typeof event.payload === "string") handler(event.payload);
  }).then((fn) => {
    unlisten = fn;
  });
  return () => {
    unlisten?.();
  };
}
