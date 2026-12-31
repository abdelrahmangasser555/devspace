import type {
  LauncherAppId,
  LauncherAppListResponse,
  LauncherAppResponse,
  LauncherHandoffResponse,
  LauncherHealthResponse,
  LauncherLogsResponse,
  LauncherMetricsResponse,
  LauncherOpenRequest,
  LauncherOpenResponse,
  LauncherStartRequest,
  LauncherStartResponse,
} from "@devspace/contracts";
import { readJson, type ApiTransport } from "./http.js";

const BACKOFF = [250, 500, 1000, 2000];

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      },
      { once: true },
    );
  });
}

async function readSse(
  body: ReadableStream<Uint8Array>,
  onEvent: (data: unknown) => void,
  signal?: AbortSignal,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const cancel = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const chunks = buffer.split("\n\n");
      buffer = chunks.pop() ?? "";
      for (const chunk of chunks) {
        for (const line of chunk.split("\n")) {
          if (line.startsWith("data: ")) {
            try {
              onEvent(JSON.parse(line.slice(6)));
            } catch {
              // ignore malformed
            }
          }
        }
      }
    }
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}

export function createLauncherClient(transport: ApiTransport) {
  return {
    listLauncherApps() {
      return transport.request("/v1/launcher/apps").then((response) => readJson<LauncherAppListResponse>(response));
    },
    getLauncherApp(appId: LauncherAppId, opts?: { touch?: boolean }) {
      const q = opts?.touch ? "?touch=1" : "";
      return transport
        .request(`/v1/launcher/apps/${encodeURIComponent(appId)}${q}`)
        .then((response) => readJson<LauncherAppResponse>(response));
    },
    startLauncherApp(appId: LauncherAppId, body: LauncherStartRequest = {}) {
      return transport
        .request(`/v1/launcher/apps/${encodeURIComponent(appId)}/start`, {
          method: "POST",
          body: JSON.stringify(body),
        })
        .then((response) => readJson<LauncherStartResponse>(response));
    },
    stopLauncherApp(appId: LauncherAppId) {
      return transport
        .request(`/v1/launcher/apps/${encodeURIComponent(appId)}/stop`, {
          method: "POST",
          body: JSON.stringify({}),
        })
        .then((response) => readJson<LauncherAppResponse>(response));
    },
    touchLauncherApp(appId: LauncherAppId) {
      return transport
        .request(`/v1/launcher/apps/${encodeURIComponent(appId)}/touch`, {
          method: "POST",
          body: JSON.stringify({}),
        })
        .then((response) => readJson<LauncherAppResponse>(response));
    },
    openLauncherApp(appId: LauncherAppId, body: LauncherOpenRequest) {
      return transport
        .request(`/v1/launcher/apps/${encodeURIComponent(appId)}/open`, {
          method: "POST",
          body: JSON.stringify(body),
        })
        .then((response) => readJson<LauncherOpenResponse>(response));
    },
    createLauncherHandoff(appId: LauncherAppId) {
      return transport
        .request(`/v1/launcher/apps/${encodeURIComponent(appId)}/handoff`, {
          method: "POST",
          body: JSON.stringify({}),
        })
        .then((response) => readJson<LauncherHandoffResponse>(response));
    },
    getLauncherHealth(appId: LauncherAppId) {
      return transport
        .request(`/v1/launcher/apps/${encodeURIComponent(appId)}/health`)
        .then((response) => readJson<LauncherHealthResponse>(response));
    },
    getLauncherLogs(appId: LauncherAppId, lines = 100) {
      return transport
        .request(`/v1/launcher/apps/${encodeURIComponent(appId)}/logs?lines=${lines}`)
        .then((response) => readJson<LauncherLogsResponse>(response));
    },
    getLauncherMetrics(appId: LauncherAppId) {
      return transport
        .request(`/v1/launcher/apps/${encodeURIComponent(appId)}/metrics`)
        .then((response) => readJson<LauncherMetricsResponse>(response));
    },
    subscribeLauncherApp(
      appId: LauncherAppId,
      opts: { onEvent: (app: LauncherAppResponse["app"]) => void; signal?: AbortSignal },
    ) {
      const controller = new AbortController();
      const onAbort = () => controller.abort();
      opts.signal?.addEventListener("abort", onAbort, { once: true });

      const run = async () => {
        try {
          const response = await transport.request(`/v1/launcher/apps/${encodeURIComponent(appId)}/events`, {
            headers: { accept: "text/event-stream" },
            signal: controller.signal,
          });
          if (response.ok && response.body && (response.headers.get("content-type") ?? "").includes("text/event-stream")) {
            await readSse(
              response.body,
              (data) => {
                if (data && typeof data === "object" && "id" in (data as object)) {
                  opts.onEvent(data as LauncherAppResponse["app"]);
                }
              },
              controller.signal,
            );
            return;
          }
        } catch {
          if (controller.signal.aborted) return;
        }
        let step = 0;
        while (!controller.signal.aborted) {
          const snapshot = await transport
            .request(`/v1/launcher/apps/${encodeURIComponent(appId)}`)
            .then((response) => readJson<LauncherAppResponse>(response));
          opts.onEvent(snapshot.app);
          if (snapshot.app.state === "stopped" || snapshot.app.state === "crashed") return;
          const wait = snapshot.app.state === "ready" ? 5000 : BACKOFF[Math.min(step, BACKOFF.length - 1)]!;
          if (snapshot.app.state === "starting" || snapshot.app.state === "unhealthy") step += 1;
          try {
            await sleep(wait, controller.signal);
          } catch {
            return;
          }
        }
      };

      void run();
      return () => {
        opts.signal?.removeEventListener("abort", onAbort);
        controller.abort();
      };
    },
  };
}
