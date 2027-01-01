import assert from "node:assert/strict";
import test from "node:test";
import { ApiError, createApiClient, type ApiTransport } from "./index.js";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("sign-in posts email and password through the transport", async () => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const transport: ApiTransport = {
    async request(path, init) {
      calls.push({ path, init });
      return jsonResponse(200, { ok: true, user: { id: "usr_1" } });
    },
  };
  const client = createApiClient(transport);
  const result = await client.signIn("admin@devspace.local", "secret");
  assert.equal(calls[0]?.path, "/api/auth/sign-in/email");
  assert.equal(calls[0]?.init?.method, "POST");
  assert.deepEqual(result, { ok: true, user: { id: "usr_1" } });
});

test("devbox access reads through the typed client", async () => {
  const calls: Array<{ path: string }> = [];
  const transport: ApiTransport = {
    async request(path) {
      calls.push({ path });
      return jsonResponse(200, { userId: "usr_1", apps: [], quotas: [] });
    },
  };
  const client = createApiClient(transport);
  await client.getUserDevboxAccess("usr_1");
  assert.equal(calls[0]?.path, "/v1/admin/users/usr_1/devbox-access");
});

test("listServers calls the servers admin route", async () => {
  const calls: Array<{ path: string }> = [];
  const transport: ApiTransport = {
    async request(path) {
      calls.push({ path });
      return jsonResponse(200, { servers: [] });
    },
  };
  const client = createApiClient(transport);
  await client.listServers("roushdy");
  assert.equal(calls[0]?.path, "/v1/admin/servers?regionId=roushdy");
});

test("connections methods call the area routes", async () => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const transport: ApiTransport = {
    async request(path, init) {
      calls.push({ path, init });
      return jsonResponse(200, { connections: [], connection: { id: "mcp_1" }, ok: true });
    },
  };
  const client = createApiClient(transport);
  await client.listConnections();
  await client.createConnection({
    name: "Drive",
    kind: "google-drive",
    url: "https://drive-mcp.example/mcp",
    secret: "token",
  });
  await client.deleteConnection("mcp_1");
  assert.equal(calls[0]?.path, "/v1/connections");
  assert.equal(calls[1]?.path, "/v1/connections");
  assert.equal(calls[1]?.init?.method, "POST");
  assert.equal(calls[2]?.path, "/v1/connections/mcp_1");
  assert.equal(calls[2]?.init?.method, "DELETE");
});

test("skills methods call catalogue, install, and admin routes", async () => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const transport: ApiTransport = {
    async request(path, init) {
      calls.push({ path, init });
      return jsonResponse(200, { skills: [], nextCursor: null, total: 0, skill: { id: "skl_1" }, ok: true });
    },
  };
  const client = createApiClient(transport);
  await client.listSkillsCatalogue({ q: "review", limit: 10 });
  await client.getSkill("skl_1");
  await client.installSkill("skl_1");
  await client.listInstalledSkills();
  await client.uninstallSkill("code-review");
  await client.updateInstalledSkill("code-review");
  await client.uploadSkill({ filename: "SKILL.md", content: "---\nname: demo\ndescription: Demo skill for the typed client test.\n---\n" });
  await client.publishSkill("skl_1");
  await client.listPendingSkills();
  await client.approveSkill("skl_1");
  await client.rejectSkill("skl_1", { reason: "needs work" });
  assert.equal(calls[0]?.path, "/v1/skills/catalogue?q=review&limit=10");
  assert.equal(calls[1]?.path, "/v1/skills/catalogue/skl_1");
  assert.equal(calls[2]?.path, "/v1/skills/catalogue/skl_1/install");
  assert.equal(calls[2]?.init?.method, "POST");
  assert.equal(calls[3]?.path, "/v1/skills/installed");
  assert.equal(calls[4]?.path, "/v1/skills/installed/code-review");
  assert.equal(calls[4]?.init?.method, "DELETE");
  assert.equal(calls[5]?.path, "/v1/skills/installed/code-review/update");
  assert.equal(calls[6]?.path, "/v1/skills/upload");
  assert.equal(calls[7]?.path, "/v1/skills/skl_1/publish");
  assert.equal(calls[8]?.path, "/v1/admin/skills/pending");
  assert.equal(calls[9]?.path, "/v1/admin/skills/skl_1/approve");
  assert.equal(calls[10]?.path, "/v1/admin/skills/skl_1/reject");
});

