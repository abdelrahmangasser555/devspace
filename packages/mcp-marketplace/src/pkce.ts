import { createHash, randomBytes } from "node:crypto";

export function randomUrlSafe(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function pkceVerifier(): string {
  return randomUrlSafe(32);
}

export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function oauthState(): string {
  return randomUrlSafe(24);
}

export type TokenResponse = {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  tokenType?: string;
  scope?: string;
};

export function parseTokenResponse(body: Record<string, unknown>): TokenResponse {
  const access = typeof body.access_token === "string" ? body.access_token : "";
  if (!access) throw new Error("The token endpoint did not return an access_token.");
  const expiresIn = typeof body.expires_in === "number" ? body.expires_in : Number(body.expires_in);
  return {
    accessToken: access,
    refreshToken: typeof body.refresh_token === "string" ? body.refresh_token : undefined,
    expiresAt: Number.isFinite(expiresIn) ? Date.now() + expiresIn * 1000 : undefined,
    tokenType: typeof body.token_type === "string" ? body.token_type : "Bearer",
    scope: typeof body.scope === "string" ? body.scope : undefined,
  };
}

export function buildAuthorizeUrl(input: {
  authorizationUrl: string;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  scopes?: string[];
  resource?: string;
}): string {
  const url = new URL(input.authorizationUrl);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  if (input.scopes?.length) url.searchParams.set("scope", input.scopes.join(" "));
  if (input.resource) url.searchParams.set("resource", input.resource);
  return url.toString();
}

export async function exchangeToken(input: {
  tokenUrl: string;
  grantType: "authorization_code" | "refresh_token";
  clientId: string;
  clientSecret?: string;
  redirectUri?: string;
  code?: string;
  codeVerifier?: string;
  refreshToken?: string;
  resource?: string;
}): Promise<TokenResponse> {
  const body = new URLSearchParams();
  body.set("grant_type", input.grantType);
  body.set("client_id", input.clientId);
  if (input.clientSecret) body.set("client_secret", input.clientSecret);
  if (input.grantType === "authorization_code") {
    if (!input.code || !input.codeVerifier || !input.redirectUri) {
      throw new Error("Authorization code exchange needs code, verifier, and redirect URI.");
    }
    body.set("code", input.code);
    body.set("code_verifier", input.codeVerifier);
    body.set("redirect_uri", input.redirectUri);
  } else {
    if (!input.refreshToken) throw new Error("Refresh grant needs a refresh_token.");
    body.set("refresh_token", input.refreshToken);
  }
  if (input.resource) body.set("resource", input.resource);
  const response = await fetch(input.tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body,
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`Token endpoint failed with status ${response.status}.`);
  }
  const json = (await response.json()) as Record<string, unknown>;
  return parseTokenResponse(json);
}

export type DiscoveredOAuth = {
  authorizationUrl: string;
  tokenUrl: string;
  registrationUrl?: string;
};

export async function discoverOAuth(wellKnownOrResource: string): Promise<DiscoveredOAuth | null> {
  try {
    const response = await fetch(wellKnownOrResource, {
      method: "GET",
      headers: { accept: "application/json" },
      redirect: "follow",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }
    const json = (await response.json()) as Record<string, unknown>;
    const authorizationUrl =
      typeof json.authorization_endpoint === "string"
        ? json.authorization_endpoint
        : typeof json.authorizationUrl === "string"
          ? json.authorizationUrl
          : "";
    const tokenUrl =
      typeof json.token_endpoint === "string" ? json.token_endpoint : typeof json.tokenUrl === "string" ? json.tokenUrl : "";
    if (!authorizationUrl || !tokenUrl) return null;
    return {
      authorizationUrl,
      tokenUrl,
      registrationUrl: typeof json.registration_endpoint === "string" ? json.registration_endpoint : undefined,
    };
  } catch {
    return null;
  }
}
