#!/usr/bin/env node
/**
 * End-to-end Playwright proof for Phase 17:
 * - Unified Dev Box Marketplace (Connectors, My connections, Skills, Add custom MCP)
 * - Multi-account connections per connector + per-app toggles + rename + health test
 * - Mock OAuth 2.0 PKCE popup flow returning to Dev Box
 * - Clear SSRF error on private custom MCP URL
 * - Admin Desktop MCP catalogue management + org-publish skill
 * - Real G3 Code launch proving .claude.json / config.toml point at gateway with per-app token
 *   and gateway tools/list exposes both namespaced toolsets (stub_prod__*, stub_personal__*)
 * - Axe-core a11y + dark/light screenshots + walkthrough video when MEDIA_DIR is set.
 */
import assert from "node:assert/strict";
import http from "node:http";
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const AxeBuilder = require("@axe-core/playwright").default;

const DEVBOX_URL = process.env.DEVBOX_URL || "http://127.0.0.1:1421";
const ADMIN_URL = process.env.ADMIN_URL || "http://127.0.0.1:1420";
const API_URL = process.env.DEVSPACE_API_URL || "http://127.0.0.1:3001";
const GATEWAY_URL = process.env.MCP_GATEWAY_URL || "http://127.0.0.1:3200/mcp";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@devspace.local";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "change-me-admin";
const MEDIA_DIR = process.env.MEDIA_DIR || "";
const SKIP_REAL_G3 = process.env.SKIP_REAL_G3 === "1";

if (MEDIA_DIR) mkdirSync(MEDIA_DIR, { recursive: true });

// 1. Start local stub MCP + Mock OAuth 2.0 PKCE server
function startStubServer() {
  const seenKeys = [];
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/oauth/authorize") {
      const redirectUri = url.searchParams.get("redirect_uri");
      const state = url.searchParams.get("state");
      res.writeHead(302, { Location: `${redirectUri}?code=mock_auth_code_17&state=${encodeURIComponent(state || "")}` });
      res.end();
      return;
    }
    if (req.method === "POST" && url.pathname === "/oauth/token") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = Buffer.concat(chunks).toString("utf8");
      if (!body.includes("code_verifier=") && !body.includes("refresh_token=")) {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "missing_pkce_verifier" }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({
        access_token: "mock_oauth_secret_token_never_leak",
        refresh_token: "mock_oauth_refresh_token",
        expires_in: 3600,
        token_type: "Bearer",
      }));
      return;
    }
    if (req.method === "POST" && url.pathname === "/mcp") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const rpc = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const authHeader = String(req.headers.authorization || "");
      seenKeys.push(authHeader);
      if (rpc.method === "initialize") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({
          jsonrpc: "2.0",
          id: rpc.id,
          result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "stub-mcp", version: "1.0.0" } },
        }));
        return;
      }
      if (rpc.method === "tools/list") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({
          jsonrpc: "2.0",
          id: rpc.id,
          result: {
            tools: [
              { name: "list_buckets", description: "List stub buckets", inputSchema: { type: "object", properties: {} } },
              { name: "whoami", description: "Return caller auth header", inputSchema: { type: "object", properties: {} } },
            ],
          },
        }));
        return;
      }
      if (rpc.method === "tools/call") {
        const toolName = rpc.params?.name;
        const text = toolName === "whoami" ? `auth=${authHeader}` : "buckets=[alpha,beta]";
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({
          jsonrpc: "2.0",
          id: rpc.id,
          result: { content: [{ type: "text", text }] },
        }));
        return;
      }
    }
    res.writeHead(404).end();
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, port: addr.port, origin: `http://127.0.0.1:${addr.port}`, seenKeys });
    });
  });
}

async function signIn(page, url, storageKey, creds = { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }) {
  await page.addInitScript(({ api, key }) => {
    sessionStorage.setItem("devspace.boot.played.v1", "1");
    localStorage.setItem(key, api);
  }, { api: API_URL, key: storageKey });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
  const email = page.getByLabel(/^email$/i);
  if (await email.count()) {
    await email.fill(creds.email);
    await page.locator('input[type="password"]').fill(creds.password);
    await page.getByRole("button", { name: /sign in/i }).click();
  }
  await page.locator(".ds-desktop").waitFor({ state: "visible", timeout: 30_000 });
}

