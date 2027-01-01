import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  AdminCatalogueUpsertRequest,
  CatalogueStatus,
  MarketplaceAuthType,
  McpCatalogueEntry,
} from "@devspace/contracts";
import { RefreshIcon, Toggle } from "@devspace/ui";
import type { AdminData } from "./desktop-apps.js";

type SkillRow = {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  version: string;
  visibility?: string;
  origin?: string;
  status?: string;
};

const EMPTY_DRAFT = {
  slug: "",
  name: "",
  publisher: "",
  description: "",
  categories: "productivity",
  docsUrl: "",
  transportKind: "remote" as "remote" | "stdio",
  url: "",
  command: "npx",
  args: "",
  authType: "api_key" as MarketplaceAuthType,
  status: "verified" as CatalogueStatus,
  enabled: true,
  version: "1.0.0",
};

export function MarketplaceAdminApp({ data }: { data: AdminData }) {
  const [section, setSection] = useState<"catalogue" | "skills">("catalogue");
  const [entries, setEntries] = useState<McpCatalogueEntry[]>([]);
  const [skills, setSkills] = useState<SkillRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [autoInstall, setAutoInstall] = useState(true);
  const [busySkillId, setBusySkillId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [catRes, skillRes] = await Promise.all([
        data.api<{ entries: McpCatalogueEntry[] }>("/v1/admin/marketplace/catalogue"),
        data.api<{ skills: SkillRow[] }>("/v1/skills/catalogue?limit=100").catch(() => ({ skills: [] })),
      ]);
      setEntries(catRes.entries ?? []);
      setSkills(skillRes.skills ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load Marketplace catalogue.");
    } finally {
      setLoading(false);
    }
  }, [data]);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.slug.toLowerCase().includes(q) ||
        e.publisher.toLowerCase().includes(q),
    );
  }, [entries, query]);

  const startEdit = (entry?: McpCatalogueEntry) => {
    if (!entry) {
      setDraft(EMPTY_DRAFT);
    } else {
      setDraft({
        slug: entry.slug,
        name: entry.name,
        publisher: entry.publisher,
        description: entry.description,
        categories: entry.categories.join(", "),
        docsUrl: entry.docsUrl ?? "",
        transportKind: entry.transport.kind,
        url: entry.transport.url ?? "",
        command: entry.transport.command ?? "npx",
        args: (entry.transport.args ?? []).join(" "),
        authType: entry.auth.type,
        status: entry.status,
        enabled: entry.enabled,
        version: entry.version,
      });
    }
    setEditing(true);
    setNotice(null);
    setError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const payload: AdminCatalogueUpsertRequest = {
        slug: draft.slug.trim(),
        name: draft.name.trim(),
        publisher: draft.publisher.trim(),
        description: draft.description.trim(),
        categories: draft.categories
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        ...(draft.docsUrl.trim() ? { docsUrl: draft.docsUrl.trim() } : {}),
        transport:
          draft.transportKind === "remote"
            ? { kind: "remote", url: draft.url.trim() }
            : {
                kind: "stdio",
                command: draft.command.trim(),
                args: draft.args.trim().split(/\s+/).filter(Boolean),
              },
        auth: { type: draft.authType },
        status: draft.status,
        enabled: draft.enabled,
        version: draft.version.trim() || "1.0.0",
        verification: draft.docsUrl.trim()
          ? { docsUrl: draft.docsUrl.trim(), checked: new Date().toISOString().slice(0, 10) }
          : {},
      };
      const res = await data.api<{ entry: McpCatalogueEntry }>(
        "/v1/admin/marketplace/catalogue",
        "POST",
        payload,
      );
      setNotice(`Saved catalogue entry "${res.entry.name}" (${res.entry.slug}).`);
      setEditing(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save catalogue entry.");
    } finally {
      setSaving(false);
    }
  };

  const handleOrgPublish = async (skill: SkillRow) => {
    setBusySkillId(skill.id);
    setError(null);
    setNotice(null);
    try {
      await data.api(`/v1/admin/skills/${encodeURIComponent(skill.id)}/org-publish`, "POST", {
        autoInstall,
      });
      setNotice(
        `Org-published "${skill.name}"${autoInstall ? " and installed for company members" : ""}.`,
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not org-publish skill.");
    } finally {
      setBusySkillId(null);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, padding: 14, borderRadius: 10, background: "var(--ds-surface-strong, var(--ds-bg-raise, #12141c))", border: "1px solid var(--ds-line)" }}>
      <div className="ds-toolbar" style={{ flexWrap: "wrap", gap: 8 }}>
        <div style={{ display: "inline-flex", gap: 6 }}>
          <button
            type="button"
            className={`ds-btn ${section === "catalogue" ? "primary" : ""}`}
            onClick={() => setSection("catalogue")}
          >
            MCP Catalogue ({entries.length})
          </button>
          <button
            type="button"
            className={`ds-btn ${section === "skills" ? "primary" : ""}`}
            onClick={() => setSection("skills")}
          >
            Org Skills ({skills.length})
          </button>
        </div>
        <span className="ds-toolbar-spacer" />
        {section === "catalogue" ? (
          <>
            <input
              className="ds-input"
              placeholder="Filter catalogue…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Filter MCP catalogue"
              style={{ width: 200 }}
            />
            <button type="button" className="ds-btn primary" onClick={() => startEdit()}>
              + Add entry
            </button>
          </>
        ) : (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }}>
            <Toggle
              label="Auto-install org-published skills"
              checked={autoInstall}
              onChange={setAutoInstall}
            />
            <span>Auto-install for org</span>
          </span>
        )}
        <button type="button" className="ds-btn" onClick={() => void load()} aria-label="Refresh marketplace admin">
          <RefreshIcon size={14} active={loading} />
        </button>
      </div>

      {notice ? <div className="ds-chip" role="status">{notice}</div> : null}
      {error ? <div className="ds-chip warn" role="alert">{error}</div> : null}

      {section === "catalogue" && editing ? (
        <form
          onSubmit={(e) => void handleSave(e)}
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: 10,
            padding: 14,
            borderRadius: 10,
            border: "1px solid var(--ds-line-strong)",
            background: "var(--ds-surface-soft)",
          }}
        >
          <input className="ds-input" placeholder="Slug (e.g. acme_crm)" value={draft.slug} onChange={(e) => setDraft({ ...draft, slug: e.target.value })} required aria-label="Catalogue slug" />
          <input className="ds-input" placeholder="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required aria-label="Catalogue name" />
          <input className="ds-input" placeholder="Publisher" value={draft.publisher} onChange={(e) => setDraft({ ...draft, publisher: e.target.value })} required aria-label="Catalogue publisher" />
          <input className="ds-input" placeholder="Categories (comma-separated)" value={draft.categories} onChange={(e) => setDraft({ ...draft, categories: e.target.value })} aria-label="Catalogue categories" />
          <input className="ds-input" placeholder="Docs URL" value={draft.docsUrl} onChange={(e) => setDraft({ ...draft, docsUrl: e.target.value })} aria-label="Catalogue docs URL" />
          <select className="ds-input" value={draft.authType} onChange={(e) => setDraft({ ...draft, authType: e.target.value as MarketplaceAuthType })} aria-label="Catalogue auth type">
            <option value="none">No auth</option>
            <option value="oauth2">OAuth 2.0</option>
            <option value="api_key">API key</option>
            <option value="bearer">Bearer</option>
            <option value="aws">AWS</option>
          </select>
          <select className="ds-input" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as CatalogueStatus })} aria-label="Catalogue status">
            <option value="verified">Verified</option>
            <option value="unverified">Unverified</option>
            <option value="deprecated">Deprecated</option>
          </select>
          <select className="ds-input" value={draft.transportKind} onChange={(e) => setDraft({ ...draft, transportKind: e.target.value as "remote" | "stdio" })} aria-label="Catalogue transport">
            <option value="remote">Remote URL</option>
            <option value="stdio">Stdio command</option>
          </select>
          {draft.transportKind === "remote" ? (
            <input className="ds-input" placeholder="https://mcp.example.com/mcp" value={draft.url} onChange={(e) => setDraft({ ...draft, url: e.target.value })} required aria-label="Catalogue MCP URL" />
          ) : (
            <>
              <input className="ds-input" placeholder="Command (npx, uvx, node…)" value={draft.command} onChange={(e) => setDraft({ ...draft, command: e.target.value })} required aria-label="Catalogue stdio command" />
              <input className="ds-input" placeholder="Args" value={draft.args} onChange={(e) => setDraft({ ...draft, args: e.target.value })} aria-label="Catalogue stdio args" />
            </>
          )}
          <input className="ds-input" placeholder="Description" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} required style={{ gridColumn: "1 / -1" }} aria-label="Catalogue description" />
          <div style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", gap: 10 }}>
            <Toggle label="Entry enabled" checked={draft.enabled} onChange={(enabled) => setDraft({ ...draft, enabled })} />
            <span style={{ fontSize: 12 }}>Enabled in Dev Box</span>
            <span style={{ flex: 1 }} />
            <button type="submit" className="ds-btn primary" disabled={saving}>{saving ? "Saving…" : "Save entry"}</button>
            <button type="button" className="ds-btn" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      ) : null}

      {section === "catalogue" ? (
        <table className="ds-table">
          <thead>
            <tr>
              <th>Connector</th>
              <th>Publisher</th>
              <th>Auth</th>
              <th>Status</th>
              <th>Enabled</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {filteredEntries.map((entry) => (
              <tr key={entry.id}>
                <td>
                  <strong>{entry.name}</strong>
                  <div className="ds-mono" style={{ fontSize: 11, opacity: 0.7 }}>{entry.slug}</div>
                </td>
                <td>{entry.publisher}</td>
                <td className="ds-mono">{entry.auth.type}</td>
                <td><span className="ds-chip">{entry.status}</span></td>
                <td>{entry.enabled ? "Yes" : "No"}</td>
                <td style={{ textAlign: "right" }}>
                  <button type="button" className="ds-btn" onClick={() => startEdit(entry)}>Edit</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <table className="ds-table">
          <thead>
            <tr>
              <th>Skill</th>
              <th>Category</th>
              <th>Visibility</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {skills.map((skill) => (
              <tr key={skill.id}>
                <td>
                  <strong>{skill.name}</strong>
                  <div className="ds-mono" style={{ fontSize: 11, opacity: 0.7 }}>{skill.slug} · v{skill.version}</div>
                </td>
                <td>{skill.category}</td>
                <td>
                  <span className="ds-chip">
                    {skill.visibility === "org" ? "org-published" : (skill.visibility ?? "public")}
                  </span>
                </td>
                <td style={{ textAlign: "right" }}>
                  <button
                    type="button"
                    className="ds-btn primary"
                    disabled={busySkillId === skill.id}
                    onClick={() => void handleOrgPublish(skill)}
                  >
                    {busySkillId === skill.id ? "Publishing…" : "Org-publish"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
