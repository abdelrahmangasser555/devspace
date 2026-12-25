import { z, type McpServer } from "@devspace/mcp-kit";
import { createApiCaller, jsonText, type ApiCaller } from "./api.js";

export function registerTools(server: McpServer, _userId: string, callApi: ApiCaller = defaultCaller()) {
  server.tool("list_servers", "List Linux PCs the caller can see, optionally in one region.", {
    regionId: z.string().optional(),
  }, async ({ regionId }) => {
    const query = regionId ? `?regionId=${encodeURIComponent(regionId)}` : "";
    return jsonText(await callApi(`/v1/admin/servers${query}`));
  });

  server.tool("server_health", "Read live health for every visible PC, or one PC by id.", {
    serverId: z.string().optional(),
  }, async ({ serverId }) => {
    if (serverId) return jsonText(await callApi(`/v1/admin/servers/${serverId}/health`));
    return jsonText(await callApi("/v1/admin/servers/health"));
  });

  server.tool("server_metrics", "Read recent CPU, RAM, disk, GPU, and network metrics for one PC.", {
    serverId: z.string(),
    limit: z.number().optional(),
  }, async ({ serverId, limit }) => {
    const query = limit ? `?limit=${limit}` : "";
    return jsonText(await callApi(`/v1/admin/servers/${serverId}/metrics${query}`));
  });

  server.tool("query_logs", "Trace past logs on one PC with optional text, level, and time filters.", {
    serverId: z.string(),
    q: z.string().optional(),
    level: z.string().optional(),
    source: z.string().optional(),
    limit: z.number().optional(),
  }, async ({ serverId, q, level, source, limit }) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (level) params.set("level", level);
    if (source) params.set("source", source);
    if (limit) params.set("limit", String(limit));
    const query = params.toString() ? `?${params}` : "";
    return jsonText(await callApi(`/v1/admin/servers/${serverId}/logs${query}`));
  });

  server.tool("live_logs", "Return the newest log lines for one PC. Call again to follow the live tail.", {
    serverId: z.string(),
    afterSeq: z.number().optional(),
    limit: z.number().optional(),
  }, async ({ serverId, afterSeq, limit }) => {
    const params = new URLSearchParams();
    if (afterSeq !== undefined) params.set("afterSeq", String(afterSeq));
    params.set("limit", String(limit ?? 50));
    return jsonText(await callApi(`/v1/admin/servers/${serverId}/logs?${params}`));
  });

  server.tool("analytics_usage", "Summarise per-user cost and averages across regions, providers, and time.", {
    userId: z.string().optional(),
    regionId: z.string().optional(),
    provider: z.string().optional(),
    from: z.string().optional(),
    to: z.string().optional(),
    groupBy: z.string().optional(),
  }, async ({ userId, regionId, provider, from, to, groupBy }) => {
    const params = new URLSearchParams();
    if (userId) params.set("userId", userId);
    if (regionId) params.set("regionId", regionId);
    if (provider) params.set("provider", provider);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (groupBy) params.set("groupBy", groupBy);
    const query = params.toString() ? `?${params}` : "";
    return jsonText(await callApi(`/v1/admin/analytics/usage${query}`));
  });
}

function defaultCaller(): ApiCaller {
  const token = process.env.DEVSPACE_TOKEN ?? "";
  return createApiCaller(token);
}

export const TOOL_EXAMPLES: Record<string, Record<string, string>> = {
  list_servers: { regionId: "roushdy" },
  server_health: { serverId: "srv_example" },
  server_metrics: { serverId: "srv_example" },
  query_logs: { serverId: "srv_example", q: "error" },
  live_logs: { serverId: "srv_example" },
  analytics_usage: { regionId: "roushdy", groupBy: "provider" },
};
