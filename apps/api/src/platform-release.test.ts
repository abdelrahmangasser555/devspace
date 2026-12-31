import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { buildPlatformManifest, generateReleaseKeyPair, signCanonical, type CompatibilityFile } from "@devspace/release";
import { localBaseUrl, reserveLocalPort, resetTestDatabase } from "./test-harness.js";

process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-test";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const keys = generateReleaseKeyPair();
process.env.DEVSPACE_RELEASE_PUBLIC_KEY = keys.publicKeyPem;

type Json = Record<string, unknown>;

let base = "";
let pool: pg.Pool;
let closeApp: () => Promise<void>;

function cookieFrom(response: Response): string {
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  const session = cookies.find((value) => value.startsWith("better-auth.session_token="));
  return session ? session.split(";")[0] : "";
}

async function api(
  pathName: string,
  options: { method?: string; cookie?: string; token?: string; body?: unknown } = {},
) {
  const response = await fetch(`${base}${pathName}`, {
    method: options.method ?? "GET",
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.cookie ? { cookie: options.cookie } : {}),
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let json: Json | null = null;
  try {
    json = text ? (JSON.parse(text) as Json) : null;
  } catch {
    json = { raw: text };
  }
  return { status: response.status, json, cookie: cookieFrom(response) };
}

async function createOwner() {
  const { hashPassword } = await import("better-auth/crypto");
  const userId = "usr_owner";
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, "regionId", "isOwner", "devboxEnabled")
     VALUES ($1,'Owner','owner@devspace.test',TRUE,'owner','roushdy',TRUE,TRUE)`,
    [userId],
  );
  await pool.query(
    `INSERT INTO user_emails (id, user_id, email, is_primary) VALUES ('eml_owner',$1,'owner@devspace.test',TRUE)`,
    [userId],
  );
  await pool.query(
    `INSERT INTO account (id, "accountId", "providerId", "userId", password) VALUES ('acc_owner',$1,'credential',$1,$2)`,
    [userId, await hashPassword("owner-password")],
  );
  await pool.query(
    `INSERT INTO user_auth_methods (user_id, provider_id, enabled) VALUES ($1,'password',TRUE), ($1,'github',FALSE)`,
    [userId],
  );
}

async function ownerCookie() {
  const signed = await api("/api/auth/sign-in/email", {
    method: "POST",
    body: { email: "owner@devspace.test", password: "owner-password" },
  });
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  return signed.cookie;
}

function signedEnvelope(channel: "stable" | "beta" = "stable") {
  const compatibility = JSON.parse(
    readFileSync(join(root, "docs/releases/compatibility.json"), "utf8"),
  ) as CompatibilityFile;
  const manifest = buildPlatformManifest({
    channel,
    compatibility,
    createdAt: "2026-12-31T00:00:00.000Z",
    gitCommit: "c".repeat(40),
  });
  return { manifest, signature: signCanonical(manifest, keys.privateKeyPem), algorithm: "ed25519" as const };
}

before(async () => {
  await resetTestDatabase(import.meta.url);
  const port = await reserveLocalPort();
  base = localBaseUrl(port);
  const { buildApp } = await import("./app.js");
  const built = await buildApp();
  pool = built.pool;
  await createOwner();
  await built.app.listen({ port, host: "127.0.0.1" });
  closeApp = () => built.app.close();
});

after(async () => {
  // buildApp owns this pool and ends it on close.
  await closeApp();
});

test("latest platform release is 404 until published", async () => {
  const empty = await api("/v1/releases/latest?channel=stable");
  assert.equal(empty.status, 404);
});

test("unsigned or tampered publish is rejected; valid publish is readable without a session", async () => {
  const cookie = await ownerCookie();
  const envelope = signedEnvelope("stable");

  const missingSig = await api("/v1/admin/platform-releases", {
    method: "POST",
    cookie,
    body: { channel: "stable", manifest: envelope.manifest, signature: "" },
  });
  assert.equal(missingSig.status, 400);

  const tampered = await api("/v1/admin/platform-releases", {
    method: "POST",
    cookie,
    body: {
      channel: "stable",
      manifest: { ...envelope.manifest, gitCommit: "d".repeat(40) },
      signature: envelope.signature,
    },
  });
  assert.equal(tampered.status, 400);

  const published = await api("/v1/admin/platform-releases", {
    method: "POST",
    cookie,
    body: { channel: "stable", manifest: envelope.manifest, signature: envelope.signature },
  });
  assert.equal(published.status, 200, JSON.stringify(published.json));
  assert.equal((published.json?.manifest as Json)?.platformVersion, envelope.manifest.platformVersion);
  assert.ok(typeof published.json?.signature === "string" && published.json.signature.length > 0);

  const latest = await api("/v1/releases/latest?channel=stable");
  assert.equal(latest.status, 200);
  assert.equal(latest.json?.signature, envelope.signature);
  assert.equal((latest.json?.manifest as Json)?.desktop && Object.keys((latest.json?.manifest as Json).desktop as object).includes("dev-box"), true);

  const updater = await api("/v1/releases/tauri/linux/x86_64/0.0.1?channel=stable");
  assert.equal(updater.status, 200, JSON.stringify(updater.json));
  assert.equal(updater.json?.version, envelope.manifest.platformVersion);
  assert.ok((updater.json?.platforms as Json)?.["linux-x86_64"]);

  const duplicate = await api("/v1/admin/platform-releases", {
    method: "POST",
    cookie,
    body: { channel: "stable", manifest: envelope.manifest, signature: envelope.signature },
  });
  assert.equal(duplicate.status, 409);
});

test("admin publish requires a session and releases.manage", async () => {
  const envelope = signedEnvelope("beta");
  const anon = await api("/v1/admin/platform-releases", {
    method: "POST",
    body: { channel: "beta", manifest: envelope.manifest, signature: envelope.signature },
  });
  assert.equal(anon.status, 401);

  const listAnon = await api("/v1/admin/platform-releases");
  assert.equal(listAnon.status, 401);

  const { hashPassword } = await import("better-auth/crypto");
  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", role, "regionId", "isOwner", "devboxEnabled")
     VALUES ('usr_member','Member','member@devspace.test',TRUE,'developer','roushdy',FALSE,TRUE)`,
  );
  await pool.query(
    `INSERT INTO user_emails (id, user_id, email, is_primary) VALUES ('eml_member','usr_member','member@devspace.test',TRUE)`,
  );
  await pool.query(
    `INSERT INTO account (id, "accountId", "providerId", "userId", password) VALUES ('acc_member','usr_member','credential','usr_member',$1)`,
    [await hashPassword("member-password")],
  );
  await pool.query(
    `INSERT INTO user_auth_methods (user_id, provider_id, enabled) VALUES ('usr_member','password',TRUE), ('usr_member','github',FALSE)`,
  );
  const signed = await api("/api/auth/sign-in/email", {
    method: "POST",
    body: { email: "member@devspace.test", password: "member-password" },
  });
  assert.equal(signed.status, 200, JSON.stringify(signed.json));
  const denied = await api("/v1/admin/platform-releases", {
    method: "POST",
    cookie: signed.cookie,
    body: { channel: "beta", manifest: envelope.manifest, signature: envelope.signature },
  });
  assert.equal(denied.status, 403);
});
