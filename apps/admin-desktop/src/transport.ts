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
