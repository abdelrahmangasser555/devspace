import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import pg from "pg";
import { mintDevspaceToken, newId } from "@devspace/db";
import { localBaseUrl, reserveLocalPort, resetTestDatabase } from "./test-harness.js";

process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-test";

let base = "";
let pool: pg.Pool;
let closeApp: () => Promise<void>;

async function postToken(token?: string) {
  const response = await fetch(`${base}/internal/harness/token`, {
    method: "POST",
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null };
}

before(async () => {
  const databaseUrl = await resetTestDatabase(import.meta.url);
  const port = await reserveLocalPort();
  base = localBaseUrl(port);
  pool = new pg.Pool({ connectionString: databaseUrl });
  const { buildApp } = await import("./app.js");
  const built = await buildApp({ pool });
  await built.app.listen({ port, host: "127.0.0.1" });
  closeApp = async () => {
    await built.app.close();
    await pool.end();
  };
});

after(async () => {
  await closeApp?.();
});

test("API validates harness tokens without giving harnesses a database", async () => {
  const userId = newId("usr");
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, "devboxEnabled")
     VALUES ($1,'Harness User','harness-token@devspace.test',TRUE,'developer',TRUE)`,
    [userId],
  );
  const minted = mintDevspaceToken();
  const tokenId = newId("tok");
  await pool.query(
    `INSERT INTO devspace_tokens (id, user_id, name, token_prefix, token_hash) VALUES ($1,$2,'h',$3,$4)`,
    [tokenId, userId, minted.prefix, minted.hash],
  );

  const missing = await postToken();
  assert.equal(missing.status, 401);

  const ok = await postToken(minted.token);
  assert.equal(ok.status, 200);
  assert.equal(ok.json.userId, userId);
  assert.equal(ok.json.tokenId, tokenId);

  await pool.query(`UPDATE devspace_tokens SET revoked_at = now() WHERE id = $1`, [tokenId]);
  const revoked = await postToken(minted.token);
  assert.equal(revoked.status, 401);

  const minted2 = mintDevspaceToken();
  await pool.query(
    `INSERT INTO devspace_tokens (id, user_id, name, token_prefix, token_hash) VALUES ($1,$2,'h2',$3,$4)`,
    [newId("tok"), userId, minted2.prefix, minted2.hash],
  );
  await pool.query(`UPDATE "user" SET disabled = TRUE WHERE id = $1`, [userId]);
  const disabled = await postToken(minted2.token);
  assert.equal(disabled.status, 401);
});

test("requireDevbox false lets admins without a personal devbox check their token", async () => {
  const userId = newId("usr");
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, "devboxEnabled")
     VALUES ($1,'Admin No Devbox','admin-nodevbox-token@devspace.test',TRUE,'admin',FALSE)`,
    [userId],
  );
  const minted = mintDevspaceToken();
  await pool.query(
    `INSERT INTO devspace_tokens (id, user_id, name, token_prefix, token_hash) VALUES ($1,$2,'h',$3,$4)`,
    [newId("tok"), userId, minted.prefix, minted.hash],
  );
  const post = async (body?: unknown) => {
    const response = await fetch(`${base}/internal/harness/token`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${minted.token}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return response.status;
  };
  assert.equal(await post(), 401);
  assert.equal(await post({}), 401);
  assert.equal(await post({ requireDevbox: true }), 401);
  assert.equal(await post({ requireDevbox: false }), 200);
  assert.equal(await post({ requireDevbox: "no" }), 400);
});