test("brain methods call overview, project, log, money, and digest routes", async () => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const transport: ApiTransport = {
    async request(path, init) {
      calls.push({ path, init });
      return jsonResponse(200, { brain: { userId: "usr_1" }, projects: [], entries: [], hits: [], records: [], digests: [], ok: true });
    },
  };
  const client = createApiClient(transport);
  await client.ensureBrain();
  await client.getBrain();
  await client.listBrainProjects({ limit: 20 });
  await client.createBrainProject({ name: "DevTok" });
  await client.getBrainProject("devtok");
  await client.updateBrainProject("devtok", { status: "active" });
  await client.appendBrainLog({ kind: "task", body: "Done." });
  await client.searchBrain({ q: "pr" });
  await client.recordBrainMoney({ direction: "out", amountMinor: 199, category: "subscription" });
  await client.getBrainDigest("2026-12-31");
  await client.listBrainDigests();
  assert.equal(calls[0]?.path, "/v1/brain/ensure");
  assert.equal(calls[0]?.init?.method, "POST");
  assert.equal(calls[1]?.path, "/v1/brain");
  assert.equal(calls[2]?.path, "/v1/brain/projects?limit=20");
  assert.equal(calls[3]?.path, "/v1/brain/projects");
  assert.equal(calls[4]?.path, "/v1/brain/projects/devtok");
  assert.equal(calls[6]?.path, "/v1/brain/logs");
  assert.equal(calls[7]?.path, "/v1/brain/search?q=pr");
  assert.equal(calls[8]?.path, "/v1/brain/money");
  assert.equal(calls[9]?.path, "/v1/brain/digests/2026-12-31");
});

test("studio methods call jobs, streaming, video, presentations, and finance routes", async () => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const transport: ApiTransport = {
    async request(path, init) {
      calls.push({ path, init });
      return jsonResponse(200, { jobs: [], items: [], job: { id: "sjb_1" }, project: { id: "v1" }, deck: { id: "d1" }, model: { id: "m1" } });
    },
  };
  const client = createApiClient(transport);
  await client.listStudioJobs({ limit: 10 });
  await client.getStudioJob("sjb_1");
  await client.cancelStudioJob("sjb_1");
  await client.createStudioStreamTicket({ path: "/workspaces/a.mp4" });
  await client.getStudioFileMeta("/workspaces/a.mp4");
  await client.listStudioVideo();
  await client.createStudioVideo({ title: "Demo" });
  await client.renderStudioVideo("v1", { format: "mp4" });
  await client.createStudioPresentation({ title: "Deck" });
  await client.exportStudioPresentation("d1", { formats: ["html"] });
  await client.createStudioFinanceModel({ title: "Model", assumptions: {} });
  await client.getStudioFinanceActuals({ from: "2026-01-01" });
  await client.createStudioDocument({ title: "Spec", markdown: "# Hi" });
  await client.queryStudioData({ path: "/workspaces/a.csv", sql: "SELECT * FROM input" });
  await client.transformStudioImage({ path: "/workspaces/a.png", width: 32 });
  await client.trimStudioAudio({ path: "/workspaces/a.wav", startMs: 0, endMs: 1000 });
  assert.equal(calls[0]?.path, "/v1/studio/jobs?limit=10");
  assert.equal(calls[12]?.path, "/v1/studio/documents");
  assert.equal(calls[13]?.path, "/v1/studio/data/query");
  assert.equal(calls[14]?.path, "/v1/studio/images/transform");
  assert.equal(calls[15]?.path, "/v1/studio/audio/trim");
  assert.equal(calls[2]?.path, "/v1/studio/jobs/sjb_1/cancel");
  assert.equal(calls[3]?.path, "/v1/studio/stream-ticket");
  assert.equal(calls[6]?.path, "/v1/studio/video");
  assert.equal(calls[8]?.path, "/v1/studio/presentations");
  assert.match(calls[10]?.path ?? "", /\/v1\/studio\/finance\/models/);
});

test("launcher methods call start, status, stop, and handoff routes", async () => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const transport: ApiTransport = {
    async request(path, init) {
      calls.push({ path, init });
      return jsonResponse(200, { apps: [], app: { id: "g3-code", state: "ready" }, handoff: { ticket: "dsh_x" } });
    },
  };
  const client = createApiClient(transport);
  await client.listLauncherApps();
  await client.getLauncherApp("g3-code", { touch: true });
  await client.startLauncherApp("g3-code", { open: { kind: "file", path: "/workspaces/a.ts" } });
  await client.touchLauncherApp("g3-code");
  await client.openLauncherApp("openbot", { kind: "chat", chatId: "cht_1" });
  await client.createLauncherHandoff("g3-code");
  await client.getLauncherHealth("g3-code");
  await client.getLauncherLogs("g3-code", 50);
  await client.getLauncherMetrics("openbot");
  await client.stopLauncherApp("g3-code");
  assert.equal(calls[0]?.path, "/v1/launcher/apps");
  assert.equal(calls[1]?.path, "/v1/launcher/apps/g3-code?touch=1");
  assert.equal(calls[2]?.path, "/v1/launcher/apps/g3-code/start");
  assert.equal(calls[2]?.init?.method, "POST");
  assert.equal(calls[9]?.path, "/v1/launcher/apps/g3-code/stop");
});

