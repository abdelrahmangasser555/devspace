import { invoke } from "@tauri-apps/api/core";
import type { ApiTransport } from "@devspace/api-client";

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
  return invoke("get_api_base");
}

export function setApiBase(url: string): Promise<string> {
  return invoke("set_api_base", { url });
}

/**
 * Raw API call through the Rust session (cookie stays in Rust). Used for admin
 * routes that the typed client does not wrap yet, such as the user list.
 */
export async function apiRequest<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const result = await invoke<ApiResult>("api_request", {
    path,
    method,
    body: body === undefined ? null : JSON.stringify(body),
  });
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`Request failed (${result.status})`);
  }
  return JSON.parse(result.body) as T;
}
