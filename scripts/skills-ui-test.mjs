#!/usr/bin/env node
/**
 * End-to-end Playwright UI tests for Phase 2 (Skills app in Dev Box + moderation in Admin Desktop).
 * Runs against a live local @devspace/api, @devspace/dev-box preview, and @devspace/admin-desktop preview.
 */
import assert from "node:assert/strict";
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const DEVBOX_URL = process.env.DEVBOX_URL || "http://127.0.0.1:1421";
const ADMIN_URL = process.env.ADMIN_URL || "http://127.0.0.1:1420";
const API_URL = process.env.DEVSPACE_API_URL || "http://127.0.0.1:3001";
const WORKSPACE_ROOT = process.env.DEVSPACE_WORKSPACE_ROOT || "";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@devspace.local";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "change-me-admin";
const OPEN_BUDGET_MS = 800;

/** Minimal uncompressed ZIP builder (no external deps) for testing .zip upload. */
function buildStoredZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[i] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  for (const [name, content] of Object.entries(entries)) {
    const nameBuf = Buffer.from(name, "utf8");
    const dataBuf = Buffer.from(content, "utf8");
    const crc = crc32(dataBuf);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);
    localParts.push(local, dataBuf);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralParts.push(central);

    offset += local.length + dataBuf.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(Object.keys(entries).length, 8);
  eocd.writeUInt16LE(Object.keys(entries).length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

async function signIn(page, url, storageKey) {
  await page.addInitScript(({ api, key }) => {
    sessionStorage.setItem("devspace.boot.played.v1", "1");
    localStorage.setItem(key, api);
  }, { api: API_URL, key: storageKey });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
  const email = page.getByLabel(/^email$/i);
  if (await email.count()) {
    await email.fill(ADMIN_EMAIL);
    await page.locator('input[type="password"]').fill(ADMIN_PASSWORD);
    await page.getByRole("button", { name: /sign in/i }).click();
  }
  await page.locator(".ds-desktop").waitFor({ state: "visible", timeout: 30_000 });
}

const browser = await chromium.launch({
  headless: true,
  args: ["--disable-gpu", "--disable-dev-shm-usage", "--no-sandbox"],
});

const runTag = Date.now().toString(36).slice(-5);
const results = {};

try {
  // 1. Open Dev Box and measure Skills app open time (U4)
  const devCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await devCtx.newPage();
  await signIn(page, DEVBOX_URL, "devspace-dev-box-api");

  const skillsDock = page.getByRole("button", { name: /^Open Skills$/i }).first();
  await skillsDock.waitFor({ state: "visible", timeout: 15_000 });

  const t0 = performance.now();
  await skillsDock.click();
  await page.locator('[data-testid="skills-app"]').waitFor({ state: "visible", timeout: 10_000 });
  await page.locator('[data-skill-slug]').first().waitFor({ state: "visible", timeout: 10_000 });
  const openMs = Math.round(performance.now() - t0);
  results.openMs = openMs;
  assert.ok(openMs < OPEN_BUDGET_MS, `Skills app opened in ${openMs}ms (budget < ${OPEN_BUDGET_MS}ms)`);
  console.log(`[PASS] U4: Skills app opened in ${openMs}ms (< ${OPEN_BUDGET_MS}ms)`);

  // Check curated skills loaded
  const initialCount = await page.locator("[data-skill-slug]").count();
  assert.ok(initialCount >= 12, `Expected at least 12 curated skills, got ${initialCount}`);

  // 2. Keyboard accessibility: '/' focuses search, empty state, reset, Enter opens drawer, Escape closes drawer (U2, U3)
  await page.keyboard.press("/");
  const searchInput = page.getByLabel("Search skills marketplace");
  await assert.doesNotReject(async () => {
    const focused = await searchInput.evaluate((el) => document.activeElement === el);
    assert.equal(focused, true, "'/' shortcut should focus search input");
  });

  await searchInput.fill("zzznonexistentskill999");
  await page.getByText("No matching skills found").waitFor({ state: "visible", timeout: 5_000 });
  await page.getByRole("button", { name: /Reset filters/i }).click();
  await page.locator("[data-skill-slug]").first().waitFor({ state: "visible", timeout: 5_000 });
  console.log("[PASS] U2: Empty search state and reset filters verified");

  // Search for debug skill and open via keyboard Enter
  await searchInput.fill("debug");
  await page.waitForTimeout(350);
  const firstRow = page.locator("[data-skill-slug]").first();
  const targetSlug = await firstRow.getAttribute("data-skill-slug");
  assert.ok(targetSlug, "Expected a matching skill slug");
  await firstRow.focus();
  await page.keyboard.press("Enter");

  const drawer = page.locator(".ds-skills-drawer");
  await drawer.waitFor({ state: "visible", timeout: 5_000 });
  await drawer.locator(".ds-skill-md").waitFor({ state: "visible", timeout: 5_000 });

  // Escape closes drawer without closing the Skills app window
  await page.keyboard.press("Escape");
  await drawer.waitFor({ state: "hidden", timeout: 5_000 });
  await page.locator('[data-testid="skills-app"]').waitFor({ state: "visible", timeout: 2_000 });
  console.log("[PASS] U3: Keyboard '/', Enter-to-open-drawer, and Escape-to-close-drawer verified");

  // 3. Install skill and verify canonical folder + symlinks on disk (U1)
  // Reset this test's own state first: a previous run (or a failed run) may have left the skill installed,
  // in which case the row shows "Installed" instead of an Install button.
  await page.evaluate(
    async ({ apiUrl, slug }) => {
      await fetch(`${apiUrl}/v1/skills/installed/${encodeURIComponent(slug)}`, { method: "DELETE", credentials: "include" });
    },
    { apiUrl: API_URL, slug: targetSlug },
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator('[data-testid="skills-app"]').waitFor({ state: "visible", timeout: 10_000 }).catch(async () => {
    await page.getByRole("button", { name: /^Open Skills$/i }).first().click();
    await page.locator('[data-testid="skills-app"]').waitFor({ state: "visible", timeout: 10_000 });
  });
  await page.getByLabel("Search skills marketplace").fill("debug");
  await page.waitForTimeout(350);
  await firstRow.waitFor({ state: "visible", timeout: 5_000 });
  assert.equal(await firstRow.getAttribute("data-skill-slug"), targetSlug, "Expected the same skill after reset");
  await firstRow.getByRole("button", { name: /Install/i }).click();
  await firstRow.getByText("Installed").waitFor({ state: "visible", timeout: 10_000 });

  if (WORKSPACE_ROOT) {
    // Find the user workspace dir under WORKSPACE_ROOT
    const { readdirSync } = await import("node:fs");
    const userDirs = readdirSync(WORKSPACE_ROOT);
    let found = false;
    for (const u of userDirs) {
      const base = path.join(WORKSPACE_ROOT, u, "workspaces");
      const canon = path.join(base, ".devspace", "skills", targetSlug, "SKILL.md");
      const claude = path.join(base, ".claude", "skills", targetSlug, "SKILL.md");
      const agents = path.join(base, ".agents", "skills", targetSlug, "SKILL.md");
      const cursor = path.join(base, ".cursor", "rules", `${targetSlug}.mdc`);
      if (existsSync(canon)) {
        assert.ok(existsSync(claude), "Missing G3 Code / Claude symlink");
        assert.ok(existsSync(agents), "Missing Devsist / Agents symlink");
        assert.ok(existsSync(cursor), "Missing Cursor .mdc adapter");
        assert.equal(realpathSync(claude), realpathSync(canon), "Claude path must resolve to canonical SKILL.md");
        assert.equal(realpathSync(agents), realpathSync(canon), "Agents path must resolve to canonical SKILL.md");
        assert.ok(readFileSync(cursor, "utf8").length > 10, "Cursor .mdc should not be empty");
        found = true;
        break;
      }
    }
    assert.ok(found, `Installed skill ${targetSlug} not found under ${WORKSPACE_ROOT}`);
    console.log(`[PASS] U1: Verified canonical file + G3 Code, Devsist, and Cursor adapters on disk for ${targetSlug}`);
  }

  // 4. Switch to My skills, verify agent tags, Sync, and Uninstall
  await page.getByRole("radio", { name: /My skills/i }).click();
  const instRow = page.locator(`[data-installed-slug="${targetSlug}"]`);
  await instRow.waitFor({ state: "visible", timeout: 5_000 });
  for (const agentName of ["G3 Code", "Devsist", "Cursor"]) {
    await instRow.getByText(agentName).waitFor({ state: "visible", timeout: 3_000 });
  }
  await instRow.getByRole("button", { name: /Sync/i }).click();
  await page.waitForTimeout(300);
  await instRow.getByRole("button", { name: /Uninstall/i }).click();
  await instRow.waitFor({ state: "hidden", timeout: 5_000 });
  console.log("[PASS] U1: My skills agent visibility, sync, and uninstall verified");

  // 5. Upload tab: test preview across all supported formats + validation error + save + publish
  await page.getByRole("radio", { name: /^Upload$/i }).click();
  await page.getByRole("radio", { name: /Paste source/i }).click();

  const formatCases = [
    {
      name: "SKILL.md",
      filename: "SKILL.md",
      content: `---\nname: Demo Skill MD\ndescription: Verifies SKILL.md upload preview.\nversion: 1.0.0\ncategory: coding\ntags: [demo]\n---\n# Demo Skill MD\n\nRun checks before shipping.`,
    },
    {
      name: "Cursor .mdc",
      filename: "cursor-rule.mdc",
      content: `---\ndescription: Enforce strict TypeScript checks\nglobs: ["**/*.ts"]\nalwaysApply: false\n---\nAlways run tsc before commit.`,
    },
    {
      name: "AGENTS.md",
      filename: "AGENTS.md",
      content: `# Agents Guide\n\nFollow repository conventions and keep functions small.`,
    },
    {
      name: "Codex prompt",
      filename: "codex-review.md",
      format: "codex_prompt",
      content: `# Codex Review\n\nCheck every diff for regressions and missing tests.`,
    },
    {
      name: "JSON",
      filename: "skill.json",
      content: JSON.stringify({
        name: "Json Skill",
        description: "Skill uploaded as JSON.",
        version: "1.0.0",
        category: "ops",
        body: "# Json Skill\n\nInspect logs before restarting services.",
      }),
    },
    {
      name: "YAML",
      filename: "skill.yaml",
      content: `name: Yaml Skill\ndescription: Skill uploaded as YAML.\nversion: 1.0.0\ncategory: docs\nbody: |\n  # Yaml Skill\n  Keep docs concise.`,
    },
  ];

  for (const tc of formatCases) {
    await page.getByLabel("Source format").selectOption(tc.format ?? "auto");
    await page.getByLabel("Skill filename").fill(tc.filename);
    await page.getByLabel("Skill source content").fill(tc.content);
    await page.getByRole("button", { name: /Preview formats/i }).click();
    await page.locator('[data-testid="upload-preview"]').waitFor({ state: "visible", timeout: 5_000 });
    const out = await page.locator('[data-testid="preview-format-output"]').textContent();
    assert.ok(out && out.length > 20, `Empty preview for ${tc.name}`);
  }
  console.log("[PASS] U1: Preview verified for SKILL.md, Cursor .mdc, AGENTS.md, Codex prompt, JSON, and YAML");

  // Test ZIP upload + invalid zip-slip rejection
  await page.getByRole("radio", { name: /Drop or pick file/i }).click();
  await page.getByLabel("Source format").selectOption("auto");
  const badZip = buildStoredZip({ "../evil.txt": "nope" });
  await page.getByLabel("Choose skill file").setInputFiles({
    name: "evil.zip",
    mimeType: "application/zip",
    buffer: badZip,
  });
  await page.locator('[data-testid="upload-error"]').waitFor({ state: "visible", timeout: 5_000 });
  console.log("[PASS] U1/U2: Malicious zip-slip rejected with visible validation alert");

  // Upload a valid ZIP skill, save it, and publish for admin approval
  const approvedSlug = `ui-approved-${runTag}`;
  const goodZip = buildStoredZip({
    "SKILL.md": `---\nname: UI Approved ${runTag}\nslug: ${approvedSlug}\ndescription: Uploaded via ZIP and approved in Admin Desktop.\nversion: 1.0.0\ncategory: coding\ntags: [e2e, zip]\n---\n# UI Approved ${runTag}\n\nCreated during Playwright UI verification.`,
    "notes.txt": "Helper note bundled inside the zip archive.\n",
  });
  await page.getByLabel("Choose skill file").setInputFiles({
    name: `${approvedSlug}.zip`,
    mimeType: "application/zip",
    buffer: goodZip,
  });
  await page.locator('[data-testid="upload-preview"]').waitFor({ state: "visible", timeout: 5_000 });
  // Check generated Cursor .mdc tab in preview
  await page.getByRole("tab", { name: "Cursor .mdc" }).click();
  const mdcText = await page.locator('[data-testid="preview-format-output"]').textContent();
  assert.ok(mdcText?.includes("description:"), "Generated Cursor .mdc preview should include frontmatter");

  await page.getByRole("button", { name: /Save skill/i }).click();
  await page.locator('[data-testid="saved-skill-status"]').waitFor({ state: "visible", timeout: 8_000 });
  await page.getByRole("button", { name: /Publish to marketplace/i }).click();
  await page.locator('[data-testid="saved-skill-status"]').getByText("pending review").waitFor({ state: "visible", timeout: 8_000 });
  console.log(`[PASS] U1: Uploaded ZIP skill ${approvedSlug}, saved, and published (pending review)`);

  // Also upload a second skill to test admin rejection with reason
  const rejectedSlug = `ui-reject-${runTag}`;
  const rejZip = buildStoredZip({
    "SKILL.md": `---\nname: UI Reject ${runTag}\nslug: ${rejectedSlug}\ndescription: Uploaded to verify admin rejection with reason.\nversion: 1.0.0\ncategory: coding\n---\n# UI Reject ${runTag}\n\nTest rejection flow.`,
  });
  await page.getByLabel("Choose skill file").setInputFiles({
    name: `${rejectedSlug}.zip`,
    mimeType: "application/zip",
    buffer: rejZip,
  });
  await page.locator('[data-testid="upload-preview"]').waitFor({ state: "visible", timeout: 5_000 });
  await page.getByRole("button", { name: /Save skill/i }).click();
  await page.locator('[data-testid="saved-skill-status"]').waitFor({ state: "visible", timeout: 8_000 });
  await page.getByRole("button", { name: /Publish to marketplace/i }).click();
  await page.locator('[data-testid="saved-skill-status"]').getByText("pending review").waitFor({ state: "visible", timeout: 8_000 });

  // 6. Admin Desktop moderation: approve one, reject one with reason
  const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const adminPage = await adminCtx.newPage();
  await signIn(adminPage, ADMIN_URL, "devspace-admin-api");

  await adminPage.getByRole("button", { name: /^Open Skills$/i }).first().click();
  await adminPage.locator('[data-testid="admin-skills-app"]').waitFor({ state: "visible", timeout: 10_000 });

  const approveRow = adminPage.locator(`[data-pending-slug="${approvedSlug}"]`);
  await approveRow.waitFor({ state: "visible", timeout: 8_000 });
  await approveRow.getByRole("button", { name: /Approve/i }).click();
  await approveRow.waitFor({ state: "hidden", timeout: 8_000 });
  console.log(`[PASS] U1: Admin approved ${approvedSlug}`);

  const rejectRow = adminPage.locator(`[data-pending-slug="${rejectedSlug}"]`);
  await rejectRow.waitFor({ state: "visible", timeout: 8_000 });
  await rejectRow.getByRole("button", { name: /^Reject$/i }).click();
  await rejectRow.getByPlaceholder(/Reason for rejection/i).fill("Needs clearer usage examples");
  await rejectRow.getByRole("button", { name: /Confirm reject/i }).click();
  await rejectRow.waitFor({ state: "hidden", timeout: 8_000 });
  console.log(`[PASS] U1: Admin rejected ${rejectedSlug} with reason`);

  // 7. Back in Dev Box: verify approved skill is now public in Marketplace, and rejected skill shows rejected in My skills
  await page.getByRole("radio", { name: /^Marketplace$/i }).click();
  await page.getByLabel("Refresh skills").click();
  await page.getByLabel("Search skills marketplace").fill(runTag);
  await page.waitForTimeout(350);
  await page.locator(`[data-skill-slug="${approvedSlug}"]`).waitFor({ state: "visible", timeout: 8_000 });

  await page.getByRole("radio", { name: /My skills/i }).click();
  await page.locator(`[data-upload-slug="${rejectedSlug}"]`).getByText("rejected").waitFor({ state: "visible", timeout: 8_000 });
  console.log("[PASS] U1: Approved skill is public in Marketplace and rejected skill shows rejected in My skills");

  await adminCtx.close();
  await devCtx.close();
  console.log("ALL SKILLS UI E2E TESTS PASSED:", JSON.stringify(results));
} finally {
  await browser.close();
}
