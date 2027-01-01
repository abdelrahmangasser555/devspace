import { z, type McpServer } from "@devspace/mcp-kit";
import { callAdminApi, toolText } from "./api.js";

export function registerTools(server: McpServer, userId: string, token = "") {
  const run = async (path: string, options?: { method?: string; body?: unknown }) =>
    toolText(await callAdminApi(token, path, options));

  server.tool("admin_permissions", "Read the signed-in admin permissions.", {}, async () =>
    run("/v1/me/permissions"),
  );

  server.tool(
    "get_user_devbox_access",
    "Read a user's apps, channels, region, and quotas.",
    { userId: z.string() },
    async ({ userId: targetId }) => run(`/v1/admin/users/${targetId}/devbox-access`),
  );

  server.tool(
    "set_user_apps",
    "Enable or disable T3 Code or OpenBot for a user.",
    { userId: z.string(), appId: z.string(), enabled: z.boolean() },
    async ({ userId: targetId, appId, enabled }) =>
      run(`/v1/admin/users/${targetId}/apps`, {
        method: "PUT",
        body: { apps: [{ appId, enabled }] },
      }),
  );

  server.tool(
    "set_user_channels",
    "Assign a release channel to a user's app for A/B testing.",
    { userId: z.string(), appId: z.string(), channel: z.string() },
    async ({ userId: targetId, appId, channel }) =>
      run(`/v1/admin/users/${targetId}/channels`, {
        method: "PUT",
        body: { channels: [{ appId, channel }] },
      }),
  );

  server.tool(
    "set_user_quota",
    "Set a consumption quota scaffold for one AI provider.",
    { userId: z.string(), provider: z.string(), period: z.string(), limitUnits: z.number() },
    async ({ userId: targetId, provider, period, limitUnits }) =>
      run(`/v1/admin/users/${targetId}/quotas`, {
        method: "PUT",
        body: { provider, period, limitUnits },
      }),
  );

  server.tool("list_features", "List global feature switches.", {}, async () => run("/v1/admin/features"));

  server.tool(
    "set_feature",
    "Enable or disable a feature for every user. Disabling releases reserved resources.",
    { featureId: z.string(), enabled: z.boolean() },
    async ({ featureId, enabled }) =>
      run(`/v1/admin/features/${featureId}`, { method: "PUT", body: { enabled } }),
  );

  server.tool(
    "list_app_releases",
    "List releases for an app and channel, including the previous version.",
    { appId: z.string(), channel: z.string().optional() },
    async ({ appId, channel }) =>
      run(`/v1/admin/apps/${appId}/releases?channel=${encodeURIComponent(channel ?? "stable")}`),
  );

  server.tool(
    "register_app_release",
    "Register an app release with notes and keep the previous version.",
    { appId: z.string(), version: z.string(), notes: z.string(), channel: z.string().optional() },
    async ({ appId, version, notes, channel }) =>
      run(`/v1/admin/apps/${appId}/releases`, {
        method: "POST",
        body: { version, notes, channel: channel ?? "stable" },
      }),
  );

  server.tool(
    "rollback_app_release",
    "Roll an app channel back to the previous version.",
    { appId: z.string(), channel: z.string().optional() },
    async ({ appId, channel }) =>
      run(`/v1/admin/apps/${appId}/rollback`, {
        method: "POST",
        body: { channel: channel ?? "stable" },
      }),
  );

  server.tool(
    "get_devbox_defaults",
    "Read the default setup for new users' devboxes.",
    { regionId: z.string().optional() },
    async ({ regionId }) =>
      run(regionId ? `/v1/admin/devbox-defaults?regionId=${encodeURIComponent(regionId)}` : "/v1/admin/devbox-defaults"),
  );

  server.tool(
    "set_devbox_defaults",
    "Update the default setup, including the default OpenBot instance.",
    {
      regionId: z.string().optional(),
      apps: z.array(z.string()),
      channel: z.string(),
      instanceId: z.string(),
      displayName: z.string(),
    },
    async ({ regionId, apps, channel, instanceId, displayName }) =>
      run("/v1/admin/devbox-defaults", {
        method: "PUT",
        body: {
          regionId: regionId ?? null,
          apps,
          channel,
          openbotInstance: { enabled: true, instanceId, displayName },
        },
      }),
  );

  server.tool(
    "list_region_migrations",
    "Read the region migration audit trail for a user.",
    { userId: z.string() },
    async ({ userId: targetId }) => run(`/v1/admin/users/${targetId}/region-migrations`),
  );

  server.tool(
    "migrate_user_region",
    "Move a user's devbox assignment to another region and record the audit trail.",
    { userId: z.string(), toRegionId: z.string(), reason: z.string().optional() },
    async ({ userId: targetId, toRegionId, reason }) =>
      run(`/v1/admin/users/${targetId}/region-migrations`, {
        method: "POST",
        body: { toRegionId, reason: reason ?? "" },
      }),
  );

  server.tool("list_pending_skills", "List uploaded skills waiting for marketplace approval.", {}, async () =>
    run("/v1/admin/skills/pending"),
  );

  server.tool(
    "approve_skill",
    "Publish a pending uploaded skill to the public catalogue.",
    { id: z.string() },
    async ({ id }) => run(`/v1/admin/skills/${encodeURIComponent(id)}/approve`, { method: "POST" }),
  );

  server.tool(
    "reject_skill",
    "Reject a pending uploaded skill. It stays private.",
    { id: z.string(), reason: z.string().optional() },
    async ({ id, reason }) =>
      run(`/v1/admin/skills/${encodeURIComponent(id)}/reject`, {
        method: "POST",
        body: { reason: reason ?? "" },
      }),
  );

  void userId;
}

export const TOOL_EXAMPLES: Record<string, Record<string, unknown>> = {
  admin_permissions: {},
  get_user_devbox_access: { userId: "usr_example" },
  set_user_apps: { userId: "usr_example", appId: "openbot", enabled: true },
  set_user_channels: { userId: "usr_example", appId: "t3code", channel: "stable" },
  set_user_quota: { userId: "usr_example", provider: "claude", period: "monthly", limitUnits: 100 },
  list_features: {},
  set_feature: { featureId: "t3code", enabled: true },
  list_app_releases: { appId: "t3code", channel: "stable" },
  register_app_release: { appId: "t3code", version: "0.0.1", notes: "example", channel: "stable" },
  rollback_app_release: { appId: "t3code", channel: "stable" },
  get_devbox_defaults: {},
  set_devbox_defaults: {
    apps: ["t3code", "openbot"],
    channel: "stable",
    instanceId: "default",
    displayName: "DevSpace OpenBot",
  },
  list_region_migrations: { userId: "usr_example" },
  migrate_user_region: { userId: "usr_example", toRegionId: "local", reason: "example" },
  list_pending_skills: {},
  approve_skill: { id: "skl_example" },
  reject_skill: { id: "skl_example", reason: "not suitable" },
};
