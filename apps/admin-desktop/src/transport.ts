import { invoke } from "@tauri-apps/api/core";
import { cookieTransport, type ApiTransport } from "@devspace/api-client";
import { runningInTauri } from "./runtime.js";

type ApiResult = {
  status: number;
  body: string;
};

const STORAGE_KEY = "devspace-admin-api";
const DEFAULT_API = "http://127.0.0.1:3001";

function readApiBase(): string {
  if (typeof localStorage === "undefined") return DEFAULT_API;
  const stored = localStorage.getItem(STORAGE_KEY);
  if (!stored) return DEFAULT_API;
  try {
    return normalizeApiBase(stored);
  } catch {
    return DEFAULT_API;
  }
}

export function tauriTransport(): ApiTransport {
  if (!runningInTauri()) {
    return {
      request(path, init) {
        return cookieTransport(readApiBase()).request(path, init);
      },
    };
  }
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
  if (!runningInTauri()) return Promise.resolve(readApiBase());
  return invoke("get_api_base");
}

function normalizeApiBase(url: string): string {
  const trimmed = url.trim().replace(/\/$/, "");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("API address must be a valid http:// or https:// URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("API address must start with http:// or https://.");
  }
  if (!parsed.hostname) throw new Error("API address must include a host.");
  return parsed.origin + (parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/$/, ""));
}

export function setApiBase(url: string): Promise<string> {
  if (!runningInTauri()) {
    const saved = normalizeApiBase(url || DEFAULT_API);
    localStorage.setItem(STORAGE_KEY, saved);
    return Promise.resolve(saved);
  }
  return invoke("set_api_base", { url });
}

/**
 * Native Tauri keeps the session cookie in Rust. Browser preview uses cookies
 * against the local API so Admin Desktop can be tested at http://127.0.0.1:1420.
 */
export async function apiRequest<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  if (!runningInTauri()) {
    const response = await fetch(`${readApiBase()}${path}`, {
      method,
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new Error(payload?.error || `Request failed (${response.status})`);
    }
    return response.json() as Promise<T>;
  }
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
