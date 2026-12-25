export function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

export const env = {
  get port() {
    return Number(process.env.API_PORT ?? 3001);
  },
  get databaseUrl() {
    return process.env.DATABASE_URL ?? "";
  },
  get authSecret() {
    return process.env.BETTER_AUTH_SECRET ?? "";
  },
  get authUrl() {
    return process.env.BETTER_AUTH_URL ?? "http://127.0.0.1:3001";
  },
  get adminOrigin() {
    return process.env.ADMIN_ORIGIN ?? "http://127.0.0.1:3002";
  },
  get developerOrigin() {
    return process.env.DEVELOPER_ORIGIN ?? "http://127.0.0.1:3003";
  },
  get githubClientId() {
    return process.env.GITHUB_CLIENT_ID ?? "";
  },
  get githubClientSecret() {
    return process.env.GITHUB_CLIENT_SECRET ?? "";
  },
  get githubAuthorizeUrl() {
    return process.env.GITHUB_AUTHORIZE_URL ?? "https://github.com/login/oauth/authorize";
  },
  get githubTokenUrl() {
    return process.env.GITHUB_TOKEN_URL ?? "https://github.com/login/oauth/access_token";
  },
  get githubApiUrl() {
    return process.env.GITHUB_API_URL ?? "https://api.github.com";
  },
  get setupLinkTtlMinutes() {
    return Number(process.env.SETUP_LINK_TTL_MINUTES ?? 60);
  },
  get recentSignInMinutes() {
    return Number(process.env.RECENT_SIGN_IN_MINUTES ?? 10);
  },
};
