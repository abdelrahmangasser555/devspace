import type {
  MeResponse,
  PermissionsResponse,
  SignInResponse,
} from "@devspace/contracts";
import { readJson, type ApiTransport } from "./http.js";

export function createIdentityClient(transport: ApiTransport) {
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
