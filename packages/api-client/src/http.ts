import type { ApiErrorBody } from "@devspace/contracts";

export type ApiTransport = {
  request(path: string, init?: RequestInit): Promise<Response>;
};

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function cookieTransport(baseUrl: string): ApiTransport {
  const root = baseUrl.replace(/\/$/, "");
  return {
    request(path, init) {
      return fetch(`${root}${path}`, {
        ...init,
        credentials: "include",
        headers: {
          "content-type": "application/json",
          ...(init?.headers ?? {}),
        },
      });
    },
  };
}

export async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  const body = text ? (JSON.parse(text) as T | ApiErrorBody) : ({} as T);
  if (!response.ok) {
    const error = body as ApiErrorBody;
    throw new ApiError(response.status, error.error || `Request failed (${response.status})`, error.code);
  }
  return body as T;
}
