import { readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { URL } from "node:url";

export type K8sConfig = {
  baseUrl: string;
  token: string;
  ca?: Buffer;
  namespace: string;
  insecure?: boolean;
};

export type K8sResponse<T = unknown> = {
  status: number;
  body: T | null;
  text: string;
};

const SA_DIR = "/var/run/secrets/kubernetes.io/serviceaccount";

export function loadK8sConfig(): K8sConfig | null {
  const namespace =
    process.env.LAUNCHER_NAMESPACE?.trim() ||
    process.env.KUBERNETES_NAMESPACE?.trim() ||
    readOptional(`${SA_DIR}/namespace`)?.trim() ||
    "devspace";

  const explicit = process.env.KUBERNETES_API_URL?.trim();
  if (explicit) {
    return {
      baseUrl: explicit.replace(/\/$/, ""),
      token: process.env.KUBERNETES_TOKEN?.trim() ?? "",
      namespace,
      insecure: process.env.KUBERNETES_TLS_INSECURE === "1",
    };
  }

  const host = process.env.KUBERNETES_SERVICE_HOST?.trim();
  if (!host) return null;
  const port = process.env.KUBERNETES_SERVICE_PORT?.trim() || "443";
  const token = readOptional(`${SA_DIR}/token`) ?? "";
  const ca = readOptionalBuffer(`${SA_DIR}/ca.crt`);
  return {
    baseUrl: `https://${host.includes(":") ? `[${host}]` : host}:${port}`,
    token,
    ca,
    namespace,
  };
}

export function k8sConfigured(): boolean {
  return loadK8sConfig() !== null;
}

export class K8sClient {
  constructor(public readonly config: K8sConfig) {}

  ns(): string {
    return this.config.namespace;
  }

  async get<T>(path: string): Promise<K8sResponse<T>> {
    return this.request<T>("GET", path);
  }

  async post<T>(path: string, body: unknown): Promise<K8sResponse<T>> {
    return this.request<T>("POST", path, body, "application/json");
  }

  async put<T>(path: string, body: unknown): Promise<K8sResponse<T>> {
    return this.request<T>("PUT", path, body, "application/json");
  }

  async patch<T>(path: string, body: unknown): Promise<K8sResponse<T>> {
    return this.request<T>("PATCH", path, body, "application/strategic-merge-patch+json");
  }

  async delete<T>(path: string): Promise<K8sResponse<T>> {
    return this.request<T>("DELETE", path);
  }

  async request<T>(
    method: string,
    path: string,
    body?: unknown,
    contentType = "application/json",
  ): Promise<K8sResponse<T>> {
    const url = new URL(path.startsWith("http") ? path : path, `${this.config.baseUrl}/`);
    const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    const isHttps = url.protocol === "https:";
    const headers: Record<string, string> = {
      accept: "application/json",
    };
    if (this.config.token) headers.authorization = `Bearer ${this.config.token}`;
    if (payload) {
      headers["content-type"] = contentType;
      headers["content-length"] = String(payload.length);
    }
    const agentOpts: https.RequestOptions = {
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || (isHttps ? 443 : 80),
      path: `${url.pathname}${url.search}`,
      method,
      headers,
    };
    if (isHttps) {
      agentOpts.ca = this.config.ca;
      agentOpts.rejectUnauthorized = !this.config.insecure;
    }
    const lib = isHttps ? https : http;
    return new Promise((resolve, reject) => {
      const req = lib.request(agentOpts, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(chunk as Buffer));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let parsed: T | null = null;
          if (text) {
            try {
              parsed = JSON.parse(text) as T;
            } catch {
              parsed = null;
            }
          }
          resolve({ status: res.statusCode ?? 0, body: parsed, text });
        });
      });
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });
  }
}

function readOptional(file: string): string | null {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function readOptionalBuffer(file: string): Buffer | undefined {
  try {
    return readFileSync(file);
  } catch {
    return undefined;
  }
}
