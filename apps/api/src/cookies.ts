import { makeSignature } from "better-auth/crypto";
import type { FastifyReply } from "fastify";
import { env } from "./env.js";

export const SESSION_COOKIE = "better-auth.session_token";
export const OAUTH_STATE_COOKIE = "devspace.oauth_state";

export async function signSessionCookie(token: string): Promise<string> {
  return `${token}.${await makeSignature(token, env.authSecret)}`;
}

export async function setSessionCookie(reply: FastifyReply, token: string, maxAgeSeconds = 60 * 60 * 24 * 7): Promise<void> {
  const value = await signSessionCookie(token);
  reply.header(
    "Set-Cookie",
    `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`,
  );
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.header("Set-Cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

export function setOauthStateCookie(reply: FastifyReply, state: string, maxAgeSeconds = 600): void {
  reply.header(
    "Set-Cookie",
    `${OAUTH_STATE_COOKIE}=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`,
  );
}

export function clearOauthStateCookie(reply: FastifyReply): void {
  reply.header("Set-Cookie", `${OAUTH_STATE_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}
