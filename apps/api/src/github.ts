import type { FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { newId } from "@devspace/db";
import { env } from "./env.js";
import { finishPrimarySignIn } from "./signin.js";
import { findUserIdByEmail, hashSecret, loadUserAuth, normalizeEmail, randomToken } from "./identity.js";
import { holdRateLimitOrReply, rateKey } from "./rate-limit.js";
import { clearOauthStateCookie, readCookie, setOauthStateCookie } from "./cookies.js";
import { timingSafeEqual } from "node:crypto";

const GENERIC_SIGN_IN = { error: "Sign-in failed." };

type GithubEmail = { email: string; verified: boolean; primary?: boolean };

export async function startGithubSignIn(pool: Pool, request: FastifyRequest, reply: FastifyReply) {
  if (!env.githubClientId) {
    return reply.code(503).send({ error: "GitHub sign-in is not configured." });
  }
  const state = randomToken(24);
  const redirectTo = typeof (request.query as { redirect?: string }).redirect === "string"
    ? (request.query as { redirect?: string }).redirect
    : null;
  await pool.query(
    `INSERT INTO oauth_states (id, state_hash, provider_id, redirect_to, expires_at)
     VALUES ($1,$2,'github',$3, now() + interval '10 minutes')`,
    [newId("oas"), hashSecret(state), redirectTo],
  );
  const url = new URL(env.githubAuthorizeUrl);
  url.searchParams.set("client_id", env.githubClientId);
  url.searchParams.set("redirect_uri", `${env.authUrl}/v1/auth/github/callback`);
  url.searchParams.set("scope", "read:user user:email");
  url.searchParams.set("state", state);
  setOauthStateCookie(reply, state);
  return reply.redirect(url.toString());
}

function statesMatch(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function finishGithubSignIn(pool: Pool, request: FastifyRequest, reply: FastifyReply) {
  const query = request.query as { code?: string; state?: string };
  const ip = request.ip;
  const key = rateKey([query.state ?? "missing", ip, "github"]);
  const gate = await holdRateLimitOrReply(pool, [{ key, kind: "sign_in" }], reply);
  if (!gate) return;
  try {
    if (gate.locked) {
      return reply.code(429).send({ error: "Too many attempts. Try again later." });
    }
    const cookieState = readCookie(request.headers.cookie, "devspace.oauth_state");
    if (!query.code || !query.state || !cookieState || !statesMatch(cookieState, query.state) || !env.githubClientId || !env.githubClientSecret) {
      await gate.fail();
      clearOauthStateCookie(reply);
      return reply.code(401).send(GENERIC_SIGN_IN);
    }
    const stored = await pool.query(
      `UPDATE oauth_states SET expires_at = now()
       WHERE state_hash = $1 AND provider_id = 'github' AND expires_at > now()
       RETURNING id`,
      [hashSecret(query.state)],
    );
    if (!stored.rowCount) {
      await gate.fail();
      return reply.code(401).send(GENERIC_SIGN_IN);
    }

    const tokenResponse = await fetch(env.githubTokenUrl, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: env.githubClientId,
        client_secret: env.githubClientSecret,
        code: query.code,
        redirect_uri: `${env.authUrl}/v1/auth/github/callback`,
      }),
    });
    const tokenJson = (await tokenResponse.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      await gate.fail();
      return reply.code(401).send(GENERIC_SIGN_IN);
    }

    const emails = await fetchGithubEmails(tokenJson.access_token);
    const verified = emails.filter((entry) => entry.verified).map((entry) => normalizeEmail(entry.email));
    let matchedUserId: string | null = null;
    for (const email of verified) {
      const userId = await findUserIdByEmail(pool, email);
      if (userId) {
        matchedUserId = userId;
        break;
      }
    }
    if (!matchedUserId) {
      await gate.fail();
      return reply.code(401).send(GENERIC_SIGN_IN);
    }
    const user = await loadUserAuth(pool, matchedUserId);
    if (!user || user.disabled || !user.methods.has("github")) {
      await gate.fail();
      return reply.code(401).send(GENERIC_SIGN_IN);
    }

    const profile = await fetchGithubProfile(tokenJson.access_token);
    if (profile?.id) {
      await pool.query(
        `INSERT INTO identity_links (id, user_id, provider, subject)
         VALUES ($1,$2,'github',$3)
         ON CONFLICT (provider, subject) DO NOTHING`,
        [newId("idn"), matchedUserId, String(profile.id)],
      );
      await pool.query(
        `INSERT INTO account (id, "accountId", "providerId", "userId")
         VALUES ($1,$2,'github',$3)
         ON CONFLICT DO NOTHING`,
        [newId("acc"), String(profile.id), matchedUserId],
      );
    }

    await gate.succeed();
    clearOauthStateCookie(reply);
    return finishPrimarySignIn(pool, request, reply, matchedUserId, "github");
  } finally {
    await gate.release();
  }
}

async function fetchGithubEmails(accessToken: string): Promise<GithubEmail[]> {
  const response = await fetch(`${env.githubApiUrl}/user/emails`, {
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${accessToken}`,
      "User-Agent": "DevSpace",
    },
  });
  if (!response.ok) return [];
  const body = (await response.json()) as GithubEmail[];
  return Array.isArray(body) ? body : [];
}

async function fetchGithubProfile(accessToken: string): Promise<{ id?: number | string } | null> {
  const response = await fetch(`${env.githubApiUrl}/user`, {
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${accessToken}`,
      "User-Agent": "DevSpace",
    },
  });
  if (!response.ok) return null;
  return (await response.json()) as { id?: number | string };
}
