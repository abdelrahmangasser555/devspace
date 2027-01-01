import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mediaDir = process.env.PHASE16_MEDIA_DIR || "/workspace/devspace-intensive-media/phase16";
const captureMedia = process.env.PHASE16_CAPTURE !== "0";
const dbName = "devspace_phase16_e2e_test";
const pgBase = process.env.TEST_DATABASE_URL || "postgres://devspace:devspace@127.0.0.1:5432/devspace_test";

function dbUrlFor(name) {
  const u = new URL(pgBase);
  u.pathname = "/" + name;
  return u.toString();
}

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForHttp(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function runCmd(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], ...opts });
    let out = "";
    let err = "";
    child.stdout?.on("data", (d) => (out += d.toString()));
    child.stderr?.on("data", (d) => (err += d.toString()));
    child.on("exit", (code) => {
      if (code === 0) resolve({ out, err });
      else reject(new Error(`${cmd} ${args.join(" ")} exited ${code}: ${err || out}`));
    });
  });
}

async function waitBootDone(page) {
  await page.waitForFunction(() => {
    const gate = document.querySelector(".ds-boot-overlay, .ds-boot-type, [data-boot-live='true']");
    if (!gate) return true;
    const style = getComputedStyle(gate);
    return style.display === "none" || style.opacity === "0";
  }, { timeout: 12000 }).catch(() => {});
  await page.waitForTimeout(2200);
}

async function setTheme(page, mode) {
  // Switch theme cleanly via CSS data-theme + Sketchbook light variables or Gaming dark variables
  const isLight = mode === "light";
  await page.evaluate((light) => {
    const root = document.querySelector(".ds-desktop, .ds-shell, [data-theme]") || document.documentElement;
    if (light) {
      root.setAttribute("data-theme", "sketchbook");
      document.documentElement.setAttribute("data-theme", "sketchbook");
      document.documentElement.style.colorScheme = "light";
      const s = root.style;
      s.setProperty("--ds-bg", "#f5f1e8");
      s.setProperty("--ds-surface", "#faf7f0");
      s.setProperty("--ds-surface-2", "#efe9dc");
      s.setProperty("--ds-panel", "#faf7f0");
      s.setProperty("--ds-text", "#1b1917");
      s.setProperty("--ds-text-2", "#57534e");
      s.setProperty("--ds-text-3", "#78716c");
      s.setProperty("--ds-border", "rgba(27,25,23,0.16)");
      s.setProperty("--ds-ok", "#15803d");
      s.setProperty("--ds-warn", "#b45309");
    } else {
      root.setAttribute("data-theme", "gaming");
      document.documentElement.setAttribute("data-theme", "gaming");
      document.documentElement.style.colorScheme = "dark";
      const s = root.style;
      for (const prop of ["--ds-bg","--ds-surface","--ds-surface-2","--ds-panel","--ds-text","--ds-text-2","--ds-text-3","--ds-border","--ds-ok","--ds-warn"]) {
        s.removeProperty(prop);
      }
    }
  }, isLight);
  await page.waitForTimeout(180);
}

async function snapBothThemes(page, name) {
  if (!captureMedia) return;
  await setTheme(page, "dark");
  await page.screenshot({ path: path.join(mediaDir, `${name}-dark.png`), fullPage: false });
  await setTheme(page, "light");
  await page.screenshot({ path: path.join(mediaDir, `${name}-light.png`), fullPage: false });
  await setTheme(page, "dark");
}

