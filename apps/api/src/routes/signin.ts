import { fromNodeHeaders } from "better-auth/node";
import { newId } from "@devspace/db";
import { ALLOWED_AUTH_ROUTES, normalizeAuthPath } from "../auth-path.js";
import { env } from "../env.js";
import { finishGithubSignIn, startGithubSignIn } from "../github.js";
import { hashSecret, setPassword } from "../identity.js";
import { proveCurrentFactor } from "../manage.js";
import { holdRateLimitOrReply, RATE_LIMITS, rateKey } from "../rate-limit.js";
import { loadSessionUser, requireUser } from "../session.js";
import { handlePasswordSignIn, handleTwoFactorVerify } from "../signin.js";
import {
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  otpauthUrl,
  verifyTotp,
} from "../totp.js";
import { clearSessionCookie } from "../cookies.js";
import { hasAnyAdminAccess, loadEffectiveAccess } from "../access.js";
import type { AppContext } from "../context.js";

export function registerSignInRoutes({ app, pool, auth }: AppContext) {
  app.route({
    method: ["GET", "POST"],
    url: "/api/auth/*",
    async handler(request, reply) {
      const path = normalizeAuthPath(request.url);
      if (!path) return reply.code(403).send({ error: "This auth endpoint is not available." });
      if (request.method === "POST" && path === "/api/auth/sign-in/email") {
        return handlePasswordSignIn(pool, request, reply);
      }
      if (path === "/api/auth/sign-up/email" || path.startsWith("/api/auth/sign-up")) {
        return reply.code(403).send({ error: "Public sign-up is disabled." });
      }
      if (!ALLOWED_AUTH_ROUTES.has(`${request.method} ${path}`)) {
        return reply.code(403).send({ error: "This auth endpoint is not available." });
      }
      const url = new URL(path, env.authUrl);
      const headers = fromNodeHeaders(request.headers);
      const req = new Request(url.toString(), {
        method: request.method,
        headers,
        ...(request.body ? { body: JSON.stringify(request.body) } : {}),
      });
      const response = await auth.handler(req);
      if (path === "/api/auth/get-session") {
        const sessionUser = await loadSessionUser(auth, pool, request);
        if (sessionUser?.disabled) {
          return reply.code(401).send(null);
        }
      }
      reply.status(response.status);
      response.headers.forEach((value, key) => reply.header(key, value));
      return reply.send(response.body ? await response.text() : null);
    },
  });

  app.get("/v1/auth/github/start", async (request, reply) => startGithubSignIn(pool, request, reply));
  app.get("/v1/auth/github/callback", async (request, reply) => finishGithubSignIn(pool, request, reply));
  app.post("/v1/auth/2fa/verify", async (request, reply) => handleTwoFactorVerify(pool, request, reply));

  app.post("/v1/setup/:token", async (request, reply) => {
    const { token } = request.params as { token: string };
    const body = (request.body ?? {}) as { password?: string };
    const ip = request.ip;
    const key = rateKey([token, ip, "setup"]);
    const tokenKey = rateKey([token, "setup-token"]);
    const gate = await holdRateLimitOrReply(pool, [
      { key, kind: "setup" },
      { key: tokenKey, kind: "setup_token", max: RATE_LIMITS.setupToken },
    ], reply);
    if (!gate) return;
    try {
      if (gate.locked) {
        return reply.code(429).send({ error: "Too many attempts. Try again later." });
      }
      if (!body.password || body.password.length < 8) {
        return reply.code(400).send({ error: "A password of at least 8 characters is required." });
      }
      const link = await pool.query(
        `SELECT id, user_id, expires_at, used_at FROM setup_links WHERE token_hash = $1`,
        [hashSecret(token)],
      );
      const row = link.rows[0];
      if (!row || row.used_at || new Date(row.expires_at).getTime() < Date.now()) {
        await gate.fail();
        return reply.code(400).send({ error: "This setup link is invalid or has expired." });
      }
      const user = await pool.query(`SELECT disabled FROM "user" WHERE id = $1`, [row.user_id]);
      if (!user.rowCount || user.rows[0].disabled) {
        return reply.code(400).send({ error: "This setup link is invalid or has expired." });
      }
      await setPassword(pool, row.user_id, body.password);
      await pool.query(`UPDATE setup_links SET used_at = now() WHERE id = $1`, [row.id]);
      await pool.query(
        `INSERT INTO identity_links (id, user_id, provider, subject)
         VALUES ($1,$2,'credential',$3)
         ON CONFLICT (provider, subject) DO NOTHING`,
        [newId("idn"), row.user_id, row.user_id],
      );
      await gate.succeed();
      return { ok: true };
    } finally {
      await gate.release();
    }
  });

  app.get("/v1/me", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { allowTwoFactorSetup: true });
    if (!user) return;
    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        disabled: user.disabled,
        companyId: user.companyId,
        regionId: user.regionId,
        isOwner: user.isOwner,
        twoFactorEnforced: user.twoFactorEnforced,
        twoFactorEnabled: user.twoFactorEnabled,
        twoFactorSetupRequired: user.twoFactorEnforced && !user.twoFactorEnabled,
        devboxEnabled: user.devboxEnabled,
      },
    };
  });

  app.get("/v1/me/permissions", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply);
    if (!user) return;
    const access = await loadEffectiveAccess(pool, user.id);
    return {
      isOwner: access.isOwner,
      admin: hasAnyAdminAccess(access),
      devboxEnabled: user.devboxEnabled,
      regionId: user.regionId,
      permissions: access.grants,
    };
  });

  app.post("/v1/2fa/setup", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { allowTwoFactorSetup: true });
    if (!user) return;
    const body = (request.body ?? {}) as { code?: string; recoveryCode?: string };
    const confirmed = await pool.query(
      `SELECT secret_encrypted FROM user_totp WHERE user_id = $1 AND confirmed_at IS NOT NULL`,
      [user.id],
    );
    const secret = generateTotpSecret();
    if (confirmed.rowCount) {
      const replaceKey = rateKey([user.id, "2fa-replace"]);
      const gate = await holdRateLimitOrReply(pool, [{ key: replaceKey, kind: "two_factor_replace", max: RATE_LIMITS.twoFactorReplace }], reply);
      if (!gate) return;
      try {
        if (gate.locked) {
          return reply.code(429).send({ error: "Too many attempts. Try again later." });
        }
        const proved = await proveCurrentFactor(pool, user.id, confirmed.rows[0].secret_encrypted, body);
        if (!proved) {
          await gate.fail();
          return reply.code(403).send({ error: "The current two-factor code is required to replace 2FA." });
        }
        await pool.query(`UPDATE user_totp SET pending_secret_encrypted = $2 WHERE user_id = $1`, [
          user.id,
          encryptSecret(secret, env.authSecret),
        ]);
        await gate.succeed();
        return { secret, otpauthUrl: otpauthUrl(secret, user.email) };
      } finally {
        await gate.release();
      }
    }
    await pool.query(
      `INSERT INTO user_totp (user_id, secret_encrypted, pending_secret_encrypted, confirmed_at)
       VALUES ($1,$2,NULL,NULL)
       ON CONFLICT (user_id) DO UPDATE SET secret_encrypted = EXCLUDED.secret_encrypted, pending_secret_encrypted = NULL, confirmed_at = NULL, created_at = now()`,
      [user.id, encryptSecret(secret, env.authSecret)],
    );
    return { secret, otpauthUrl: otpauthUrl(secret, user.email) };
  });

  app.post("/v1/2fa/confirm", async (request, reply) => {
    const user = await requireUser(auth, pool, request, reply, { allowTwoFactorSetup: true });
    if (!user) return;
    const confirmKey = rateKey([user.id, "2fa-confirm"]);
    const gate = await holdRateLimitOrReply(pool, [{ key: confirmKey, kind: "two_factor_confirm", max: RATE_LIMITS.twoFactorUser }], reply);
    if (!gate) return;
    try {
      if (gate.locked) {
        return reply.code(429).send({ error: "Too many attempts. Try again later." });
      }
      const body = (request.body ?? {}) as { code?: string };
      const row = await pool.query(
        `SELECT secret_encrypted, pending_secret_encrypted, confirmed_at FROM user_totp WHERE user_id = $1`,
        [user.id],
      );
      if (!row.rowCount) return reply.code(400).send({ error: "Start two-factor setup first." });
      const pending = row.rows[0].pending_secret_encrypted as string | null;
      const secret = decryptSecret(pending || row.rows[0].secret_encrypted, env.authSecret);
      if (!body.code || !verifyTotp(secret, body.code)) {
        await gate.fail();
        return reply.code(400).send({ error: "Verification failed." });
      }
      const codes = generateRecoveryCodes();
      if (pending) {
        await pool.query(
          `UPDATE user_totp SET secret_encrypted = pending_secret_encrypted, pending_secret_encrypted = NULL, confirmed_at = now() WHERE user_id = $1`,
          [user.id],
        );
      } else {
        await pool.query(`UPDATE user_totp SET confirmed_at = now() WHERE user_id = $1`, [user.id]);
      }
      await pool.query(`DELETE FROM user_recovery_codes WHERE user_id = $1`, [user.id]);
      for (const code of codes) {
        await pool.query(
          `INSERT INTO user_recovery_codes (id, user_id, code_hash) VALUES ($1,$2,$3)`,
          [newId("rcv"), user.id, hashRecoveryCode(code)],
        );
      }
      await pool.query(`UPDATE "user" SET "twoFactorEnabled" = TRUE, "updatedAt" = now() WHERE id = $1`, [user.id]);
      await gate.succeed();
      return { ok: true, recoveryCodes: codes };
    } finally {
      await gate.release();
    }
  });

  app.post("/v1/auth/sign-out", async (request, reply) => {
    const user = await loadSessionUser(auth, pool, request);
    if (user) {
      const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
      if (session?.session?.id) await pool.query(`DELETE FROM session WHERE id = $1`, [session.session.id]);
    }
    clearSessionCookie(reply);
    return { ok: true };
  });
}
