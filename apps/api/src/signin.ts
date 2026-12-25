import type { FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { verifyPassword } from "better-auth/crypto";
import { newId } from "@devspace/db";
import { setSessionCookie } from "./cookies.js";
import {
  createSession,
  findUserIdByEmail,
  hashSecret,
  loadUserAuth,
  passwordHashFor,
  randomToken,
} from "./identity.js";
import { assertNotLocked, clearFailures, RATE_LIMITS, rateKey, recordFailure } from "./rate-limit.js";
import { decryptSecret, hashRecoveryCode, verifyTotp } from "./totp.js";
import { env } from "./env.js";

const GENERIC_SIGN_IN = { error: "Sign-in failed." };
const GENERIC_2FA = { error: "Verification failed." };

export async function handlePasswordSignIn(pool: Pool, request: FastifyRequest, reply: FastifyReply) {
  const body = (request.body ?? {}) as { email?: string; password?: string };
  const email = (body.email ?? "").trim();
  const password = body.password ?? "";
  const ip = request.ip;
  const ipKey = rateKey([email || "missing", ip, "password"]);
  const emailKey = rateKey([email || "missing", "password-email"]);
  if (!(await assertNotLocked(pool, ipKey, "sign_in")) || !(await assertNotLocked(pool, emailKey, "sign_in_email"))) {
    return reply.code(429).send({ error: "Too many attempts. Try again later." });
  }
  if (!email || !password) {
    await recordPasswordFailure(pool, ipKey, emailKey, null);
    return reply.code(401).send(GENERIC_SIGN_IN);
  }

  const userId = await findUserIdByEmail(pool, email);
  const userKey = userId ? rateKey([userId, "password-user"]) : null;
  if (userKey && !(await assertNotLocked(pool, userKey, "sign_in_user"))) {
    return reply.code(429).send({ error: "Too many attempts. Try again later." });
  }
  const dummyHash = await passwordHashFor(pool, userId ?? "missing");
  if (!userId) {
    try {
      if (dummyHash) await verifyPassword({ hash: dummyHash, password });
    } catch {
      // Keep the failure path identical whether or not the email exists.
    }
    await recordPasswordFailure(pool, ipKey, emailKey, null);
    return reply.code(401).send(GENERIC_SIGN_IN);
  }

  const user = await loadUserAuth(pool, userId);
  const hash = await passwordHashFor(pool, userId);
  const passwordOk = hash ? await verifyPassword({ hash, password }) : false;
  if (!user || user.disabled || !user.methods.has("password") || !passwordOk) {
    await recordPasswordFailure(pool, ipKey, emailKey, userKey);
    return reply.code(401).send(GENERIC_SIGN_IN);
  }

  await clearFailures(pool, ipKey, "sign_in");
  await clearFailures(pool, emailKey, "sign_in_email");
  if (userKey) await clearFailures(pool, userKey, "sign_in_user");
  return finishPrimarySignIn(pool, request, reply, userId, "password");
}

async function recordPasswordFailure(pool: Pool, ipKey: string, emailKey: string, userKey: string | null) {
  await recordFailure(pool, ipKey, "sign_in", RATE_LIMITS.signInIp);
  await recordFailure(pool, emailKey, "sign_in_email", RATE_LIMITS.signInEmail);
  if (userKey) await recordFailure(pool, userKey, "sign_in_user", RATE_LIMITS.signInUser);
}

export async function finishPrimarySignIn(
  pool: Pool,
  request: FastifyRequest,
  reply: FastifyReply,
  userId: string,
  method: string,
) {
  const user = await loadUserAuth(pool, userId);
  if (!user || user.disabled) {
    return reply.code(401).send(GENERIC_SIGN_IN);
  }
  if (user.twoFactorEnabled) {
    const challenge = await createChallenge(pool, userId, "totp", method);
    return reply.send({ twoFactorRequired: true, challengeToken: challenge, methods: ["totp", "recovery"] });
  }
  const token = await createSession(pool, userId, request.ip, request.headers["user-agent"]);
  await setSessionCookie(reply, token);
  if (user.twoFactorEnforced && !user.twoFactorEnabled) {
    return reply.send({
      ok: true,
      twoFactorSetupRequired: true,
      user: { id: userId },
    });
  }
  return reply.send({ ok: true, user: { id: userId } });
}

export async function createChallenge(pool: Pool, userId: string, kind: "totp" | "setup", method: string) {
  const token = randomToken(24);
  await pool.query(
    `INSERT INTO auth_challenges (id, user_id, token_hash, kind, sign_in_method, expires_at)
     VALUES ($1,$2,$3,$4,$5, now() + interval '10 minutes')`,
    [newId("chl"), userId, hashSecret(token), kind, method],
  );
  return token;
}

export async function handleTwoFactorVerify(pool: Pool, request: FastifyRequest, reply: FastifyReply) {
  const body = (request.body ?? {}) as { challengeToken?: string; code?: string; recoveryCode?: string };
  const challengeToken = body.challengeToken ?? "";
  const ip = request.ip;
  const key = rateKey([challengeToken || "missing", ip, "2fa"]);
  if (!(await assertNotLocked(pool, key, "two_factor"))) {
    return reply.code(429).send({ error: "Too many attempts. Try again later." });
  }
  const challenge = await pool.query(
    `SELECT id, user_id, kind, attempts, expires_at, consumed_at
     FROM auth_challenges WHERE token_hash = $1`,
    [hashSecret(challengeToken)],
  );
  const row = challenge.rows[0];
  const userKey = row?.user_id ? rateKey([row.user_id, "2fa-user"]) : null;
  if (userKey && !(await assertNotLocked(pool, userKey, "two_factor_user"))) {
    return reply.code(429).send({ error: "Too many attempts. Try again later." });
  }
  if (!row || row.consumed_at || new Date(row.expires_at).getTime() < Date.now() || row.kind !== "totp") {
    await recordFailure(pool, key, "two_factor", RATE_LIMITS.twoFactorChallenge);
    return reply.code(401).send(GENERIC_2FA);
  }
  if (row.attempts >= 5) {
    await recordFailure(pool, key, "two_factor", RATE_LIMITS.twoFactorChallenge);
    if (userKey) await recordFailure(pool, userKey, "two_factor_user", RATE_LIMITS.twoFactorUser);
    return reply.code(429).send({ error: "Too many attempts. Try again later." });
  }

  const user = await loadUserAuth(pool, row.user_id);
  if (!user || user.disabled || !user.twoFactorEnabled) {
    await recordFailure(pool, key, "two_factor", RATE_LIMITS.twoFactorChallenge);
    if (userKey) await recordFailure(pool, userKey, "two_factor_user", RATE_LIMITS.twoFactorUser);
    return reply.code(401).send(GENERIC_2FA);
  }

  let ok = false;
  if (body.recoveryCode) {
    const hashed = hashRecoveryCode(body.recoveryCode);
    const used = await pool.query(
      `UPDATE user_recovery_codes SET used_at = now()
       WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL
       RETURNING id`,
      [row.user_id, hashed],
    );
    ok = Boolean(used.rowCount);
  } else if (body.code) {
    const secretRow = await pool.query(`SELECT secret_encrypted FROM user_totp WHERE user_id = $1 AND confirmed_at IS NOT NULL`, [
      row.user_id,
    ]);
    if (secretRow.rowCount) {
      const secret = decryptSecret(secretRow.rows[0].secret_encrypted, env.authSecret);
      ok = verifyTotp(secret, body.code);
    }
  }

  await pool.query(`UPDATE auth_challenges SET attempts = attempts + 1 WHERE id = $1`, [row.id]);
  if (!ok) {
    await recordFailure(pool, key, "two_factor", RATE_LIMITS.twoFactorChallenge);
    if (userKey) await recordFailure(pool, userKey, "two_factor_user", RATE_LIMITS.twoFactorUser);
    return reply.code(401).send(GENERIC_2FA);
  }

  await pool.query(`UPDATE auth_challenges SET consumed_at = now() WHERE id = $1`, [row.id]);
  await clearFailures(pool, key, "two_factor");
  if (userKey) await clearFailures(pool, userKey, "two_factor_user");
  const token = await createSession(pool, row.user_id, request.ip, request.headers["user-agent"]);
  await setSessionCookie(reply, token);
  return reply.send({ ok: true, user: { id: row.user_id } });
}
