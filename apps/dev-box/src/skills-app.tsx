import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import type {
  SkillDetail,
  SkillDetailResponse,
  SkillInstall,
  SkillInstallResponse,
  SkillInstalledListResponse,
  SkillListResponse,
  SkillPreviewFormats,
  SkillPreviewResponse,
  SkillSourceFormat,
  SkillStatus,
  SkillSummary,
  SkillUploadRequest,
} from "@devspace/contracts";
import {
  AnimatePresence,
  CheckIcon,
  ChevronIcon,
  CloseIcon,
  CopyIcon,
  IconButton,
  LayersIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  Segmented,
  ShieldIcon,
  SparklesIcon,
  Toggle,
  TrashIcon,
  motion,
} from "@devspace/ui";
import type { DevBoxData } from "./desktop-apps.js";
import "./skills-app.css";

type AreaId = "marketplace" | "mine" | "upload";
type FormatKey = keyof SkillPreviewFormats;
type InstalledRow = SkillSummary & { install: SkillInstall };

const FORMAT_LABELS: Record<FormatKey, string> = {
  skill_md: "SKILL.md",
  cursor_mdc: "Cursor .mdc",
  agents_md: "AGENTS.md",
  codex_prompt: "Codex prompt",
  json: "JSON",
  yaml: "YAML",
};

const SOURCE_FORMAT_LABELS: Record<SkillSourceFormat, string> = {
  skill_md: "SKILL.md",
  skill_folder: "Folder",
  zip: "ZIP archive",
  cursor_mdc: "Cursor .mdc",
  agents_md: "AGENTS.md",
  codex_prompt: "Codex prompt",
  json: "JSON",
  yaml: "YAML",
};

const AGENTS = [
  { id: "g3-code", name: "G3 Code", pathFor: (slug: string) => `/workspaces/.claude/skills/${slug}/SKILL.md` },
  { id: "devsist", name: "Devsist", pathFor: (slug: string) => `/workspaces/.agents/skills/${slug}/SKILL.md` },
  { id: "cursor", name: "Cursor", pathFor: (slug: string) => `/workspaces/.cursor/rules/${slug}.mdc` },
] as const;

function statusTone(status: SkillStatus): string {
  if (status === "approved") return "is-ok";
  if (status === "pending") return "is-warn";
  if (status === "rejected") return "is-danger";
  return "";
}

function statusLabel(status: SkillStatus): string {
  if (status === "approved") return "approved";
  if (status === "pending") return "pending review";
  if (status === "rejected") return "rejected";
  return "private draft";
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Lightweight, zero-dependency markdown renderer for SKILL.md previews. */
function renderInline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const regex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    const token = match[0];
    if (token.startsWith("`")) parts.push(<code key={key++}>{token.slice(1, -1)}</code>);
    else if (token.startsWith("**")) parts.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    else parts.push(<em key={key++}>{token.slice(1, -1)}</em>);
    last = match.index + token.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function SkillMarkdown({ source }: { source: string }) {
  const blocks = useMemo(() => {
    const lines = source.replace(/\r\n/g, "\n").split("\n");
    const out: ReactNode[] = [];
    let i = 0;
    let key = 0;
    while (i < lines.length) {
      const line = lines[i]!;
      if (line.trim() === "") {
        i++;
        continue;
      }
      if (line.trim().startsWith("```")) {
        const codeLines: string[] = [];
        i++;
        while (i < lines.length && !lines[i]!.trim().startsWith("```")) {
          codeLines.push(lines[i]!);
          i++;
        }
        i++;
        out.push(
          <pre key={key++}>
            <code>{codeLines.join("\n")}</code>
          </pre>,
        );
        continue;
      }
      const heading = /^(#{1,3})\s+(.+)$/.exec(line);
      if (heading) {
        const level = heading[1]!.length;
        const content = renderInline(heading[2]!);
        if (level === 1) out.push(<h1 key={key++}>{content}</h1>);
        else if (level === 2) out.push(<h2 key={key++}>{content}</h2>);
        else out.push(<h3 key={key++}>{content}</h3>);
        i++;
        continue;
      }
      if (/^[-*]\s+/.test(line)) {
        const items: ReactNode[] = [];
        while (i < lines.length && /^[-*]\s+/.test(lines[i]!)) {
          items.push(<li key={items.length}>{renderInline(lines[i]!.replace(/^[-*]\s+/, ""))}</li>);
          i++;
        }
        out.push(<ul key={key++}>{items}</ul>);
        continue;
      }
      if (/^\d+\.\s+/.test(line)) {
        const items: ReactNode[] = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i]!)) {
          items.push(<li key={items.length}>{renderInline(lines[i]!.replace(/^\d+\.\s+/, ""))}</li>);
          i++;
        }
        out.push(<ol key={key++}>{items}</ol>);
        continue;
      }
      const para: string[] = [];
      while (
        i < lines.length &&
        lines[i]!.trim() !== "" &&
        !lines[i]!.trim().startsWith("```") &&
        !/^(#{1,3})\s+/.test(lines[i]!) &&
        !/^[-*]\s+/.test(lines[i]!) &&
        !/^\d+\.\s+/.test(lines[i]!)
      ) {
        para.push(lines[i]!);
        i++;
      }
      out.push(<p key={key++}>{renderInline(para.join(" "))}</p>);
    }
    return out;
  }, [source]);

  return <div className="ds-skill-md">{blocks.length ? blocks : <p>No body content.</p>}</div>;
}

