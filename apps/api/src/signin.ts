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
import { holdRateLimitOrReply, RATE_LIMITS, rateKey } from "./rate-limit.js";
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
  const userId = email ? await findUserIdByEmail(pool, email) : null;
  const userKey = userId ? rateKey([userId, "password-user"]) : null;
  const gate = await holdRateLimitOrReply(pool, [
    { key: ipKey, kind: "sign_in", max: RATE_LIMITS.signInIp },
    { key: emailKey, kind: "sign_in_email", max: RATE_LIMITS.signInEmail },
    ...(userKey ? [{ key: userKey, kind: "sign_in_user", max: RATE_LIMITS.signInUser }] : []),
  ], reply);
  if (!gate) return;
  try {
    if (gate.locked) {
      return reply.code(429).send({ error: "Too many attempts. Try again later." });
    }
    if (!email || !password) {
      await gate.fail();
      return reply.code(401).send(GENERIC_SIGN_IN);
    }

    const dummyHash = await passwordHashFor(pool, userId ?? "missing");
    if (!userId) {
      try {
        if (dummyHash) await verifyPassword({ hash: dummyHash, password });
      } catch {
        // Keep the failure path identical whether or not the email exists.
      }
      await gate.fail();
      return reply.code(401).send(GENERIC_SIGN_IN);
    }

    const user = await loadUserAuth(pool, userId);
    const hash = await passwordHashFor(pool, userId);
    const passwordOk = hash ? await verifyPassword({ hash, password }) : false;
    if (!user || user.disabled || !user.methods.has("password") || !passwordOk) {
      await gate.fail();
      return reply.code(401).send(GENERIC_SIGN_IN);
    }

    await gate.succeed();
    return finishPrimarySignIn(pool, request, reply, userId, "password");
  } finally {
    await gate.release();
  }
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
  const challenge = await pool.query(
    `SELECT id, user_id, kind, attempts, expires_at, consumed_at
     FROM auth_challenges WHERE token_hash = $1`,
    [hashSecret(challengeToken)],
  );
  const row = challenge.rows[0];
  const userKey = row?.user_id ? rateKey([row.user_id, "2fa-user"]) : null;
  const gate = await holdRateLimitOrReply(pool, [
    { key, kind: "two_factor", max: RATE_LIMITS.twoFactorChallenge },
    ...(userKey ? [{ key: userKey, kind: "two_factor_user", max: RATE_LIMITS.twoFactorUser }] : []),
  ], reply);
  if (!gate) return;
  try {
    if (gate.locked) {
      return reply.code(429).send({ error: "Too many attempts. Try again later." });
    }
    if (!row || row.consumed_at || new Date(row.expires_at).getTime() < Date.now() || row.kind !== "totp") {
      await gate.fail();
      return reply.code(401).send(GENERIC_2FA);
    }
    const bumped = await pool.query(
      `UPDATE auth_challenges SET attempts = attempts + 1
       WHERE id = $1 AND consumed_at IS NULL AND attempts < 5
       RETURNING attempts`,
      [row.id],
    );
    if (!bumped.rowCount) {
      await gate.fail();
      return reply.code(429).send({ error: "Too many attempts. Try again later." });
    }

    const user = await loadUserAuth(pool, row.user_id);
    if (!user || user.disabled || !user.twoFactorEnabled) {
      await gate.fail();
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

    if (!ok) {
      await gate.fail();
      return reply.code(401).send(GENERIC_2FA);
    }

    await pool.query(`UPDATE auth_challenges SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL`, [row.id]);
    await gate.succeed();
    const token = await createSession(pool, row.user_id, request.ip, request.headers["user-agent"]);
    await setSessionCookie(reply, token);
    return reply.send({ ok: true, user: { id: row.user_id } });
  } finally {
    await gate.release();
  }
}
