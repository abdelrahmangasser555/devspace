import { makeSignature } from "better-auth/crypto";
import type { FastifyReply } from "fastify";
import { env } from "./env.js";

export const SESSION_COOKIE = "better-auth.session_token";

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