export function SkillsApp({ data }: { data: DevBoxData }) {
  const [area, setArea] = useState<AreaId>("marketplace");

  // Marketplace state
  const [catalogue, setCatalogue] = useState<SkillSummary[]>([]);
  const [catalogueTotal, setCatalogueTotal] = useState(0);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [category, setCategory] = useState<string>("all");
  const [allCategories, setAllCategories] = useState<string[]>([]);
  const [loadingCatalogue, setLoadingCatalogue] = useState(true);
  const [catalogueError, setCatalogueError] = useState<string | null>(null);

  // My skills state
  const [installed, setInstalled] = useState<InstalledRow[]>([]);
  const [uploads, setUploads] = useState<SkillSummary[]>([]);
  const [loadingMine, setLoadingMine] = useState(true);
  const [mineError, setMineError] = useState<string | null>(null);

  // Action busy / toast
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  // Detail drawer state
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SkillDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailFileTab, setDetailFileTab] = useState<string>("SKILL.md");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Upload state
  const [uploadMode, setUploadMode] = useState<"file" | "paste">("file");
  const [dragging, setDragging] = useState(false);
  const [uploadFilename, setUploadFilename] = useState("SKILL.md");
  const [uploadFormat, setUploadFormat] = useState<string>("auto");
  const [uploadText, setUploadText] = useState("");
  const [pendingUploadReq, setPendingUploadReq] = useState<SkillUploadRequest | null>(null);
  const [preview, setPreview] = useState<SkillPreviewResponse | null>(null);
  const [previewFormatTab, setPreviewFormatTab] = useState<FormatKey>("skill_md");
  const [previewBusy, setPreviewBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [installAfterSave, setInstallAfterSave] = useState(true);
  const [savedSkill, setSavedSkill] = useState<SkillDetail | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const installedBySlug = useMemo(() => {
    const map = new Map<string, InstalledRow>();
    for (const row of installed) map.set(row.slug, row);
    return map;
  }, [installed]);

  // Debounce search query
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 180);
    return () => window.clearTimeout(timer);
  }, [query]);

  // Keyboard shortcut: '/' focuses Marketplace search
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "/" && area === "marketplace" && !selectedId) {
        const tag = (event.target as HTMLElement | null)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [area, selectedId]);

  // Escape closes detail drawer without closing desktop window
  useEffect(() => {
    if (!selectedId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        event.preventDefault();
        setSelectedId(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [selectedId]);

  const loadCatalogue = useCallback(async () => {
    setLoadingCatalogue(true);
    setCatalogueError(null);
    try {
      const params = new URLSearchParams({ limit: "50" });
      if (debouncedQuery) params.set("q", debouncedQuery);
      if (category !== "all") params.set("category", category);
      const res = await data.api<SkillListResponse>(`/v1/skills/catalogue?${params.toString()}`);
      setCatalogue(res.skills);
      setCatalogueTotal(res.total);
      if (!debouncedQuery && category === "all") {
        const cats = Array.from(new Set(res.skills.map((s) => s.category).filter(Boolean))).sort();
        setAllCategories(cats);
      }
    } catch (error) {
      setCatalogueError(error instanceof Error ? error.message : "Could not load the skills marketplace.");
    } finally {
      setLoadingCatalogue(false);
    }
  }, [data, debouncedQuery, category]);

  const loadMine = useCallback(async () => {
    setLoadingMine(true);
    setMineError(null);
    try {
      const [instRes, mineRes] = await Promise.all([
        data.api<SkillInstalledListResponse>("/v1/skills/installed"),
        data.api<SkillListResponse>("/v1/skills/mine?limit=100"),
      ]);
      setInstalled(instRes.skills);
      setUploads(mineRes.skills);
    } catch (error) {
      setMineError(error instanceof Error ? error.message : "Could not load your installed skills.");
    } finally {
      setLoadingMine(false);
    }
  }, [data]);

  useEffect(() => {
    void loadCatalogue();
  }, [loadCatalogue]);

  useEffect(() => {
    void loadMine();
  }, [loadMine]);

  // Load detail when drawer opens
  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setDetailError(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    setDetailError(null);
    setDetailFileTab("SKILL.md");
    data
      .api<SkillDetailResponse>(`/v1/skills/catalogue/${encodeURIComponent(selectedId)}`)
      .then((res) => {
        if (!cancelled) setDetail(res.skill);
      })
      .catch((error) => {
        if (!cancelled) setDetailError(error instanceof Error ? error.message : "Could not load skill details.");
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [data, selectedId]);

  const refreshAll = useCallback(() => {
    void Promise.all([loadCatalogue(), loadMine()]);
  }, [loadCatalogue, loadMine]);

  const handleInstall = async (skill: SkillSummary) => {
    setBusyId(skill.id);
    setNotice(null);
    try {
      await data.api<SkillInstallResponse>(`/v1/skills/catalogue/${encodeURIComponent(skill.id)}/install`, "POST", {});
      setNotice({ tone: "ok", text: `Installed "${skill.name}" — available in G3 Code, Devsist, and Cursor.` });
      await loadMine();
    } catch (error) {
      setNotice({ tone: "error", text: error instanceof Error ? error.message : "Install failed." });
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdate = async (slug: string, name: string) => {
    setBusyId(slug);
    setNotice(null);
    try {
      await data.api<SkillInstallResponse>(`/v1/skills/installed/${encodeURIComponent(slug)}/update`, "POST", {});
      setNotice({ tone: "ok", text: `Updated "${name}" across all connected agents.` });
      await loadMine();
    } catch (error) {
      setNotice({ tone: "error", text: error instanceof Error ? error.message : "Update failed." });
    } finally {
      setBusyId(null);
    }
  };

  const handleUninstall = async (slug: string, name: string) => {
    setBusyId(slug);
    setNotice(null);
    try {
      await data.api<{ ok: true }>(`/v1/skills/installed/${encodeURIComponent(slug)}`, "DELETE", {});
      setNotice({ tone: "ok", text: `Removed "${name}" from this Dev Box.` });
      await loadMine();
    } catch (error) {
      setNotice({ tone: "error", text: error instanceof Error ? error.message : "Uninstall failed." });
    } finally {
      setBusyId(null);
    }
  };

  const handlePublish = async (skill: SkillSummary) => {
    setBusyId(skill.id);
    setNotice(null);
    try {
      const res = await data.api<SkillDetailResponse>(`/v1/skills/${encodeURIComponent(skill.id)}/publish`, "POST", {});
      setNotice({ tone: "ok", text: `Submitted "${skill.name}" for admin approval.` });
      if (savedSkill?.id === skill.id) setSavedSkill(res.skill);
      if (detail?.id === skill.id) setDetail(res.skill);
      await loadMine();
    } catch (error) {
      setNotice({ tone: "error", text: error instanceof Error ? error.message : "Could not submit for approval." });
    } finally {
      setBusyId(null);
    }
  };

  const runPreview = async (req: SkillUploadRequest) => {
    setPreviewBusy(true);
    setUploadError(null);
    setSavedSkill(null);
    setPendingUploadReq(req);
    try {
      const res = await data.api<SkillPreviewResponse>("/v1/skills/preview", "POST", req);
      setPreview(res);
      setPreviewFormatTab("skill_md");
    } catch (error) {
      setPreview(null);
      setUploadError(error instanceof Error ? error.message : "Could not parse this skill file.");
    } finally {
      setPreviewBusy(false);
    }
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const file = fileList[0]!;
    setUploadFilename(file.name);
    if (file.name.toLowerCase().endsWith(".zip")) {
      const buf = await file.arrayBuffer();
      await runPreview({ filename: file.name, zipBase64: arrayBufferToBase64(buf), sourceFormat: "zip" });
      return;
    }
    const text = await file.text();
    setUploadText(text);
    const req: SkillUploadRequest = { filename: file.name, content: text };
    if (uploadFormat !== "auto") req.sourceFormat = uploadFormat as SkillSourceFormat;
    await runPreview(req);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    void handleFilesSelected(event.dataTransfer.files);
  };

  const handlePastePreview = () => {
    if (!uploadText.trim()) {
      setUploadError("Paste a skill document before previewing.");
      return;
    }
    const req: SkillUploadRequest = { filename: uploadFilename.trim() || "SKILL.md", content: uploadText };
    if (uploadFormat !== "auto") req.sourceFormat = uploadFormat as SkillSourceFormat;
    void runPreview(req);
  };

  const handleSaveUpload = async () => {
    if (!pendingUploadReq) return;
    setBusyId("upload-save");
    setUploadError(null);
    try {
      const res = await data.api<SkillDetailResponse>("/v1/skills/upload", "POST", pendingUploadReq);
      setSavedSkill(res.skill);
      if (installAfterSave) {
        await data.api<SkillInstallResponse>(`/v1/skills/catalogue/${encodeURIComponent(res.skill.id)}/install`, "POST", {});
      }
      setNotice({
        tone: "ok",
        text: installAfterSave
          ? `Saved and installed "${res.skill.name}" as a private draft.`
          : `Saved "${res.skill.name}" as a private draft.`,
      });
      await loadMine();
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Could not save skill.");
    } finally {
      setBusyId(null);
    }
  };

  const copyText = (key: string, value: string) => {
    void navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500);
  };

  const myCount = installed.length + uploads.filter((u) => !installedBySlug.has(u.slug)).length;

  return (
    <div className="ds-skills" data-testid="skills-app">
      {/* Top horizontal shelf header — no sidebar */}
      <div className="ds-skills-topbar">
        <Segmented<AreaId>
          label="Skills areas"
          value={area}
          onChange={setArea}
          options={[
            { value: "marketplace", label: "Marketplace" },
            { value: "mine", label: `My skills (${myCount})` },
            { value: "upload", label: "Upload" },
          ]}
        />
        <div className="ds-skills-topbar-right">
          <div className="ds-skills-bridge" title="One canonical folder shared across all three agents">
            <span className="ds-skills-bridge-dot" aria-hidden="true" />
            <span>G3 Code · Devsist · Cursor</span>
          </div>
          <IconButton label="Refresh skills" onClick={refreshAll}>
            <RefreshIcon size={16} />
          </IconButton>
        </div>
      </div>

      {notice ? (
        <div className={`ds-skills-alert ${notice.tone === "ok" ? "is-success" : ""}`} role={notice.tone === "error" ? "alert" : "status"}>
          <span>{notice.text}</span>
          <IconButton label="Dismiss notice" onClick={() => setNotice(null)}>
            <CloseIcon size={16} />
          </IconButton>
        </div>
      ) : null}

      {/* AREA 1: MARKETPLACE */}
      {area === "marketplace" ? (
        <>
          <div className="ds-skills-toolbar">
            <div className="ds-skills-search-wrap">
              <span className="ds-skills-search-icon" aria-hidden="true">
                <SearchIcon size={16} />
              </span>
              <input
                ref={searchRef}
                className="ds-input ds-skills-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search curated and community skills…"
                aria-label="Search skills marketplace"
              />
              {query ? (
                <button
                  type="button"
                  className="ds-skills-clear"
                  aria-label="Clear search"
                  onClick={() => setQuery("")}
                >
                  <CloseIcon size={16} />
                </button>
              ) : (
                <span className="ds-skills-kbd" aria-hidden="true">/</span>
              )}
            </div>

            <div className="ds-skills-cats" role="tablist" aria-label="Skill categories">
              <button
                type="button"
                role="tab"
                aria-selected={category === "all"}
                className={`ds-skills-cat ${category === "all" ? "is-active" : ""}`}
                onClick={() => setCategory("all")}
              >
                All ({catalogueTotal})
              </button>
              {allCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={category === cat}
                  className={`ds-skills-cat ${category === cat ? "is-active" : ""}`}
                  onClick={() => setCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {catalogueError ? (
            <div className="ds-skills-alert" role="alert">
              <span>{catalogueError}</span>
              <button type="button" className="ds-btn" onClick={() => void loadCatalogue()}>
                Retry
              </button>
            </div>
          ) : loadingCatalogue ? (
            <div className="ds-skills-shelf" aria-busy="true" aria-label="Loading skills">
              {[0, 1, 2, 3, 4].map((idx) => (
                <div className="ds-skills-skeleton-row" key={idx}>
                  <div className="ds-skills-shimmer" style={{ width: "36%" }} />
                  <div className="ds-skills-shimmer" style={{ width: "74%" }} />
                </div>
              ))}
            </div>
          ) : catalogue.length === 0 ? (
            <div className="ds-skills-empty">
              <SparklesIcon size={24} />
              <div className="ds-skills-empty-title">No matching skills found</div>
              <div className="ds-skills-empty-sub">
                Try a broader search term, switch category, or upload your own skill in any common format.
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                {query || category !== "all" ? (
                  <button
                    type="button"
                    className="ds-btn"
                    onClick={() => {
                      setQuery("");
                      setCategory("all");
                    }}
                  >
                    Reset filters
                  </button>
                ) : null}
                <button type="button" className="ds-btn primary" onClick={() => setArea("upload")}>
                  <PlusIcon size={16} /> Upload a skill
                </button>
              </div>
            </div>
          ) : (
            <div className="ds-skills-shelf" role="list" aria-label="Marketplace skills">
              {catalogue.map((skill) => {
                const inst = installedBySlug.get(skill.slug);
                const needsUpdate = inst && inst.install.version !== skill.version;
                const isBusy = busyId === skill.id || busyId === skill.slug;
                return (
                  <div
                    key={skill.id}
                    role="listitem"
                    tabIndex={0}
                    className={`ds-skill-row ${inst ? "is-installed" : ""}`}
                    data-skill-slug={skill.slug}
                    onClick={() => setSelectedId(skill.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedId(skill.id);
                      }
                    }}
                  >
                    <div className="ds-skill-rail" aria-hidden="true" />
                    <div className="ds-skill-main">
                      <div className="ds-skill-title-line">
                        <span className="ds-skill-name">{skill.name}</span>
                        <span className="ds-skill-ver">v{skill.version}</span>
                        <span className={`ds-skill-pill ${skill.origin === "curated" || skill.visibility === "org" ? "is-accent" : ""}`}>
                          {skill.visibility === "org" || skill.origin === "org"
                            ? "org-published"
                            : skill.origin === "curated"
                              ? "curated"
                              : "community"}
                        </span>
                        <span className="ds-skill-pill">{skill.category}</span>
                      </div>
                      <div className="ds-skill-desc">{skill.description}</div>
                      {skill.tags.length > 0 ? (
                        <div className="ds-skill-meta-line">
                          {skill.tags.slice(0, 4).map((tag) => (
                            <span className="ds-skill-pill" key={tag}>#{tag}</span>
                          ))}
                        </div>
                      ) : null}
                    </div>
                    <div className="ds-skill-actions" onClick={(e) => e.stopPropagation()}>
                      {inst ? (
                        <>
                          <span className="ds-skill-pill is-ok">
                            <CheckIcon size={12} /> Installed
                          </span>
                          {needsUpdate ? (
                            <button
                              type="button"
                              className="ds-btn primary"
                              disabled={isBusy}
                              onClick={() => void handleUpdate(skill.slug, skill.name)}
                            >
                              Update
                            </button>
                          ) : null}
                        </>
                      ) : (
                        <button
                          type="button"
                          className="ds-btn primary"
                          disabled={isBusy}
                          onClick={() => void handleInstall(skill)}
                        >
                          <PlusIcon size={16} /> {isBusy ? "Installing…" : "Install"}
                        </button>
                      )}
                      <ChevronIcon size={16} direction="right" />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : null}

      {/* AREA 2: MY SKILLS */}
      {area === "mine" ? (
        <>
          {mineError ? (
            <div className="ds-skills-alert" role="alert">
              <span>{mineError}</span>
              <button type="button" className="ds-btn" onClick={() => void loadMine()}>
                Retry
              </button>
            </div>
          ) : null}

          <div className="ds-skills-section-head">
            <h3>Installed on this Dev Box</h3>
            <span className="ds-skills-section-count">{installed.length} installed</span>
          </div>

          {loadingMine ? (
            <div className="ds-skills-shelf" aria-busy="true">
              {[0, 1].map((idx) => (
                <div className="ds-skills-skeleton-row" key={idx}>
                  <div className="ds-skills-shimmer" style={{ width: "40%" }} />
                  <div className="ds-skills-shimmer" style={{ width: "65%" }} />
                </div>
              ))}
            </div>
          ) : installed.length === 0 ? (
            <div className="ds-skills-empty">
              <LayersIcon size={24} />
              <div className="ds-skills-empty-title">No skills installed yet</div>
              <div className="ds-skills-empty-sub">
                Install a skill from the Marketplace or upload your own. Installed skills appear automatically in G3 Code, Devsist, and Cursor.
              </div>
              <button type="button" className="ds-btn primary" onClick={() => setArea("marketplace")}>
                Browse Marketplace
              </button>
            </div>
          ) : (
            <div className="ds-skills-shelf" role="list" aria-label="Installed skills">
              {installed.map((skill) => {
                const isBusy = busyId === skill.slug || busyId === skill.id;
                return (
                  <div
                    key={skill.id}
                    role="listitem"
                    tabIndex={0}
                    className="ds-skill-row is-installed"
                    data-installed-slug={skill.slug}
                    onClick={() => setSelectedId(skill.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedId(skill.id);
                      }
                    }}
                  >
                    <div className="ds-skill-rail" aria-hidden="true" />
                    <div className="ds-skill-main">
                      <div className="ds-skill-title-line">
                        <span className="ds-skill-name">{skill.name}</span>
                        <span className="ds-skill-ver">v{skill.install.version}</span>
                        <span className="ds-skill-pill">{skill.category}</span>
                      </div>
                      <div className="ds-skill-desc">{skill.description}</div>
                      <div className="ds-skill-agents" aria-label="Visible to agents">
                        {AGENTS.map((agent) => (
                          <span key={agent.id} className="ds-skill-agent-tag" title={agent.pathFor(skill.slug)}>
                            {agent.name}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="ds-skill-actions" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="ds-btn"
                        disabled={isBusy}
                        onClick={() => void handleUpdate(skill.slug, skill.name)}
                      >
                        <RefreshIcon size={16} /> Sync
                      </button>
                      <IconButton
                        label={`Uninstall ${skill.name}`}
                        onClick={() => void handleUninstall(skill.slug, skill.name)}
                      >
                        <TrashIcon size={16} />
                      </IconButton>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="ds-skills-section-head" style={{ marginTop: 8 }}>
            <h3>My uploads</h3>
            <span className="ds-skills-section-count">{uploads.length} uploaded</span>
          </div>

          {!loadingMine && uploads.length === 0 ? (
            <div className="ds-skills-empty">
              <SparklesIcon size={24} />
              <div className="ds-skills-empty-title">No uploaded skills yet</div>
              <div className="ds-skills-empty-sub">
                Upload a SKILL.md, Cursor .mdc rule, AGENTS.md, Codex prompt, JSON, YAML, or ZIP archive. Your uploads stay private until you publish them.
              </div>
              <button type="button" className="ds-btn primary" onClick={() => setArea("upload")}>
                <PlusIcon size={16} /> Upload a skill
              </button>
            </div>
          ) : (
            <div className="ds-skills-shelf" role="list" aria-label="Uploaded skills">
              {uploads.map((skill) => {
                const inst = installedBySlug.get(skill.slug);
                const isBusy = busyId === skill.id || busyId === skill.slug;
                const canPublish = skill.status === "draft" || skill.status === "rejected";
                return (
                  <div
                    key={skill.id}
                    role="listitem"
                    tabIndex={0}
                    className={`ds-skill-row ${inst ? "is-installed" : ""}`}
                    data-upload-slug={skill.slug}
                    onClick={() => setSelectedId(skill.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedId(skill.id);
                      }
                    }}
                  >
                    <div className="ds-skill-rail" aria-hidden="true" />
                    <div className="ds-skill-main">
                      <div className="ds-skill-title-line">
                        <span className="ds-skill-name">{skill.name}</span>
                        <span className="ds-skill-ver">v{skill.version}</span>
                        <span className={`ds-skill-pill ${statusTone(skill.status)}`}>
                          {statusLabel(skill.status)}
                        </span>
                        <span className="ds-skill-pill">{SOURCE_FORMAT_LABELS[skill.sourceFormat]}</span>
                      </div>
                      <div className="ds-skill-desc">{skill.description}</div>
                    </div>
                    <div className="ds-skill-actions" onClick={(e) => e.stopPropagation()}>
                      {!inst ? (
                        <button
                          type="button"
                          className="ds-btn"
                          disabled={isBusy}
                          onClick={() => void handleInstall(skill)}
                        >
                          <PlusIcon size={16} /> Install
                        </button>
                      ) : (
                        <span className="ds-skill-pill is-ok">Installed</span>
                      )}
                      {canPublish ? (
                        <button
                          type="button"
                          className="ds-btn primary"
                          disabled={isBusy}
                          onClick={() => void handlePublish(skill)}
                        >
                          <ShieldIcon size={16} /> Publish
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : null}

      {/* AREA 3: UPLOAD */}
      {area === "upload" ? (
        <div className="ds-skills-upload">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
            <Segmented<"file" | "paste">
              label="Upload input mode"
              value={uploadMode}
              onChange={setUploadMode}
              options={[
                { value: "file", label: "Drop or pick file" },
                { value: "paste", label: "Paste source" },
              ]}
            />
            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12, color: "var(--ds-text-2)" }}>
              <span>Format</span>
              <select
                className="ds-input"
                value={uploadFormat}
                onChange={(e) => setUploadFormat(e.target.value)}
                aria-label="Source format"
                style={{ padding: "5px 8px" }}
              >
                <option value="auto">Auto-detect</option>
                <option value="skill_md">SKILL.md</option>
                <option value="cursor_mdc">Cursor .mdc</option>
                <option value="agents_md">AGENTS.md</option>
                <option value="codex_prompt">Codex prompt</option>
                <option value="json">JSON</option>
                <option value="yaml">YAML</option>
                <option value="zip">ZIP archive</option>
              </select>
            </label>
          </div>

          {uploadMode === "file" ? (
            <div
              role="button"
              tabIndex={0}
              className={`ds-skills-dropzone ${dragging ? "is-dragging" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".md,.mdc,.json,.yaml,.yml,.zip,.txt"
                style={{ display: "none" }}
                aria-label="Choose skill file"
                onChange={(e) => {
                  void handleFilesSelected(e.target.files);
                  e.target.value = "";
                }}
              />
              <SparklesIcon size={24} />
              <div className="ds-skills-drop-title">
                {previewBusy ? "Parsing and validating…" : "Drop a skill file or click to browse"}
              </div>
              <div className="ds-skills-drop-sub">
                Converted automatically for G3 Code, Devsist, and Cursor. Preview every generated format before saving.
              </div>
              <div className="ds-skills-formats-hint">
                {["SKILL.md", ".mdc", "AGENTS.md", "Codex", "JSON", "YAML", ".zip"].map((fmt) => (
                  <span className="ds-skill-pill" key={fmt}>{fmt}</span>
                ))}
              </div>
            </div>
          ) : (
            <div className="ds-skills-paste-box">
              <div className="ds-skills-paste-row">
                <input
                  className="ds-input"
                  value={uploadFilename}
                  onChange={(e) => setUploadFilename(e.target.value)}
                  placeholder="Filename (e.g. SKILL.md, rule.mdc, skill.yaml)"
                  aria-label="Skill filename"
                  style={{ flex: 1, minWidth: 200 }}
                />
                <button
                  type="button"
                  className="ds-btn primary"
                  disabled={previewBusy}
                  onClick={handlePastePreview}
                >
                  {previewBusy ? "Parsing…" : "Preview formats"}
                </button>
              </div>
              <textarea
                className="ds-skills-textarea"
                value={uploadText}
                onChange={(e) => setUploadText(e.target.value)}
                placeholder="Paste SKILL.md, Cursor .mdc, AGENTS.md, Codex prompt, JSON, or YAML here…"
                aria-label="Skill source content"
              />
            </div>
          )}

          {uploadError ? (
            <div className="ds-skills-alert" role="alert" data-testid="upload-error">
              <span>{uploadError}</span>
            </div>
          ) : null}

          {preview ? (
            <div className="ds-skills-preview-panel" data-testid="upload-preview">
              <div className="ds-skill-title-line">
                <span className="ds-skill-name">{preview.skill.name}</span>
                <span className="ds-skill-ver">v{preview.skill.version}</span>
                <span className="ds-skill-pill is-accent">{SOURCE_FORMAT_LABELS[preview.skill.sourceFormat]}</span>
                <span className="ds-skill-pill">{preview.skill.metadata.category}</span>
                <span className="ds-skill-pill">slug: {preview.skill.slug}</span>
                {Object.keys(preview.skill.files).length > 0 ? (
                  <span className="ds-skill-pill">{Object.keys(preview.skill.files).length} helper file(s)</span>
                ) : null}
              </div>
              <div className="ds-skill-desc" style={{ whiteSpace: "normal" }}>
                {preview.skill.description}
              </div>

              <div className="ds-skills-cats" role="tablist" aria-label="Generated format previews">
                {(Object.keys(FORMAT_LABELS) as FormatKey[]).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    role="tab"
                    aria-selected={previewFormatTab === fmt}
                    className={`ds-skills-cat ${previewFormatTab === fmt ? "is-active" : ""}`}
                    onClick={() => setPreviewFormatTab(fmt)}
                  >
                    {FORMAT_LABELS[fmt]}
                  </button>
                ))}
              </div>

              <div style={{ position: "relative" }}>
                <pre className="ds-skills-code-view" data-testid="preview-format-output">
                  {preview.formats[previewFormatTab]}
                </pre>
                <div style={{ position: "absolute", top: 8, right: 8 }}>
                  <IconButton
                    label={`Copy ${FORMAT_LABELS[previewFormatTab]}`}
                    onClick={() => copyText(`prev-${previewFormatTab}`, preview.formats[previewFormatTab])}
                  >
                    {copiedKey === `prev-${previewFormatTab}` ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
                  </IconButton>
                </div>
              </div>

              <div className="ds-skills-save-bar">
                <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                  <Toggle
                    label="Install immediately on this Dev Box"
                    checked={installAfterSave}
                    onChange={setInstallAfterSave}
                  />
                  <span style={{ fontSize: 12.5, color: "var(--ds-text-2)" }}>
                    Install immediately on this Dev Box
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {savedSkill ? (
                    <>
                      <span className={`ds-skill-pill ${statusTone(savedSkill.status)}`} data-testid="saved-skill-status">
                        {statusLabel(savedSkill.status)}
                      </span>
                      {savedSkill.status === "draft" || savedSkill.status === "rejected" ? (
                        <button
                          type="button"
                          className="ds-btn primary"
                          disabled={busyId === savedSkill.id}
                          onClick={() => void handlePublish(savedSkill)}
                        >
                          <ShieldIcon size={16} /> Publish to marketplace
                        </button>
                      ) : null}
                    </>
                  ) : (
                    <button
                      type="button"
                      className="ds-btn primary"
                      disabled={busyId === "upload-save"}
                      onClick={() => void handleSaveUpload()}
                    >
                      <PlusIcon size={16} /> {busyId === "upload-save" ? "Saving…" : "Save skill"}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* SLIDE-OVER DETAIL DRAWER */}
      <AnimatePresence>
        {selectedId ? (
          <motion.div
            className="ds-skills-drawer-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setSelectedId(null)}
          >
            <motion.aside
              className="ds-skills-drawer"
              role="dialog"
              aria-modal="true"
              aria-label={detail ? `Skill details: ${detail.name}` : "Skill details"}
              initial={{ x: 42, opacity: 0.9 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: 42, opacity: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 36 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="ds-skills-drawer-head">
                <div style={{ minWidth: 0 }}>
                  <h2 className="ds-skills-drawer-title">{detail?.name ?? "Loading skill…"}</h2>
                  {detail ? (
                    <div className="ds-skills-drawer-slug">
                      /workspaces/.devspace/skills/{detail.slug}/SKILL.md · v{detail.version}
                    </div>
                  ) : null}
                </div>
                <IconButton label="Close skill details" onClick={() => setSelectedId(null)}>
                  <CloseIcon size={16} />
                </IconButton>
              </div>

              <div className="ds-skills-drawer-body">
                {detailError ? (
                  <div className="ds-skills-alert" role="alert">
                    <span>{detailError}</span>
                  </div>
                ) : detailLoading || !detail ? (
                  <div className="ds-skills-skeleton-row" style={{ padding: 0, border: "none" }}>
                    <div className="ds-skills-shimmer" style={{ width: "55%" }} />
                    <div className="ds-skills-shimmer" style={{ width: "90%", height: 64 }} />
                  </div>
                ) : (
                  <>
                    <div className="ds-skill-meta-line">
                      <span className={`ds-skill-pill ${detail.origin === "curated" || detail.visibility === "org" ? "is-accent" : ""}`}>
                        {detail.visibility === "org" || detail.origin === "org"
                          ? "org-published"
                          : detail.origin === "curated"
                            ? "curated"
                            : "upload"}
                      </span>
                      <span className={`ds-skill-pill ${statusTone(detail.status)}`}>{statusLabel(detail.status)}</span>
                      <span className="ds-skill-pill">{detail.category}</span>
                      <span className="ds-skill-pill">{SOURCE_FORMAT_LABELS[detail.sourceFormat]}</span>
                      {detail.tags.map((t) => (
                        <span className="ds-skill-pill" key={t}>#{t}</span>
                      ))}
                    </div>

                    <p style={{ margin: 0, fontSize: 13, color: "var(--ds-text-2)", lineHeight: 1.5 }}>
                      {detail.description}
                    </p>

                    <div className="ds-skills-drawer-actions">
                      {installedBySlug.has(detail.slug) ? (
                        <>
                          <button
                            type="button"
                            className="ds-btn primary"
                            disabled={busyId === detail.slug}
                            onClick={() => void handleUpdate(detail.slug, detail.name)}
                          >
                            <RefreshIcon size={16} /> Update
                          </button>
                          <button
                            type="button"
                            className="ds-btn"
                            disabled={busyId === detail.slug}
                            onClick={() => void handleUninstall(detail.slug, detail.name)}
                          >
                            <TrashIcon size={16} /> Uninstall
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="ds-btn primary"
                          disabled={busyId === detail.id}
                          onClick={() => void handleInstall(detail)}
                        >
                          <PlusIcon size={16} /> {busyId === detail.id ? "Installing…" : "Install"}
                        </button>
                      )}
                      {detail.origin === "upload" && (detail.status === "draft" || detail.status === "rejected") ? (
                        <button
                          type="button"
                          className="ds-btn"
                          disabled={busyId === detail.id}
                          onClick={() => void handlePublish(detail)}
                        >
                          <ShieldIcon size={16} /> Publish to marketplace
                        </button>
                      ) : null}
                    </div>

                    <div className="ds-skills-adapters">
                      <div style={{ fontSize: 11, fontFamily: "var(--ds-font-mono)", color: "var(--ds-text-3)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                        Shared agent visibility {installedBySlug.has(detail.slug) ? "(active)" : "(on install)"}
                      </div>
                      {AGENTS.map((agent) => (
                        <div className="ds-skills-adapter-row" key={agent.id}>
                          <span className={installedBySlug.has(detail.slug) ? "ds-skill-agent-tag" : "ds-skill-pill"}>
                            {agent.name}
                          </span>
                          <span className="ds-skills-adapter-path">{agent.pathFor(detail.slug)}</span>
                        </div>
                      ))}
                    </div>

                    {Object.keys(detail.files).length > 0 ? (
                      <div className="ds-skills-cats" role="tablist" aria-label="Skill files">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={detailFileTab === "SKILL.md"}
                          className={`ds-skills-cat ${detailFileTab === "SKILL.md" ? "is-active" : ""}`}
                          onClick={() => setDetailFileTab("SKILL.md")}
                        >
                          SKILL.md
                        </button>
                        {Object.keys(detail.files).map((filePath) => (
                          <button
                            key={filePath}
                            type="button"
                            role="tab"
                            aria-selected={detailFileTab === filePath}
                            className={`ds-skills-cat ${detailFileTab === filePath ? "is-active" : ""}`}
                            onClick={() => setDetailFileTab(filePath)}
                          >
                            {filePath}
                          </button>
                        ))}
                      </div>
                    ) : null}

                    {detailFileTab === "SKILL.md" ? (
                      <SkillMarkdown source={detail.body} />
                    ) : (
                      <div style={{ position: "relative" }}>
                        <pre className="ds-skills-code-view">{detail.files[detailFileTab] ?? ""}</pre>
                        <div style={{ position: "absolute", top: 8, right: 8 }}>
                          <IconButton
                            label={`Copy ${detailFileTab}`}
                            onClick={() => copyText(detailFileTab, detail.files[detailFileTab] ?? "")}
                          >
                            {copiedKey === detailFileTab ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
                          </IconButton>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </motion.aside>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