async function main() {
  if (captureMedia) await fs.mkdir(mediaDir, { recursive: true });

  const adminPgUrl = dbUrlFor("postgres");
  const testDbUrl = dbUrlFor(dbName);
  const envBase = {
    ...process.env,
    COREPACK_HOME: process.env.COREPACK_HOME || "/tmp/corepack",
    DATABASE_URL: testDbUrl,
    BETTER_AUTH_SECRET: "phase16-e2e-secret-at-least-32-characters-long",
    DEVSPACE_PROXY_KEK: "phase16-e2e-kek-0123456789abcdef",
    GATEWAY_INTERNAL_SECRET: "phase16-e2e-internal-secret",
    ADMIN_EMAIL: "admin@devspace.local",
    ADMIN_PASSWORD: "change-me-admin",
    ADMIN_NAME: "DevSpace Admin",
  };

  // 1. Fresh local test DB + migrations + admin owner
  await runCmd("psql", [
    adminPgUrl,
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${dbName}' AND pid <> pg_backend_pid();`,
    "-c",
    `DROP DATABASE IF EXISTS ${dbName};`,
    "-c",
    `CREATE DATABASE ${dbName};`,
  ]);
  await runCmd("pnpm", ["migrate"], { cwd: root, env: envBase });
  await runCmd("pnpm", ["create-admin"], { cwd: root, env: envBase });

  // 2. Build Go ai-proxy binary
  const proxyBin = path.join(root, "apps/ai-proxy/bin/ai-proxy");
  await runCmd("go", ["build", "-o", proxyBin, "./cmd/ai-proxy"], { cwd: path.join(root, "apps/ai-proxy"), env: envBase });

  // 3. Start mock upstream server
  let mockHits = 0;
  const mockUpstream = http.createServer((req, res) => {
    mockHits++;
    res.writeHead(200, { "content-type": "application/json" });
    if (req.url?.includes("/messages")) {
      res.end(JSON.stringify({ id: "msg_mock", content: [{ type: "text", text: "ok" }], usage: { input_tokens: 4, output_tokens: 2 } }));
      return;
    }
    res.end(JSON.stringify({ data: [{ id: "mock-model-1" }] }));
  });
  await new Promise((resolve) => mockUpstream.listen(0, "127.0.0.1", resolve));
  const mockPort = mockUpstream.address().port;
  const mockUrl = `http://127.0.0.1:${mockPort}`;

  // 4. Reserve free ports for ai-proxy, api, admin-desktop, dev-box
  const [proxyPort, apiPort, adminPort, devboxPort] = await Promise.all([freePort(), freePort(), freePort(), freePort()]);
  const apiUrl = `http://127.0.0.1:${apiPort}`;
  const adminOrigin = `http://127.0.0.1:${adminPort}`;
  const devboxOrigin = `http://127.0.0.1:${devboxPort}`;

  const procs = [];
  const spawnBg = (cmd, args, opts) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], ...opts });
    procs.push(p);
    return p;
  };

  try {
    spawnBg(proxyBin, [], {
      cwd: path.join(root, "apps/ai-proxy"),
      env: {
        ...envBase,
        AI_PROXY_PORT: String(proxyPort),
        CLIPROXY_URL: mockUrl,
        CLIPROXY_API_KEY: "mock-cliproxy-key",
      },
    });

    spawnBg("pnpm", ["--filter", "@devspace/api", "exec", "tsx", "src/index.ts"], {
      cwd: root,
      env: {
        ...envBase,
        API_PORT: String(apiPort),
        BETTER_AUTH_URL: apiUrl,
        ADMIN_ORIGIN: adminOrigin,
        DEVELOPER_ORIGIN: devboxOrigin,
        DEVSPACE_AI_PROXY_URL: `http://127.0.0.1:${proxyPort}`,
        AI_PROXY_PORT: String(proxyPort),
        CLIPROXY_URL: mockUrl,
        CLIPROXY_API_KEY: "mock-cliproxy-key",
      },
    });

    spawnBg("pnpm", ["--filter", "@devspace/admin-desktop", "exec", "vite", "--host", "127.0.0.1", "--port", String(adminPort), "--strictPort"], {
      cwd: root,
      env: { ...envBase, VITE_API_URL: apiUrl },
    });

    spawnBg("pnpm", ["--filter", "@devspace/dev-box", "exec", "vite", "--host", "127.0.0.1", "--port", String(devboxPort), "--strictPort"], {
      cwd: root,
      env: { ...envBase, VITE_API_URL: apiUrl },
    });

    await Promise.all([
      waitForHttp(`http://127.0.0.1:${proxyPort}/health`),
      waitForHttp(`${apiUrl}/health`),
      waitForHttp(adminOrigin),
      waitForHttp(devboxOrigin),
    ]);

    const browser = await chromium.launch({ headless: true });
    try {
      const adminCtx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        reducedMotion: "reduce",
        ...(captureMedia ? { recordVideo: { dir: mediaDir, size: { width: 1280, height: 800 } } } : {}),
      });
      const page = await adminCtx.newPage();

      // Seed API base URL in localStorage before loading admin
      await page.addInitScript((url) => {
        localStorage.setItem("devspace-admin-api", url);
        localStorage.setItem("devspace.apiBaseUrl", url);
      }, apiUrl);

      await page.goto(adminOrigin, { waitUntil: "networkidle" });

      // Sign in as admin
      const apiInput = page.locator('input[aria-label="API address"]').first();
      if (await apiInput.count()) {
        await apiInput.fill(apiUrl);
        await apiInput.blur();
      }
      await page.locator('input[autocomplete="username"], input[inputmode="email"]').first().fill("admin@devspace.local");
      await page.locator('input[type="password"]').first().fill("change-me-admin");
      await page.locator('button[type="submit"]').first().click();

      // Wait for boot animation & dock to appear
      await page.waitForSelector('button[aria-label="Users"], [data-app-id="users"], button:has-text("Users")', { timeout: 20000 });
      await waitBootDone(page);

      async function openDockApp(name) {
        const btn = page.locator(`button[aria-label="${name}"], [data-app-id="${name.toLowerCase()}"], .ds-dock button:has-text("${name}")`).first();
        await btn.click();
        await page.waitForTimeout(350);
      }

      // --- 1. USERS PAGE ---
      await openDockApp("Users");
      await page.waitForSelector('button:has-text("New User")', { timeout: 10000 });
      await snapBothThemes(page, "01-admin-users");

      // Create new user Nadia with initial password
      await page.locator('button:has-text("New User")').click();
      await page.locator('input[aria-label="New user name"]').fill("Nadia Tester");
      await page.locator('input[aria-label="New user email"]').fill("nadia@devspace.local");
      await page.locator('input[aria-label="New user initial password"]').fill("nadia-pass-2027");
      await page.locator('form[aria-label="Create user"] button[type="submit"]').click();
      await page.waitForSelector('[data-testid="users-created-notice"]', { timeout: 10000 });
      await page.waitForTimeout(300);

      // Open Nadia's UserHud
      await page.locator('text=Nadia Tester').first().click();
      await page.waitForSelector('[data-testid="uhud-save-profile"]', { timeout: 10000 });
      await snapBothThemes(page, "02-admin-user-inspector");

      // Issue a dsp_ API key in Tokens tab
      await page.locator('.ds-uhud button:has-text("Tokens")').click();
      await page.locator('[data-testid="uhud-token-name"]').fill("nadia-laptop");
      await page.locator('[data-testid="uhud-token-issue"]').click();
      const secretText = await page.locator('[data-testid="uhud-token-secret"]').textContent();
      assert.match(secretText || "", /dsp_/, "Issued token must show dsp_ secret once");

      // Run Workspace Doctor in Workspace tab
      await page.locator('.ds-uhud button:has-text("Workspace")').click();
      await page.locator('[data-testid="doctor-run"]').click();
      await page.waitForSelector('[data-testid="doctor-result"]', { timeout: 10000 });

      // Close UserHud
      await page.locator('button[aria-label="Close user"]').click();

      // --- 2. SUBSCRIPTIONS PAGE ---
      await openDockApp("Subscriptions");
      await page.waitForSelector('[data-testid="admin-subscriptions-app"]', { timeout: 10000 });
      await page.locator('[data-testid="sub-add-toggle"]').click();
      await page.locator('#sub-provider').selectOption("grok");
      await page.locator('#sub-label').fill("Grok Pool #1");
      await page.locator('#sub-cred').fill("xai-mock-secret-9999");
      await page.locator('#sub-url').fill(mockUrl);
      await page.locator('#sub-weight').fill("2");
      await page.locator('[data-testid="sub-create-submit"]').click();
      await page.waitForSelector('text=Grok Pool #1', { timeout: 10000 });
      await page.waitForSelector('text=••••9999', { timeout: 10000 });

      // Ensure plaintext secret is never rendered in DOM
      const subsHtml = await page.locator('[data-testid="admin-subscriptions-app"]').innerText();
      assert.equal(subsHtml.includes("xai-mock-secret-9999"), false, "Plaintext secret must never appear in UI");

      // Click Test button -> must succeed via ai-proxy!
      await page.locator('[data-testid^="sub-test-sub_"]').first().click();
      await page.waitForFunction(() => {
        const el = document.querySelector('[data-testid^="sub-test-result-"]');
        return Boolean(el && el.textContent && !el.textContent.includes("Testing"));
      }, { timeout: 10000 });
      const testMsg = await page.locator('[data-testid^="sub-test-result-"]').first().textContent();
      assert.match(testMsg || "", /OK \(HTTP 200/, `Expected OK (HTTP 200) test result, got: ${testMsg}`);
      await snapBothThemes(page, "03-admin-subscriptions");

      // --- 3. SYSTEM PAGE ---
      await openDockApp("System");
      await page.waitForSelector('[data-testid="admin-system-app"]', { timeout: 10000 });
      await page.waitForSelector('[data-testid="system-db-connection"]', { timeout: 10000 });
      const sysText = await page.locator('[data-testid="admin-system-app"]').innerText();
      assert.match(sysText, /Connected/i);
      assert.match(sysText, /PostgreSQL/i);
      assert.match(sysText, /093_user_subscriptions.sql/);
      await snapBothThemes(page, "04-admin-system");

      // Capture remaining admin pages (Cluster, Logs, Releases, Settings) in dark & light
      for (const [appName, slug] of [
        ["Cluster", "05-admin-cluster"],
        ["Logs", "06-admin-logs"],
        ["Releases", "07-admin-releases"],
        ["Settings", "08-admin-settings"],
      ]) {
        await openDockApp(appName);
        await snapBothThemes(page, slug);
      }

      // --- 4. NEWLY CREATED USER SIGNS INTO DEV BOX + CONFIGURES BYOK ---
      const devCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
      const devPage = await devCtx.newPage();
      await devPage.addInitScript((url) => {
        localStorage.setItem("devspace.apiBaseUrl", url);
        localStorage.setItem("devspace-dev-box-api", url);
      }, apiUrl);
      await devPage.goto(devboxOrigin, { waitUntil: "networkidle" });
      const devApiInput = devPage.locator('input[aria-label="API address"]').first();
      if (await devApiInput.count()) {
        await devApiInput.fill(apiUrl);
        await devApiInput.blur();
      }
      await devPage.locator('input[autocomplete="username"], input[inputmode="email"]').first().fill("nadia@devspace.local");
      await devPage.locator('input[type="password"]').first().fill("nadia-pass-2027");
      await devPage.locator('button[type="submit"]').first().click();

      // Wait for Dev Box boot animation & dock, launch Usage app, then open Settings -> Account -> My subscriptions
      await devPage.getByRole("button", { name: /^Open Settings$/i }).first().waitFor({ state: "visible", timeout: 20000 });
      await waitBootDone(devPage);
      await devPage.getByRole("button", { name: /^Open Usage$/i }).first().click();
      await devPage.waitForTimeout(300);
      await devPage.getByRole("button", { name: /^Open Settings$/i }).first().click();
      await devPage.locator(".ds-settings").waitFor({ state: "visible", timeout: 10000 });
      await devPage.locator(".ds-settings-nav button").last().click();
      const skipTour = devPage.locator('button:has-text("Skip tour")');
      if (await skipTour.count()) await skipTour.first().click().catch(() => {});
      await devPage.waitForSelector('[data-testid="my-subscriptions-panel"]', { timeout: 10000 });
      await devPage.locator('[data-testid="my-subscriptions-panel"]').scrollIntoViewIfNeeded();

      // Configure BYOK for Claude
      const claudeCard = devPage.locator('[data-testid="mysub-claude"]');
      await claudeCard.locator('button:has-text("My own")').click();
      await devPage.locator('[data-testid="mysub-cred-claude"]').fill("sk-ant-nadia-own-5555");
      await devPage.locator('[data-testid="mysub-url-claude"]').fill(mockUrl);
      await devPage.locator('[data-testid="mysub-save-claude"]').click();
      await devPage.waitForSelector('text=••••5555', { timeout: 10000 });
      await devPage.locator('[data-testid="mysub-test-claude"]').click();
      await devPage.waitForFunction(
        () => (document.querySelector('[data-testid="mysub-status-claude"]')?.textContent || "").includes("OK (HTTP 200"),
        { timeout: 10000 },
      );
      await snapBothThemes(devPage, "09-devbox-my-subscriptions");
      await devCtx.close();

      // --- 5. ADMIN SEES USER BYOK MODE (NEVER SECRET) & DELETES USER WITH CONFIRM ---
      await openDockApp("Users");
      await page.locator('text=Nadia Tester').first().click();
      await page.waitForSelector('[data-testid="uhud-save-profile"]', { timeout: 10000 });
      await page.waitForSelector('.ds-uhud:has-text("own key")', { timeout: 10000 });
      const uhudText = await page.locator('.ds-uhud').innerText();
      assert.match(uhudText, /own key/i, "Admin must see that user is on own key for Claude");
      assert.equal(uhudText.includes("sk-ant-nadia-own-5555"), false, "Admin must never see user's BYOK secret");

      // Delete Nadia with email confirmation
      await page.locator('[data-testid="uhud-delete-btn"]').click();
      await page.locator('[data-testid="uhud-delete-confirm-input"]').fill("nadia@devspace.local");
      await page.locator('[data-testid="uhud-delete-confirm-btn"]').click();
      await page.waitForTimeout(500);
      assert.equal(await page.locator('text=Nadia Tester').count(), 0, "Deleted user must disappear from users list");

      const video = page.video();
      await adminCtx.close();
      if (captureMedia && video) {
        const rawPath = await video.path();
        const target = path.join(mediaDir, "walkthrough.webm");
        await fs.rename(rawPath, target).catch(async () => {
          await fs.copyFile(rawPath, target);
          await fs.unlink(rawPath).catch(() => {});
        });
      }
      console.log(`Phase 16 E2E PASS! Mock upstream hits: ${mockHits}. Media dir: ${captureMedia ? mediaDir : "disabled"}`);
    } finally {
      await browser.close();
    }
  } finally {
    mockUpstream.close();
    for (const p of procs) {
      try { p.kill("SIGTERM"); } catch {}
    }
    await runCmd("psql", [
      adminPgUrl,
      "-c",
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${dbName}' AND pid <> pg_backend_pid();`,
      "-c",
      `DROP DATABASE IF EXISTS ${dbName};`,
    ]).catch(() => {});
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
