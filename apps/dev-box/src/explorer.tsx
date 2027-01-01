import { useCallback, useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import { BrainLogo, G3CodeLogo, IconButton, RefreshIcon } from "@devspace/ui";
import { brainFolderLabel } from "./brain-label.js";
import { requestOpenInStudio, studioAppForPath, studioAppLabel } from "./studio-bridge.js";
import { requestOpenLauncherApp, toLauncherWorkspacePath } from "./launcher-bridge.js";
import { playHaptic } from "@devspace/ui";

type Api = <T>(path: string, method?: string, body?: unknown) => Promise<T>;

export type FsEntry = {
  name: string;
  path: string;
  kind: "project" | "folder" | "file";
  size: number;
  updatedAt: string;
  extension: string | null;
  language: string | null;
  childCount?: number;
  branch?: string | null;
  dirtyFiles?: number;
  containerState?: string;
  repoUrl?: string | null;
};

type ListResponse = { path: string; entries: FsEntry[]; projects: FsEntry[] };
type FileResponse = {
  path: string;
  name: string;
  size: number;
  updatedAt: string;
  binary: boolean;
  content: string;
  language: string | null;
  previewKind?: "image" | "video" | "text" | "binary";
  mime?: string;
  contentBase64?: string;
};
type RecentFile = { path: string; name: string; openedAt: string };

const RECENTS_KEY = "devspace.explorer.recents";

function loadRecents(): RecentFile[] {
  try {
    const raw = localStorage.getItem(RECENTS_KEY);
    return raw ? (JSON.parse(raw) as RecentFile[]) : [];
  } catch {
    return [];
  }
}

function saveRecent(file: RecentFile) {
  const next = [file, ...loadRecents().filter((item) => item.path !== file.path)].slice(0, 12);
  localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  return next;
}

const enc = (p: string) => encodeURIComponent(p);

function parentOf(p: string) {
  const parts = p.split("/").filter(Boolean);
  parts.pop();
  return "/" + parts.join("/");
}

function fmtSize(n: number) {
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
  return (n / 1024 / 1024).toFixed(1) + " MB";
}

function fmtDate(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
}

/* Small bespoke file-system glyphs (folder / file / project), drawn to match the theme ink. */
function FolderGlyph({ project }: { project?: boolean }) {
  return (
    <svg className={"ds-fs-glyph " + (project ? "is-project" : "is-folder")} viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
      <path d="M2.5 5.5 Q2.5 4 4 4 H8 L9.6 5.8 H16 Q17.5 5.8 17.5 7.3 V15 Q17.5 16.5 16 16.5 H4 Q2.5 16.5 2.5 15 Z" />
      {project ? <path className="ds-fs-glyph-mark" d="M6.5 10.5 L8.5 12 L6.5 13.5 M10 13.5 H13.5" /> : null}
    </svg>
  );
}

function FileGlyph({ language }: { language: string | null }) {
  return (
    <svg className="ds-fs-glyph is-file" data-lang={language ?? "text"} viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
      <path d="M5 2.8 H12 L15.5 6.3 V17.2 H5 Z" />
      <path d="M12 2.8 V6.3 H15.5" />
      <path className="ds-fs-glyph-lines" d="M7.3 10 H13 M7.3 12.6 H12 M7.3 15 H10.5" />
    </svg>
  );
}

function EntryGlyph({ entry }: { entry: FsEntry }) {
  if (entry.kind === "file") return <FileGlyph language={entry.language} />;
  return <FolderGlyph project={entry.kind === "project"} />;
}

export function ExplorerApp({ data, openApp }: { data: { api: Api; userName: string; onDataChanged?: () => void }; openApp?: (id: string) => void }) {
  const api = data.api;
  const [cwd, setCwd] = useState("/");
  const [listing, setListing] = useState<ListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"list" | "grid">("list");
  const [recents, setRecents] = useState<RecentFile[]>(() => (typeof localStorage === "undefined" ? [] : loadRecents()));
  const [selected, setSelected] = useState<string | null>(null);
  const [file, setFile] = useState<FileResponse | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState<"folder" | "file" | null>(null);
  const [newName, setNewName] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>(["/"]);
  const [histIdx, setHistIdx] = useState(0);

  const refresh = useCallback(
    async (path: string) => {
      setLoading(true);
      try {
        const list = await api<ListResponse>("/v1/devbox/fs/list?path=" + enc(path));
        setListing(list);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load files.");
      } finally {
        setLoading(false);
      }
    },
    [api],
  );

  useEffect(() => {
    void refresh(cwd);
  }, [cwd, refresh]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(t);
  }, [notice]);

  const navigate = useCallback(
    (path: string) => {
      playHaptic("click");
      setCwd(path);
      setSelected(null);
      setFile(null);
      setQuery("");
      setHistory((h) => {
        const next = [...h.slice(0, histIdx + 1), path];
        setHistIdx(next.length - 1);
        return next;
      });
    },
    [histIdx],
  );

  function go(delta: number) {
    const idx = histIdx + delta;
    if (idx < 0 || idx >= history.length) return;
    setHistIdx(idx);
    setCwd(history[idx]!);
    setSelected(null);
    setFile(null);
  }

  async function openFile(entry: FsEntry) {
    setSelected(entry.path);
    try {
      const f = await api<FileResponse>("/v1/devbox/fs/file?path=" + enc(entry.path));
      setFile(f);
      setDraft(f.content);
      setRecents(saveRecent({ path: entry.path, name: entry.name, openedAt: new Date().toISOString() }));
      playHaptic("windowOpen");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not open file.");
    }
  }

  function activate(entry: FsEntry) {
    if (entry.kind === "file") void openFile(entry);
    else navigate(entry.path);
  }

  const currentProject = useMemo(() => {
    const first = cwd.split("/").filter(Boolean)[0];
    return first ?? null;
  }, [cwd]);

  const projects = listing?.projects ?? [];

  const rows = useMemo(() => {
    const all = listing?.entries ?? [];
    if (!query.trim()) return all;
    const q = query.trim().toLowerCase();
    return all.filter((e) => e.name.toLowerCase().includes(q));
  }, [listing, query]);

  function startCreate(kind: "folder" | "file") {
    playHaptic("click");
    setCreating(kind);
    setNewName(kind === "file" ? "untitled.ts" : "");
  }

  async function submitCreate(event: FormEvent) {
    event.preventDefault();
    const name = newName.trim();
    if (!creating || !name) return;
    try {
      if (creating === "folder") {
        await api("/v1/devbox/fs/mkdir", "POST", { path: cwd, name });
        playHaptic("success");
        setNotice("Folder “" + name + "” created.");
      } else {
        await api("/v1/devbox/fs/file", "POST", { path: cwd, name, content: "", createOnly: true });
        playHaptic("success");
        setNotice("File “" + name + "” created.");
      }
      setCreating(null);
      setNewName("");
      await refresh(cwd);
      if (creating === "file") {
        const p = (cwd === "/" ? "" : cwd) + "/" + name;
        await openFile({ name, path: p, kind: "file", size: 0, updatedAt: new Date().toISOString(), extension: null, language: null });
      }
    } catch (err) {
      playHaptic("error");
      setNotice(err instanceof Error ? err.message : "Could not create.");
    }
  }

  async function save() {
    if (!file) return;
    setSaving(true);
    try {
      await api("/v1/devbox/fs/file", "POST", { path: file.path, content: draft });
      playHaptic("success");
      setFile({ ...file, content: draft, size: new Blob([draft]).size });
      setNotice("Saved " + file.name + ".");
      void refresh(cwd);
    } catch (err) {
      playHaptic("error");
      setNotice(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  }

  async function removeSelected() {
    if (!selected) return;
    try {
      await api("/v1/devbox/fs?path=" + enc(selected), "DELETE");
      playHaptic("toggleOff");
      setNotice("Deleted " + selected.split("/").pop() + ".");
      if (file?.path === selected) setFile(null);
      setSelected(null);
      await refresh(cwd);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Delete failed.");
    }
  }

  function openInG3(target: string, kind: "folder" | "file" | "project" = "folder") {
    playHaptic("windowOpen");
    const virtualPath = toLauncherWorkspacePath(target);
    requestOpenLauncherApp({
      appId: "g3-code",
      open: { kind, path: virtualPath },
    });
  }

  function onEditorKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === "s") {
      e.preventDefault();
      void save();
    }
  }

  const brainFolder = brainFolderLabel(data.userName, "");
  const crumbs = cwd.split("/").filter(Boolean);
  const dirty = file ? draft !== file.content : false;
  const lineCount = draft.split("\n").length;

  return (
    <div className="ds-fs" data-preview-open={file ? "true" : "false"}>
      <aside className="ds-fs-side" aria-label="Projects and recent files">
        <div className="ds-fs-side-title">Personal</div>
        <ul className="ds-fs-projects">
          <li className={"ds-fs-project " + (cwd.startsWith("/.devspace/brain") ? "is-active" : "")} data-project={brainFolder}>
            <button
              type="button"
              className="ds-fs-project-main"
              onClick={() => navigate("/.devspace/brain")}
              title="Personal brain folder (.devspace/brain)"
            >
              <BrainLogo size={16} />
              <span className="ds-fs-project-name">{brainFolder}/</span>
              <span className="ds-fs-branch">.devspace/brain</span>
            </button>
          </li>
        </ul>
        <div className="ds-fs-side-title">Projects</div>
        <ul className="ds-fs-projects">
          {projects.map((p) => {
            const active = currentProject === p.name;
            return (
              <li key={p.path} className={"ds-fs-project " + (active ? "is-active" : "")} data-project={p.name}>
                <button type="button" className="ds-fs-project-main" onClick={() => navigate(p.path)}>
                  <span className={"ds-fs-dot " + (p.containerState === "running" ? "is-running" : "")} aria-label={p.containerState ?? "stopped"} />
                  <span className="ds-fs-project-name">{p.name}</span>
                  <span className="ds-fs-branch" title={p.branch ?? "main"}>⎇ {p.branch ?? "main"}</span>
                </button>
                <button
                  type="button"
                  className="ds-fs-project-open"
                  aria-label={"Open " + p.name + " in T3 Code"}
                  title="Open in T3 Code (G3)"
                  onClick={() => openInG3(p.path, "project")}
                >
                  <G3CodeLogo size={18} />
                </button>
              </li>
            );
          })}
        </ul>
        <div className="ds-fs-side-title">Recent</div>
        <ul className="ds-fs-projects">
          {recents.length === 0 ? <li className="ds-fs-empty">No recent files yet.</li> : null}
          {recents.map((item) => (
            <li key={item.path} className={"ds-fs-project " + (file?.path === item.path ? "is-active" : "")}>
              <button
                type="button"
                className="ds-fs-project-main"
                onClick={() => {
                  const parent = parentOf(item.path);
                  if (cwd !== parent) navigate(parent);
                  void openFile({
                    name: item.name,
                    path: item.path,
                    kind: "file",
                    size: 0,
                    updatedAt: item.openedAt,
                    extension: null,
                    language: null,
                  });
                }}
              >
                <FileGlyph language={null} />
                <span className="ds-fs-project-name">{item.name}</span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <section className="ds-fs-main">
        <div className="ds-fs-toolbar">
          <div className="ds-fs-nav">
            <button type="button" className="ds-fs-navbtn" aria-label="Back" disabled={histIdx === 0} onClick={() => go(-1)}>‹</button>
            <button type="button" className="ds-fs-navbtn" aria-label="Forward" disabled={histIdx >= history.length - 1} onClick={() => go(1)}>›</button>
            <button type="button" className="ds-fs-navbtn" aria-label="Up one folder" disabled={cwd === "/"} onClick={() => navigate(parentOf(cwd))}>↑</button>
          </div>
          <nav className="ds-fs-crumbs" aria-label="Path">
            <button type="button" onClick={() => navigate("/")}>/workspaces</button>
            {crumbs.map((c, i) => {
              const p = "/" + crumbs.slice(0, i + 1).join("/");
              return (
                <span key={p}>
                  <span className="ds-fs-crumb-sep">›</span>
                  <button type="button" onClick={() => navigate(p)} aria-current={i === crumbs.length - 1 ? "page" : undefined}>{c}</button>
                </span>
              );
            })}
          </nav>
          <input className="ds-input ds-fs-search" placeholder="Filter this folder…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Filter files" />
          <div className="ds-fs-viewtoggle" role="group" aria-label="View">
            <button type="button" className={view === "list" ? "is-active" : ""} aria-pressed={view === "list"} onClick={() => setView("list")}>List</button>
            <button type="button" className={view === "grid" ? "is-active" : ""} aria-pressed={view === "grid"} onClick={() => setView("grid")}>Grid</button>
          </div>
          <IconButton label="Refresh folder" onClick={() => void refresh(cwd)}><RefreshIcon size={15} active={loading} /></IconButton>
          <button type="button" className="ds-btn" onClick={() => startCreate("folder")}>+ New Folder</button>
          <button type="button" className="ds-btn" onClick={() => startCreate("file")}>+ New File</button>
          <button type="button" className="ds-btn ds-btn-primary ds-fs-open-g3" onClick={() => openInG3(cwd === "/" ? (currentProject ?? "/workspaces") : cwd, "folder")}>
            <G3CodeLogo size={16} /> Open in G3 Code
          </button>
        </div>

        {creating ? (
          <form className="ds-fs-create" onSubmit={(e) => void submitCreate(e)}>
            {creating === "folder" ? <FolderGlyph /> : <FileGlyph language={null} />}
            <span className="ds-fs-create-label">{creating === "folder" ? "New folder in" : "New file in"} <code>{cwd === "/" ? "/workspaces" : "/workspaces" + cwd}</code></span>
            <input
              className="ds-input"
              autoFocus
              placeholder={creating === "folder" ? "folder-name" : "file-name.ts"}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              aria-label={creating === "folder" ? "New folder name" : "New file name"}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  setCreating(null);
                }
              }}
            />
            <button className="ds-btn ds-btn-primary" type="submit">Create</button>
            <button className="ds-btn" type="button" onClick={() => setCreating(null)}>Cancel</button>
          </form>
        ) : null}
        {notice ? <p className="ds-fs-notice" role="status">{notice}</p> : null}
        {error ? <p className="ds-chip warn">{error}</p> : null}

        <div className="ds-fs-body">
          <div className={"ds-fs-entries " + (view === "grid" ? "is-grid" : "is-list")} role="list" aria-label="Folder contents">
            {view === "list" ? (
              <div className="ds-fs-list-head" aria-hidden="true">
                <span>Name</span><span>Kind</span><span>Size</span><span>Modified</span>
              </div>
            ) : null}
            {rows.map((entry) => (
              <div
                key={entry.path}
                role="listitem"
                tabIndex={0}
                className={"ds-fs-entry " + (selected === entry.path ? "is-selected" : "")}
                data-fs-entry={entry.name}
                data-kind={entry.kind}
                onClick={() => setSelected(entry.path)}
                onDoubleClick={() => activate(entry)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") activate(entry);
                }}
              >
                <span className="ds-fs-entry-name">
                  <EntryGlyph entry={entry} />
                  {entry.kind === "file" ? (
                    <button type="button" className="ds-fs-entry-link" onClick={(e) => { e.stopPropagation(); void openFile(entry); }}>{entry.name}</button>
                  ) : (
                    <button type="button" className="ds-fs-entry-link" onClick={(e) => { e.stopPropagation(); navigate(entry.path); }}>{entry.name}</button>
                  )}
                  {entry.kind === "project" ? (
                    <span className="ds-fs-entry-meta">
                      <span className={"ds-fs-dot " + (entry.containerState === "running" ? "is-running" : "")} />
                      ⎇ {entry.branch ?? "main"}
                      {entry.dirtyFiles ? <em>{entry.dirtyFiles} uncommitted</em> : null}
                    </span>
                  ) : null}
                </span>
                {view === "list" ? (
                  <>
                    <span className="ds-fs-col">{entry.kind === "file" ? (entry.language ?? "file") : entry.kind}</span>
                    <span className="ds-fs-col ds-mono">{entry.kind === "file" ? fmtSize(entry.size) : ((entry.childCount ?? 0) === 1 ? "1 item" : `${entry.childCount ?? 0} items`)}</span>
                    <span className="ds-fs-col ds-mono">{fmtDate(entry.updatedAt)}</span>
                  </>
                ) : null}
              </div>
            ))}
            {!loading && rows.length === 0 ? (
              <p className="ds-fs-empty">{query ? "Nothing matches this filter." : "This folder is empty. Create a folder or file to get started."}</p>
            ) : null}
          </div>

          {file ? (
            <aside className="ds-fs-preview" aria-label={"Preview of " + file.name}>
              <div className="ds-fs-preview-head">
                <FileGlyph language={file.language} />
                <div className="ds-fs-preview-title">
                  <strong>{file.name}</strong>
                  <span className="ds-mono">{file.language ?? "text"} · {fmtSize(file.size)}{dirty ? " · unsaved" : ""}</span>
                </div>
                <button type="button" className="ds-fs-navbtn" aria-label="Close preview" onClick={() => { setFile(null); }}>×</button>
              </div>
              {(() => {
                const targetStudio = studioAppForPath(file.path);
                return targetStudio && openApp ? (
                  <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--ds-line)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ fontSize: 12, color: "var(--ds-text-2)" }}>Studio player available</span>
                    <button
                      type="button"
                      className="ds-btn"
                      onClick={() => requestOpenInStudio(targetStudio, file.path, openApp)}
                    >
                      Open in {studioAppLabel(targetStudio)}
                    </button>
                  </div>
                ) : null;
              })()}
              {file.previewKind === "image" && file.contentBase64 ? (
                <div className="ds-fs-media">
                  <img alt={file.name} src={`data:${file.mime ?? "image/png"};base64,${file.contentBase64}`} />
                </div>
              ) : file.previewKind === "video" && file.contentBase64 ? (
                <div className="ds-fs-media">
                  <video controls src={`data:${file.mime ?? "video/mp4"};base64,${file.contentBase64}`} />
                </div>
              ) : (
                <div className="ds-fs-editor">
                  <div className="ds-fs-gutter" aria-hidden="true">
                    {Array.from({ length: Math.min(lineCount, 400) }, (_, i) => (
                      <span key={i}>{i + 1}</span>
                    ))}
                  </div>
                  <textarea
                    className="ds-fs-code"
                    aria-label={"Edit " + file.name}
                    spellCheck={false}
                    value={file.binary ? "(binary file — preview unavailable)" : draft}
                    readOnly={file.binary}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={onEditorKey}
                  />
                </div>
              )}
              <div className="ds-fs-preview-actions">
                <button type="button" className="ds-btn" onClick={() => file && openInG3(file.path, "file")}>
                  <G3CodeLogo size={14} /> Open in G3 Code
                </button>
                <button type="button" className="ds-btn ds-btn-primary" disabled={!dirty || saving || file.binary} onClick={() => void save()}>{saving ? "Saving…" : "Save"}</button>
                <button type="button" className="ds-btn" onClick={() => openInG3(file.path)}><G3CodeLogo size={16} /> Open in G3 Code</button>
                <span className="ds-fs-spacer" />
                <button type="button" className="ds-btn ds-fs-danger" onClick={() => void removeSelected()}>Delete</button>
              </div>
            </aside>
          ) : null}
        </div>
        <div className="ds-fs-status">
          <span>{rows.length} {rows.length === 1 ? "item" : "items"}</span>
          <span className="ds-mono">{cwd === "/" ? "/workspaces" : "/workspaces" + cwd}</span>
          {selected && !file ? (
            <button type="button" className="ds-fs-status-del" onClick={() => void removeSelected()}>Delete {selected.split("/").pop()}</button>
          ) : null}
        </div>
      </section>
    </div>
  );
}
