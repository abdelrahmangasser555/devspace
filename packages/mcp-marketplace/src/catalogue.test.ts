import assert from "node:assert/strict";
import test from "node:test";
import { loadCatalogueFromDisk } from "./load.js";
import { slugFromLabel, namespacedTool, splitGatewayTool, splitNamespacedTool } from "./namespace.js";
import { envelopeDecrypt, envelopeEncrypt } from "./envelope.js";
import { planStdioSpawn, StdioSandboxError } from "./stdio.js";
import { assertClaudeConfig, assertOpenBotConfig, buildAppMcpConfig } from "./configs.js";
import { pkceChallenge, pkceVerifier } from "./pkce.js";
import os from "node:os";

test("catalogue has 30+ entries, each verified or explicitly unverified", async () => {
  const registry = await loadCatalogueFromDisk();
  assert.ok(registry.entries.length >= 30, `only ${registry.entries.length} entries`);
  const required = [
    "canva",
    "github",
    "gitlab",
    "aws-core",
    "google-drive",
    "google-docs",
    "google-sheets",
    "google-calendar",
    "gmail",
    "slack",
    "notion",
    "linear",
    "atlassian",
    "figma",
    "stripe",
    "vercel",
    "supabase",
    "neon",
    "mongodb",
    "firebase",
    "sentry",
    "cloudflare",
    "airtable",
    "hubspot",
    "zapier",
    "postgres",
    "filesystem",
    "fetch",
    "memory",
    "playwright",
    "brave-search",
    "exa",
    "context7",
    "hostinger",
  ];
  const ids = new Set(registry.entries.map((entry) => entry.id));
  for (const id of required) assert.ok(ids.has(id), `missing ${id}`);
  for (const entry of registry.entries) {
    if (entry.status === "verified") {
      assert.ok(entry.verification.docsUrl, `${entry.id} verified without docsUrl`);
      if (entry.transport.kind === "remote") {
        assert.match(entry.transport.url ?? "", /^https:\/\//, `${entry.id} remote URL`);
      }
    } else {
      assert.equal(entry.status, "unverified");
    }
  }
});

test("tool namespaces are slug__tool", () => {
  assert.equal(slugFromLabel("AWS prod"), "aws_prod");
  assert.equal(namespacedTool("aws_prod", "list_buckets"), "aws_prod__list_buckets");
  assert.deepEqual(splitNamespacedTool("aws_prod__list_buckets"), { slug: "aws_prod", toolName: "list_buckets" });
  const split = splitGatewayTool("conn:mcp_1:search_files");
  assert.equal(split?.kind, "legacy");
  assert.equal(split?.backendKey, "conn:mcp_1");
});

test("envelope encryption round-trips and is not the plaintext", () => {
  process.env.CONNECTIONS_ENCRYPTION_KEY = "ab".repeat(32);
  const cipher = envelopeEncrypt("super-secret");
  assert.equal(cipher.includes("super-secret"), false);
  assert.equal(envelopeDecrypt(cipher), "super-secret");
});

test("PKCE S256 challenge is url-safe", () => {
  const verifier = pkceVerifier();
  const challenge = pkceChallenge(verifier);
  assert.match(verifier, /^[A-Za-z0-9_-]+$/);
  assert.match(challenge, /^[A-Za-z0-9_-]+$/);
  assert.notEqual(verifier, challenge);
});

test("stdio planner rejects non-allowlisted commands", () => {
  assert.throws(
    () =>
      planStdioSpawn({
        transport: { kind: "stdio", command: "/bin/sh", args: ["-c", "id"] },
        cwd: os.tmpdir(),
      }),
    StdioSandboxError,
  );
});

test("generated app configs match Claude and OpenBot shapes", () => {
  const g3 = buildAppMcpConfig({
    appId: "g3-code",
    gatewayUrl: "http://127.0.0.1:3200/mcp",
    token: "dsp_test",
  });
  assert.ok(g3.claudeCode);
  assertClaudeConfig(g3.claudeCode);
  assert.ok(g3.codex?.toml.includes("mcp_servers.devspace"));
  const ob = buildAppMcpConfig({
    appId: "openbot",
    gatewayUrl: "http://127.0.0.1:3200/mcp",
    token: "dsp_test",
  });
  assert.ok(ob.openbot);
  assertOpenBotConfig(ob.openbot);
});
