import type {
  ApiErrorBody,
  MeResponse,
  PermissionsResponse,
  SignInResponse,
} from "@devspace/contracts";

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

async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  const body = text ? (JSON.parse(text) as T | ApiErrorBody) : ({} as T);
  if (!response.ok) {
    const error = body as ApiErrorBody;
    throw new ApiError(response.status, error.error || `Request failed (${response.status})`, error.code);
  }
  return body as T;
}

export function createApiClient(transport: ApiTransport) {
  return {
    health() {
      return transport.request("/health").then((response) => readJson<{ ok: boolean }>(response));
    },
    signIn(email: string, password: string) {
      return transport
        .request("/api/auth/sign-in/email", {
          method: "POST",
          body: JSON.stringify({ email, password }),
        })
        .then((response) => readJson<SignInResponse>(response));
    },
    verifyTwoFactor(challengeToken: string, code: string, recoveryCode?: string) {
      return transport
        .request("/v1/auth/2fa/verify", {
          method: "POST",
          body: JSON.stringify(recoveryCode ? { challengeToken, recoveryCode } : { challengeToken, code }),
        })
        .then((response) => readJson<{ ok: true; user: { id: string } }>(response));
    },
    me() {
      return transport.request("/v1/me").then((response) => readJson<MeResponse>(response));
    },
    permissions() {
      return transport.request("/v1/me/permissions").then((response) => readJson<PermissionsResponse>(response));
    },
    setupTwoFactor() {
      return transport
        .request("/v1/2fa/setup", { method: "POST", body: "{}" })
        .then((response) => readJson<{ secret: string; otpauthUrl: string }>(response));
    },
    confirmTwoFactor(code: string) {
      return transport
        .request("/v1/2fa/confirm", { method: "POST", body: JSON.stringify({ code }) })
        .then((response) => readJson<{ ok: true; recoveryCodes: string[] }>(response));
    },
    signOut() {
      return transport
        .request("/v1/auth/sign-out", { method: "POST", body: "{}" })
        .then((response) => readJson<{ ok: true }>(response));
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
