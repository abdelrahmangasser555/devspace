import { invoke } from "@tauri-apps/api/core";
import type { ApiTransport } from "@devspace/api-client";
import type { MeUser, PermissionsResponse } from "@devspace/contracts";

export type { MeUser, PermissionsResponse };

type ApiResult = {
  status: number;
  body: string;
};

export type SessionStatus = "loading" | "signed-out" | "two-factor" | "setup-2fa" | "signed-in";

export type TokenRecord = {
  id: string;
  name: string;
  token_prefix: string;
  created_at: string | null;
  last_used_at: string | null;
  revoked_at: string | null;
};

export type IssuedToken = {
  id: string;
  name: string;
  token_prefix: string;
  secret: string;
};

export type MeterView = {
  meterId: string;
  kind: string;
  label: string;
  usedPercent: number;
  remainingPercent: number;
  resetsAt: string | null;
};

export type ProviderSubscription = {
  provider: string;
  label: string;
  locked: boolean;
  defaultSubscription: boolean;
  remainingPercent: number;
  meters: MeterView[];
};

export type CoreSnapshot = {
  status: SessionStatus;
  apiBaseUrl: string;
  proxyBaseUrl: string;
  user: MeUser | null;
  permissions: PermissionsResponse | null;
  setupSecret: string | null;
  setupOtpauthUrl: string | null;
  recoveryCodes: string[] | null;
  tokens: TokenRecord[];
  subscriptions: ProviderSubscription[];
  issuedToken: IssuedToken | null;
  error: string | null;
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
  return invoke("get_api_base");
}

export function setApiBase(url: string): Promise<string> {
  return invoke("set_api_base", { url });
}

export function loadCore(): Promise<CoreSnapshot> {
  return invoke("core_load");
}

export function signIn(email: string, password: string): Promise<CoreSnapshot> {
  return invoke("core_sign_in", { email, password });
}

export function verifyTwoFactor(code: string): Promise<CoreSnapshot> {
  return invoke("core_verify_two_factor", { code });
}

export function startTwoFactorSetup(): Promise<CoreSnapshot> {
  return invoke("core_start_two_factor_setup");
}

export function confirmTwoFactorSetup(code: string): Promise<CoreSnapshot> {
  return invoke("core_confirm_two_factor_setup", { code });
}

export function signOut(): Promise<CoreSnapshot> {
  return invoke("core_sign_out");
}

export function setCoreApiBase(url: string): Promise<string> {
  return invoke("set_api_base", { url });
}

export function refreshDashboard(): Promise<CoreSnapshot> {
  return invoke("core_refresh_dashboard");
}

export function createToken(name: string): Promise<CoreSnapshot> {
  return invoke("core_create_token", { name });
}

export function revokeToken(id: string): Promise<CoreSnapshot> {
  return invoke("core_revoke_token", { id });
}

export function loadProxyUsage(token: string): Promise<ProviderSubscription[]> {
  return invoke("core_load_proxy_usage", { token });
}

/**
 * Raw API call through the Rust session (cookie stays in Rust). Used for the
 * desktop routes (workspaces, usage, connections, preferences, policy).
 */
export async function apiRequest<T>(path: string, method = "GET", body?: unknown): Promise<T> {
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
