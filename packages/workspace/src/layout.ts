export const VIRTUAL_ROOT = "/workspaces";
export const HIDDEN_DIR = ".devspace";

export const LAYOUT = {
  virtualRoot: VIRTUAL_ROOT,
  hidden: HIDDEN_DIR,
  skills: ".devspace/skills",
  brain: ".devspace/brain",
  studio: ".devspace/studio",
  launcher: ".devspace/launcher",
  cache: ".devspace/cache",
} as const;

export const HIDDEN_DIRS = [LAYOUT.skills, LAYOUT.brain, LAYOUT.studio, LAYOUT.launcher, LAYOUT.cache] as const;

export const WORKSPACE_LIMITS = {
  maxName: 120,
  defaultQuotaBytes: 40 * 1024 * 1024 * 1024,
  laptopQuotaBytes: 12 * 1024 * 1024 * 1024,
  vpsQuotaBytes: 24 * 1024 * 1024 * 1024,
  simulatedWakeBudgetMs: 500,
} as const;

export type SleepState = "awake" | "sleeping";

/** Env a pod or local spawn process should see. Virtual paths, not host paths. */
export function layoutEnv(options: {
  mcpGatewayUrl?: string;
  aiProxyUrl?: string;
} = {}): Record<string, string> {
  return {
    DEVSPACE_WORKSPACE_ROOT: VIRTUAL_ROOT,
    DEVSPACE_SKILLS_DIR: `${VIRTUAL_ROOT}/${LAYOUT.skills}`,
    DEVSPACE_BRAIN_DIR: `${VIRTUAL_ROOT}/${LAYOUT.brain}`,
    DEVSPACE_STUDIO_DIR: `${VIRTUAL_ROOT}/${LAYOUT.studio}`,
    DEVSPACE_LAUNCHER_DIR: `${VIRTUAL_ROOT}/${LAYOUT.launcher}`,
    DEVSPACE_MCP_GATEWAY_URL: options.mcpGatewayUrl ?? process.env.DEVSPACE_MCP_GATEWAY_URL ?? "http://127.0.0.1:3200/mcp",
    DEVSPACE_AI_PROXY_URL: options.aiProxyUrl ?? process.env.DEVSPACE_AI_PROXY_URL ?? process.env.AI_PROXY_URL ?? "http://127.0.0.1:8080",
  };
}
