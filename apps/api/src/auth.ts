import { betterAuth } from "better-auth";
import { Pool } from "pg";
import { env } from "./env.js";
import { localAppOrigins } from "./origins.js";

export function createAuth(pool: Pool, options?: { allowSignUp?: boolean }) {
  return betterAuth({
    secret: env.authSecret,
    baseURL: env.authUrl,
    database: pool,
    trustedOrigins: localAppOrigins(env.adminOrigin, env.developerOrigin),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      disableSignUp: !options?.allowSignUp,
    },
    user: {
      additionalFields: {
        role: { type: "string", required: false, defaultValue: "developer", input: false },
        disabled: { type: "boolean", required: false, defaultValue: false, input: false },
        companyId: { type: "string", required: false, input: false },
        regionId: { type: "string", required: false, input: false },
        isOwner: { type: "boolean", required: false, defaultValue: false, input: false },
        twoFactorEnforced: { type: "boolean", required: false, defaultValue: false, input: false },
        twoFactorEnabled: { type: "boolean", required: false, defaultValue: false, input: false },
        devboxEnabled: { type: "boolean", required: false, defaultValue: false, input: false },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
