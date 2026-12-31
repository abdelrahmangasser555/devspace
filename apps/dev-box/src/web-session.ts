import { createApiClient, cookieTransport, ApiError } from "@devspace/api-client";
import { isTwoFactorChallenge } from "@devspace/contracts";
import { noteFailedResponse } from "./quota.js";
import type { CoreSnapshot, IssuedToken, TokenRecord } from "./snapshot.js";

const STORAGE_KEY = "devspace-dev-box-api";
const DEFAULT_API = "http://127.0.0.1:3001";
const DEFAULT_PROXY = "http://127.0.0.1:8080";

type Inner = Omit<CoreSnapshot, "apiBaseUrl" | "proxyBaseUrl"> & {
  challengeToken: string | null;
};

function signedOut(error: string | null = null): Inner {
  return {
    status: "signed-out",
    user: null,
    permissions: null,
    setupSecret: null,
    setupOtpauthUrl: null,
    recoveryCodes: null,
    tokens: [],
    subscriptions: [],
    issuedToken: null,
    error,
    challengeToken: null,
  };
}

let inner: Inner = { ...signedOut(), status: "loading" };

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

function writeApiBase(url: string): string {
  const saved = normalizeApiBase(url || DEFAULT_API);
  localStorage.setItem(STORAGE_KEY, saved);
  return saved;
}

function client() {
  return createApiClient(cookieTransport(readApiBase()));
}

function snapshot(error: string | null = inner.error): CoreSnapshot {
  return {
    status: inner.status,
    apiBaseUrl: readApiBase(),
    proxyBaseUrl: DEFAULT_PROXY,
    user: inner.user,
    permissions: inner.permissions,
    setupSecret: inner.setupSecret,
    setupOtpauthUrl: inner.setupOtpauthUrl,
    recoveryCodes: inner.recoveryCodes,
    tokens: inner.tokens,
    subscriptions: inner.subscriptions,
    issuedToken: inner.issuedToken,
    error,
  };
}

function messageOf(error: unknown): string {
  if (error instanceof ApiError || error instanceof Error) return error.message;
  return "Request failed.";
}

async function jsonRequest<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(`${readApiBase()}${path}`, {
    method,
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) {
    noteFailedResponse(response.status, text, response.headers.get("retry-after"));
    let message = `Request failed (${response.status})`;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (typeof parsed.error === "string") message = parsed.error;
      else if (parsed.error && typeof parsed.error === "object" && typeof (parsed.error as { message?: unknown }).message === "string") message = (parsed.error as { message: string }).message;
    } catch {
      // keep status message
    }
    throw new Error(message);
  }
  return text ? (JSON.parse(text) as T) : ({} as T);
}

async function loadSession(): Promise<void> {
  const api = client();
  const me = await api.me();
  if (me.user.twoFactorSetupRequired) {
    inner = {
      ...signedOut(),
      status: "setup-2fa",
      user: me.user,
    };
    return;
  }
  const permissions = await api.permissions();
  let tokens: TokenRecord[] = [];
  if (me.user.devboxEnabled) {
    try {
      const listed = await jsonRequest<{ tokens: TokenRecord[] }>("/v1/tokens");
      tokens = listed.tokens;
    } catch {
      tokens = [];
    }
  }
  inner = {
    ...signedOut(),
    status: "signed-in",
    user: me.user,
    permissions,
    tokens,
  };
}

export async function loadCore(): Promise<CoreSnapshot> {
  inner = { ...signedOut(), status: "loading" };
  try {
    await loadSession();
  } catch {
    inner = signedOut();
  }
  return snapshot();
}

export async function signIn(email: string, password: string): Promise<CoreSnapshot> {
  inner.error = null;
  try {
    const result = await client().signIn(email, password);
    if (isTwoFactorChallenge(result)) {
      inner = {
        ...signedOut(),
        status: "two-factor",
        challengeToken: result.challengeToken,
      };
      return snapshot();
    }
    await loadSession();
  } catch (error) {
    inner = signedOut(messageOf(error));
  }
  return snapshot();
}

export async function verifyTwoFactor(code: string): Promise<CoreSnapshot> {
  inner.error = null;
  if (!inner.challengeToken) {
    inner.error = "No two-factor challenge is waiting.";
    return snapshot();
  }
  try {
    const recovery = code.includes("-") || code.trim().length > 8;
    await client().verifyTwoFactor(inner.challengeToken, recovery ? "" : code, recovery ? code : undefined);
    await loadSession();
  } catch (error) {
    inner.error = messageOf(error);
  }
  return snapshot();
}

export async function startTwoFactorSetup(): Promise<CoreSnapshot> {
  inner.error = null;
  try {
    const setup = await client().setupTwoFactor();
    inner.status = "setup-2fa";
    inner.setupSecret = setup.secret;
    inner.setupOtpauthUrl = setup.otpauthUrl;
  } catch (error) {
    inner.error = messageOf(error);
  }
  return snapshot();
}

export async function confirmTwoFactorSetup(code: string): Promise<CoreSnapshot> {
  inner.error = null;
  try {
    const confirm = await client().confirmTwoFactor(code);
    inner.recoveryCodes = confirm.recoveryCodes;
    await loadSession();
  } catch (error) {
    inner.error = messageOf(error);
  }
  return snapshot();
}

export async function signOut(): Promise<CoreSnapshot> {
  inner.error = null;
  try {
    await client().signOut();
  } catch (error) {
    inner.error = messageOf(error);
  }
  inner = signedOut(inner.error);
  return snapshot();
}

export async function setCoreApiBase(url: string): Promise<string> {
  const previous = readApiBase();
  const saved = writeApiBase(url);
  if (saved !== previous) inner = signedOut();
  return saved;
}

export async function refreshDashboard(): Promise<CoreSnapshot> {
  inner.error = null;
  inner.issuedToken = null;
  try {
    await loadSession();
  } catch (error) {
    inner.error = messageOf(error);
  }
  return snapshot();
}

export async function createToken(name: string): Promise<CoreSnapshot> {
  inner.error = null;
  try {
    const issued = await jsonRequest<{ token: IssuedToken }>("/v1/tokens", "POST", { name });
    inner.issuedToken = issued.token;
    await loadSession();
  } catch (error) {
    inner.error = messageOf(error);
  }
  return snapshot();
}

export async function revokeToken(id: string): Promise<CoreSnapshot> {
  inner.error = null;
  try {
    await jsonRequest(`/v1/tokens/${id}/revoke`, "POST", {});
    if (inner.issuedToken?.id === id) inner.issuedToken = null;
    await loadSession();
  } catch (error) {
    inner.error = messageOf(error);
  }
  return snapshot();
}

export async function loadProxyUsage(): Promise<import("./snapshot.js").ProviderSubscription[]> {
  return [];
}

export async function apiRequest<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  return jsonRequest<T>(path, method, body);
}

export async function getApiBase(): Promise<string> {
  return readApiBase();
}

export async function setApiBase(url: string): Promise<string> {
  return setCoreApiBase(url);
}