test("platform release methods call latest, tauri updater, and admin publish", async () => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const transport: ApiTransport = {
    async request(path, init) {
      calls.push({ path, init });
      return jsonResponse(200, { manifest: {}, signature: "sig", algorithm: "ed25519", releases: [], version: "0.1.0", notes: "", pub_date: "", platforms: {} });
    },
  };
  const client = createApiClient(transport);
  await client.getLatestPlatformRelease("stable");
  await client.getTauriUpdater("linux", "x86_64", "0.1.0", "beta");
  await client.listPlatformReleases("stable");
  await client.publishPlatformRelease({ channel: "stable", manifest: {}, signature: "sig" });
  assert.equal(calls[0]?.path, "/v1/releases/latest?channel=stable");
  assert.match(calls[1]?.path ?? "", /\/v1\/releases\/tauri\/linux\/x86_64\/0\.1\.0/);
  assert.equal(calls[2]?.path, "/v1/admin/platform-releases?channel=stable");
  assert.equal(calls[3]?.path, "/v1/admin/platform-releases");
  assert.equal(calls[3]?.init?.method, "POST");
});

test("usage detail and workspace doctor call the typed routes", async () => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const transport: ApiTransport = {
    async request(path, init) {
      calls.push({ path, init });
      return jsonResponse(200, { units: 0, byClient: [], ok: true, repaired: [], issues: [] });
    },
  };
  const client = createApiClient(transport);
  await client.getUsageDetail({ provider: "grok" });
  await client.getWorkspace();
  await client.doctorWorkspace("usr_1", true);
  assert.equal(calls[0]?.path, "/v1/usage?provider=grok");
  assert.equal(calls[1]?.path, "/v1/workspace");
  assert.equal(calls[2]?.path, "/v1/admin/users/usr_1/workspace/doctor");
});

test("marketplace methods call catalogue, connections, oauth, mcp-config, and admin routes", async () => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const transport: ApiTransport = {
    async request(path, init) {
      calls.push({ path, init });
      return jsonResponse(200, {
        entries: [],
        nextCursor: null,
        total: 0,
        entry: { id: "github" },
        connections: [],
        connection: { id: "mcc_1" },
        ok: true,
        health: { ok: true },
        authorizeUrl: "https://example.com",
        state: "st",
        connectionId: "mcc_1",
        appId: "g3-code",
        skill: { id: "skl_1" },
      });
    },
  };
  const client = createApiClient(transport);
  await client.listMcpCatalogue({ q: "git", limit: 20 });
  await client.getMcpCatalogueEntry("github");
  await client.listMarketplaceConnections();
  await client.createMarketplaceConnection({ label: "AWS prod", url: "https://example.com/mcp", idempotencyKey: "k1" });
  await client.getMarketplaceConnection("mcc_1");
  await client.updateMarketplaceConnection("mcc_1", { enabled: true });
  await client.enableMarketplaceConnection("mcc_1", { enabledApps: { "g3-code": true, openbot: false } });
  await client.testMarketplaceConnection("mcc_1");
  await client.startMarketplaceOAuth("mcc_1");
  await client.refreshMarketplaceOAuth("mcc_1");
  await client.getAppMcpConfig("g3-code");
  await client.getAppMcpConfig("openbot");
  await client.upsertAdminMcpCatalogue({
    slug: "custom",
    name: "Custom",
    publisher: "Acme",
    description: "Custom MCP",
    transport: { kind: "remote", url: "https://example.com/mcp" },
    auth: { type: "none" },
  });
  await client.orgPublishSkill("skl_1", { autoInstall: true });
  await client.deleteMarketplaceConnection("mcc_1");
  assert.equal(calls[0]?.path, "/v1/marketplace/catalogue?q=git&limit=20");
  assert.equal(calls[1]?.path, "/v1/marketplace/catalogue/github");
  assert.equal(calls[2]?.path, "/v1/marketplace/connections");
  assert.equal(calls[3]?.path, "/v1/marketplace/connections");
  assert.equal(calls[3]?.init?.method, "POST");
  assert.equal((calls[3]?.init?.headers as Record<string, string> | undefined)?.["Idempotency-Key"], "k1");
  assert.equal(calls[4]?.path, "/v1/marketplace/connections/mcc_1");
  assert.equal(calls[6]?.path, "/v1/marketplace/connections/mcc_1/enable");
  assert.equal(calls[7]?.path, "/v1/marketplace/connections/mcc_1/test");
  assert.equal(calls[8]?.path, "/v1/marketplace/connections/mcc_1/oauth/start");
  assert.equal(calls[10]?.path, "/v1/apps/g3-code/mcp-config");
  assert.equal(calls[11]?.path, "/v1/apps/openbot/mcp-config");
  assert.equal(calls[12]?.path, "/v1/admin/marketplace/catalogue");
  assert.equal(calls[13]?.path, "/v1/admin/skills/skl_1/org-publish");
  assert.equal(calls[14]?.path, "/v1/marketplace/connections/mcc_1");
  assert.equal(calls[14]?.init?.method, "DELETE");
});

test("failed responses become ApiError", async () => {
  const transport: ApiTransport = {
    async request() {
      return jsonResponse(401, { error: "Sign-in failed." });
    },
  };
  const client = createApiClient(transport);
  await assert.rejects(() => client.signIn("a", "b"), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 401);
    assert.equal(error.message, "Sign-in failed.");
    return true;
  });
});
