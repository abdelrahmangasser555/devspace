import type { CommandSearchItem, CommandSearchProvider } from "@devspace/ui";
import { apiRequest } from "./transport.js";
import { requestOpenInStudio } from "./studio-bridge.js";

type FsListRes = {
  entries: Array<{ name: string; path: string; kind: "file" | "dir" | "project"; branch?: string | null }>;
};
type MarketplaceCatRes = {
  entries: Array<{ id: string; slug: string; name: string; publisher: string; description: string; status: string; categories: string[] }>;
};
type SkillsListRes = {
  skills: Array<{ id: string; slug: string; name: string; summary?: string; category?: string }>;
};
type BrainSearchRes = {
  hits: Array<{ path: string; title?: string; snippet?: string; kind?: string }>;
};
type StudioItem = { id: string; title?: string; path?: string; updatedAt?: string };
type StudioProjectsRes = {
  projects?: StudioItem[];
  decks?: StudioItem[];
  models?: StudioItem[];
  items?: StudioItem[];
};

export function createDevBoxSearchProviders(opts: {
  openApp: (appId: string) => void;
}): CommandSearchProvider[] {
  const { openApp } = opts;

  return [
    {
      id: "explorer-files",
      category: "files",
      label: "Explorer",
      async search(query) {
        try {
          const data = await apiRequest<FsListRes>("/v1/devbox/fs/list?path=%2Fworkspaces");
          const q = query.toLowerCase();
          return (data.entries ?? [])
            .filter((e) => !q || e.name.toLowerCase().includes(q) || (e.branch ?? "").toLowerCase().includes(q))
            .slice(0, 8)
            .map<CommandSearchItem>((e) => ({
              id: `file:${e.path}`,
              category: "files",
              title: e.name,
              subtitle: e.branch ? `${e.path} · ${e.branch}` : e.path,
              badge: e.kind,
              keywords: `explorer file folder project ${e.name} ${e.branch ?? ""}`,
              onSelect: () => openApp("explorer"),
            }));
        } catch {
          return [];
        }
      },
    },
    {
      id: "marketplace-connectors",
      category: "marketplace",
      label: "Marketplace",
      async search(query) {
        try {
          const qs = query ? `?q=${encodeURIComponent(query)}&limit=8` : "?limit=6";
          const data = await apiRequest<MarketplaceCatRes>(`/v1/marketplace/catalogue${qs}`);
          return (data.entries ?? []).slice(0, 8).map<CommandSearchItem>((c) => ({
            id: `mcp:${c.id}`,
            category: "marketplace",
            title: c.name,
            subtitle: `${c.publisher} · ${c.description}`,
            badge: c.status === "verified" ? "Verified MCP" : "MCP",
            keywords: `marketplace mcp connector ${c.slug} ${c.name} ${c.publisher} ${c.categories.join(" ")}`,
            onSelect: () => openApp("marketplace"),
          }));
        } catch {
          return [];
        }
      },
    },
    {
      id: "skills-catalogue",
      category: "skills",
      label: "Skills",
      async search(query) {
        try {
          const qs = query ? `?q=${encodeURIComponent(query)}&limit=8` : "?limit=6";
          const data = await apiRequest<SkillsListRes>(`/v1/skills${qs}`);
          return (data.skills ?? []).slice(0, 8).map<CommandSearchItem>((s) => ({
            id: `skill:${s.id}`,
            category: "skills",
            title: s.name,
            subtitle: s.summary ?? s.slug,
            badge: s.category ?? "Skill",
            keywords: `skill ${s.slug} ${s.name} ${s.category ?? ""}`,
            onSelect: () => openApp("skills"),
          }));
        } catch {
          return [];
        }
      },
    },
    {
      id: "brain-search",
      category: "brain",
      label: "Brain",
      async search(query) {
        if (!query) return [];
        try {
          const data = await apiRequest<BrainSearchRes>(`/v1/brain/search?q=${encodeURIComponent(query)}&limit=8`);
          return (data.hits ?? []).slice(0, 8).map<CommandSearchItem>((h, i) => ({
            id: `brain:${h.path}:${i}`,
            category: "brain",
            title: h.title ?? h.path,
            subtitle: h.snippet ?? h.path,
            badge: h.kind ?? "Brain",
            keywords: `brain note project journal money ${h.path}`,
            onSelect: () => openApp("brain"),
          }));
        } catch {
          return [];
        }
      },
    },
    {
      id: "studio-artefacts",
      category: "studio",
      label: "Studio",
      async search(query) {
        const q = query.toLowerCase();
        const endpoints: Array<{ url: string; appId: "video" | "presentations" | "finance" | "documents" | "diagrams"; badge: string }> = [
          { url: "/v1/studio/video/projects", appId: "video", badge: "Video" },
          { url: "/v1/studio/presentations/decks", appId: "presentations", badge: "Slides" },
          { url: "/v1/studio/finance/models", appId: "finance", badge: "Finance" },
          { url: "/v1/studio/documents", appId: "documents", badge: "Docs" },
          { url: "/v1/studio/diagrams", appId: "diagrams", badge: "Diagrams" },
        ];
        const settled = await Promise.allSettled(
          endpoints.map(async (ep) => {
            const res = await apiRequest<StudioProjectsRes>(ep.url);
            const list = res.projects ?? res.decks ?? res.models ?? res.items ?? [];
            return list
              .filter((item) => !q || (item.title ?? "").toLowerCase().includes(q) || item.id.toLowerCase().includes(q))
              .slice(0, 4)
              .map<CommandSearchItem>((item) => ({
                id: `studio:${ep.appId}:${item.id}`,
                category: "studio",
                title: item.title || item.id,
                subtitle: item.path ?? `Open in ${ep.badge} player`,
                badge: ep.badge,
                keywords: `studio ${ep.badge} ${item.title ?? ""} ${item.id}`,
                onSelect: () => {
                  if (item.path) requestOpenInStudio(ep.appId, item.path, openApp);
                  else openApp(ep.appId);
                },
              }));
          }),
        );
        const out: CommandSearchItem[] = [];
        for (const r of settled) {
          if (r.status === "fulfilled") out.push(...r.value);
        }
        return out;
      },
    },
  ];
}