async function apiCookieLogin() {
  const res = await fetch(`${API_URL}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: DEVBOX_URL },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  assert.equal(res.ok, true, `API sign-in failed: ${res.status}`);
  const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get("set-cookie")].filter(Boolean);
  return setCookie.map((c) => c.split(";")[0]).join("; ");
}

async function shot(page, name) {
  if (!MEDIA_DIR) return;
  await page.screenshot({ path: path.join(MEDIA_DIR, name), fullPage: false });
}

const stub = await startStubServer();
const adminCookie = await apiCookieLogin();
const cookie = adminCookie;
const createdConnIds = [];

// Seed two stub catalogue entries (API key + OAuth PKCE) via admin endpoint
for (const entry of [
  {
    slug: "stub_cloud",
    name: "Stub Cloud",
    publisher: "DevSpace Test",
    icon: "aws",
    categories: ["cloud", "testing"],
    description: "Local stub MCP server for multi-account E2E verification.",
    docsUrl: "https://example.com/stub-cloud",
    transport: { kind: "remote", url: `${stub.origin}/mcp` },
    auth: { type: "api_key", header: "Authorization", prefix: "Bearer " },
    status: "verified",
    verification: { docsUrl: "https://example.com/stub-cloud", checked: "2027-01-01" },
    enabled: true,
    version: "1.0.0",
  },
  {
    slug: "stub_oauth",
    name: "Stub OAuth",
    publisher: "DevSpace Test",
    icon: "canva",
    categories: ["design", "testing"],
    description: "Local mock OAuth 2.0 PKCE MCP server for E2E verification.",
    docsUrl: "https://example.com/stub-oauth",
    transport: { kind: "remote", url: `${stub.origin}/mcp` },
    auth: {
      type: "oauth2",
      pkce: true,
      scopes: ["read", "write"],
      authorizationUrl: `${stub.origin}/oauth/authorize`,
      tokenUrl: `${stub.origin}/oauth/token`,
      clientId: "devspace-e2e-client",
    },
    status: "verified",
    verification: { docsUrl: "https://example.com/stub-oauth", checked: "2027-01-01" },
    enabled: true,
    version: "1.0.0",
  },
]) {
  const r = await fetch(`${API_URL}/v1/admin/marketplace/catalogue`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: adminCookie },
    body: JSON.stringify(entry),
  });
  assert.equal(r.ok, true, `Admin catalogue upsert failed for ${entry.slug}: ${r.status} ${await r.text()}`);
}

// Clean any leftover stub connections from earlier runs
{
  const listRes = await fetch(`${API_URL}/v1/marketplace/connections`, { headers: { cookie } });
  const { connections = [] } = await listRes.json();
  for (const c of connections) {
    if (c.slug.startsWith("stub_") || c.slug.startsWith("mock_oauth")) {
      await fetch(`${API_URL}/v1/marketplace/connections/${c.id}`, { method: "DELETE", headers: { cookie } });
    }
  }
}

const browser = await chromium.launch({
  headless: true,
  args: ["--disable-gpu", "--disable-dev-shm-usage", "--no-sandbox"],
});

const metrics = {};

try {
  const devCtx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    ...(MEDIA_DIR ? { recordVideo: { dir: MEDIA_DIR, size: { width: 1440, height: 900 } } } : {}),
  });
  const page = await devCtx.newPage();

  // Track idle requests BEFORE opening Marketplace
  let idleMarketplaceRequests = 0;
  page.on("request", (req) => {
    if (req.url().includes("/v1/marketplace/")) idleMarketplaceRequests++;
  });

  await signIn(page, DEVBOX_URL, "devspace-dev-box-api");
  await page.waitForTimeout(800);
  assert.equal(idleMarketplaceRequests, 0, `Expected 0 idle marketplace requests, got ${idleMarketplaceRequests}`);
  metrics.idleRequests = idleMarketplaceRequests;

  // Open Marketplace from dock
  const t0 = Date.now();
  await page.locator('[data-app-id="marketplace"], button[aria-label="Marketplace"], .ds-dock button:has-text("Marketplace")').first().click();
  await page.locator('[data-marketplace-app="true"]').waitFor({ state: "visible", timeout: 15_000 });
  await page.locator('[data-catalogue-slug="canva"]').waitFor({ state: "visible", timeout: 15_000 });
  metrics.openMs = Date.now() - t0;

  const cardCount = await page.locator(".ds-mkt-card").count();
  assert.ok(cardCount >= 35, `Expected >= 35 catalogue cards, got ${cardCount}`);
  metrics.catalogueCards = cardCount;

  // Screenshot: Connectors Dark
  await shot(page, "01-connectors-dark.png");

  // Search & category filter + unverified badge check
  await page.getByLabel("Search MCP connectors").fill("Google");
  await page.waitForTimeout(200);
  const googleUnverified = await page.locator(".ds-mkt-pill.is-unverified").count();
  assert.ok(googleUnverified >= 5, `Expected >= 5 unverified Google rows, got ${googleUnverified}`);
  await page.getByLabel("Clear search").click();

  // Connect TWO accounts of Stub Cloud ("Stub Prod" and "Stub Personal")
  await page.getByLabel("Search MCP connectors").fill("Stub Cloud");
  await page.locator('[data-catalogue-slug="stub_cloud"]').click();
  await page.locator(".ds-mkt-drawer").waitFor({ state: "visible" });
  await shot(page, "02-detail-drawer-dark.png");

  // Account 1: Stub Prod
  await page.locator("#mkt-conn-label").fill("Stub Prod");
  await page.locator("#mkt-conn-secret").fill("key-prod-111");
  await page.getByRole("button", { name: /save & connect/i }).click();
  await page.locator('[data-connection-slug="stub_prod"]').waitFor({ state: "visible", timeout: 10_000 });

  // Account 2: Stub Personal
  await page.getByRole("button", { name: /add another account/i }).click();
  await page.locator("#mkt-conn-label").fill("Stub Personal");
  await page.locator("#mkt-conn-secret").fill("key-personal-222");
  await page.getByRole("button", { name: /save & connect/i }).click();
  await page.locator('[data-connection-slug="stub_personal"]').waitFor({ state: "visible", timeout: 10_000 });

  // Test both accounts in UI
  await page.locator('[data-connection-slug="stub_prod"] button:has-text("Test")').click();
  await page.locator('[data-connection-slug="stub_prod"] .ds-mkt-pill.is-verified').waitFor({ state: "visible", timeout: 10_000 });
  await page.locator('[data-connection-slug="stub_personal"] button:has-text("Test")').click();
  await page.locator('[data-connection-slug="stub_personal"] .ds-mkt-pill.is-verified').waitFor({ state: "visible", timeout: 10_000 });
  await shot(page, "03-multi-account-tested-dark.png");

  // Close drawer
  await page.getByLabel("Close connector details").click();
  await page.getByLabel("Clear search").click();

  // Mock OAuth popup connect flow through the UI
  await page.getByLabel("Search MCP connectors").fill("Stub OAuth");
  await page.locator('[data-catalogue-slug="stub_oauth"]').click();
  await page.locator(".ds-mkt-drawer").waitFor({ state: "visible" });
  await page.locator("#mkt-conn-label").fill("Mock OAuth Work");
  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("button", { name: /continue with oauth/i }).click();
  const popup = await popupPromise;
  await popup.waitForLoadState("domcontentloaded").catch(() => {});
  await page.locator('[data-connection-slug="mock_oauth_work"] .ds-mkt-pill.is-verified').waitFor({ state: "visible", timeout: 15_000 });
  // Ensure access token never leaked into DOM
  const bodyText = await page.locator("body").innerText();
  assert.equal(bodyText.includes("mock_oauth_secret_token_never_leak"), false, "OAuth access token must never appear in DOM");
  metrics.oauthConnected = true;
  await page.getByLabel("Close connector details").click();
  await page.getByLabel("Clear search").click();

  // Add custom MCP SSRF rejection test
  await page.getByRole("button", { name: /add custom mcp/i }).click();
  await page.locator("#custom-mcp-label").fill("Blocked Internal");
  await page.locator("#custom-mcp-url").fill("http://169.254.169.254/latest/meta-data");
  await page.getByRole("button", { name: /^add custom mcp$/i }).click();
  await page.locator('.ds-mkt-drawer .ds-mkt-error[role="alert"]').waitFor({ state: "visible", timeout: 10_000 });
  const ssrfText = await page.locator('.ds-mkt-drawer .ds-mkt-error[role="alert"]').innerText();
  assert.ok(ssrfText.length > 5, "Expected clear SSRF error message");
  metrics.ssrfError = ssrfText;
  await shot(page, "04-custom-mcp-ssrf-dark.png");
  await page.getByLabel("Close custom MCP dialog").click();

  // My connections tab
  await page.getByRole("tab", { name: /my connections/i }).click();
  await page.locator(".ds-mkt-summary-bar").waitFor({ state: "visible" });
  await shot(page, "05-my-connections-dark.png");

  // Axe-core a11y audit on Marketplace
  const axeRes = await new AxeBuilder({ page }).include(".ds-mkt").analyze();
  const severe = axeRes.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
  assert.equal(severe.length, 0, `Axe serious/critical violations: ${JSON.stringify(severe.map((v) => v.id))}`);
  metrics.axeViolations = severe.length;

  // Skills tab
  await page.getByRole("tab", { name: /^skills$/i }).click();
  await page.locator(".ds-skills").waitFor({ state: "visible", timeout: 10_000 });
  await shot(page, "06-skills-tab-dark.png");

  // Switch back to Connectors & capture Light theme screenshots
  await page.getByRole("tab", { name: /connectors/i }).click();
  // Switch to real Light theme (Sketchbook) via desktop prefs + reload
  await page.evaluate(() => {
    const key = "devspace.desktop.prefs.dev-box";
    const prefs = JSON.parse(localStorage.getItem(key) || "{}");
    prefs.themeId = "sketchbook";
    localStorage.setItem(key, JSON.stringify(prefs));
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator(".ds-desktop").waitFor({ state: "visible", timeout: 20_000 });
  await page.locator('[data-app-id="marketplace"], button[aria-label="Marketplace"], .ds-dock button:has-text("Marketplace")').first().click();
  await page.locator('[data-catalogue-slug="canva"]').waitFor({ state: "visible", timeout: 15_000 });
  await page.waitForTimeout(250);
  await shot(page, "07-connectors-light.png");
  await page.getByRole("tab", { name: /my connections/i }).click();
  await page.waitForTimeout(200);
  await shot(page, "08-my-connections-light.png");

  // Ctrl+K Command Palette check
  await page.keyboard.press("Control+k");
  await page.locator(".ds-cmdk").waitFor({ state: "visible", timeout: 5_000 });
  await page.locator(".ds-cmdk input").fill("Canva");
  await page.waitForTimeout(400);
  const cmdkText = await page.locator(".ds-cmdk").innerText();
  assert.ok(cmdkText.includes("Canva"), "Command Palette should find Canva MCP connector");
  await page.keyboard.press("Escape");
  metrics.cmdkFoundCanva = true;

  // Real G3 Code launch + MCP gateway namespaced toolsets proof
  if (!SKIP_REAL_G3) {
    const startRes = await fetch(`${API_URL}/v1/launcher/apps/g3-code/start`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({}),
    });
    const startText = await startRes.text();
    assert.equal(startRes.ok, true, `G3 Code start failed: ${startRes.status} ${startText}`);
    const { app: g3App } = JSON.parse(startText);
    assert.equal(g3App.ready, true, "G3 Code should be ready");

    // Locate G3 Code's written .claude.json under DEVSPACE_WORKSPACE_ROOT
    const wsRoot = process.env.DEVSPACE_WORKSPACE_ROOT || "";
    let claudeJsonPath = "";
    if (wsRoot && existsSync(wsRoot)) {
      for (const userDir of readdirSync(wsRoot)) {
        for (const sub of [path.join("workspaces", ".g3code"), ".g3code"]) {
          const candidate = path.join(wsRoot, userDir, sub, "devspace", "claude", ".claude.json");
          if (existsSync(candidate)) {
            claudeJsonPath = candidate;
            break;
          }
        }
        if (claudeJsonPath) break;
      }
    }
    assert.ok(claudeJsonPath, `Expected G3 Code to write .claude.json under ${wsRoot}`);
    let devspaceMcp = null;
    for (let i = 0; i < 30; i++) {
      try {
        const claudeCfg = JSON.parse(readFileSync(claudeJsonPath, "utf8"));
        if (claudeCfg?.mcpServers?.devspace?.headers?.Authorization?.startsWith("Bearer dsp_")) {
          devspaceMcp = claudeCfg.mcpServers.devspace;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.ok(devspaceMcp?.url, "G3 Code .claude.json must configure mcpServers.devspace.url");
    assert.ok(devspaceMcp?.headers?.Authorization?.startsWith("Bearer dsp_"), "G3 Code .claude.json must hold per-app dsp_ token");

    // Call gateway tools/list using G3 Code's exact configured URL & per-app token
    const listRpc = await fetch(devspaceMcp.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: devspaceMcp.headers.Authorization,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    assert.equal(listRpc.ok, true, `Gateway tools/list failed: ${listRpc.status}`);
    const listPayload = await listRpc.json();
    const toolNames = (listPayload.result?.tools ?? []).map((t) => t.name);
    assert.ok(toolNames.includes("stub_prod__list_buckets"), `Missing stub_prod__list_buckets in ${toolNames.join(",")}`);
    assert.ok(toolNames.includes("stub_personal__list_buckets"), `Missing stub_personal__list_buckets in ${toolNames.join(",")}`);

    // Prove per-account credential isolation on tools/call
    const callTool = async (name) => {
      const r = await fetch(devspaceMcp.url, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: devspaceMcp.headers.Authorization },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: {} } }),
      });
      const j = await r.json();
      return j.result?.content?.[0]?.text ?? "";
    };
    const prodWho = await callTool("stub_prod__whoami");
    const persWho = await callTool("stub_personal__whoami");
    assert.ok(prodWho.includes("key-prod-111"), `Expected prod key, got ${prodWho}`);
    assert.ok(persWho.includes("key-personal-222"), `Expected personal key, got ${persWho}`);
    metrics.g3CodeVerified = {
      gatewayUrl: devspaceMcp.url,
      prodTools: toolNames.filter((n) => n.startsWith("stub_prod__")),
      personalTools: toolNames.filter((n) => n.startsWith("stub_personal__")),
      prodWho,
      persWho,
    };

    // Stop G3 Code cleanly
    await fetch(`${API_URL}/v1/launcher/apps/g3-code/stop`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({}),
    });
  }

  // Admin Desktop proof: Marketplace catalogue + Org-publish skill
  const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const adminPage = await adminCtx.newPage();
  await signIn(adminPage, ADMIN_URL, "devspace-admin-api", { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  await adminPage.locator('[data-app-id="marketplace"], button[aria-label="Marketplace"], .ds-dock button:has-text("Marketplace")').first().click();
  await adminPage.getByRole("button", { name: /mcp catalogue/i }).waitFor({ state: "visible", timeout: 15_000 });
  await adminPage.locator("table.ds-table tbody tr").first().waitFor({ state: "visible", timeout: 10_000 });
  const adminRows = await adminPage.locator("table.ds-table tbody tr").count();
  assert.ok(adminRows >= 35, `Expected >= 35 admin catalogue rows, got ${adminRows}`);
  metrics.adminCatalogueRows = adminRows;
  await shot(adminPage, "09-admin-marketplace-dark.png");
  await adminPage.getByRole("button", { name: /org skills/i }).click();
  await adminPage.waitForTimeout(300);
  const orgPublishBtn = adminPage.getByRole("button", { name: /org-publish/i }).first();
  if (await orgPublishBtn.count()) {
    await orgPublishBtn.click();
    await adminPage.locator('[role="status"]').waitFor({ state: "visible", timeout: 10_000 });
    metrics.adminOrgPublish = true;
  }
  await adminCtx.close();

  await devCtx.close();
  console.log("MARKETPLACE_UI_E2E_PASS", JSON.stringify(metrics, null, 2));
} finally {
  // Clean up test connections
  try {
    const listRes = await fetch(`${API_URL}/v1/marketplace/connections`, { headers: { cookie } });
    const { connections = [] } = await listRes.json();
    for (const c of connections) {
      if (c.slug.startsWith("stub_") || c.slug.startsWith("mock_oauth")) {
        await fetch(`${API_URL}/v1/marketplace/connections/${c.id}`, { method: "DELETE", headers: { cookie } });
      }
    }
  } catch {
    // ignore cleanup error
  }
  await browser.close();
  stub.server.close();
}
