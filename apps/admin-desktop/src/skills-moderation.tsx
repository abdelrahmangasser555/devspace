import { useCallback, useEffect, useMemo, useState } from "react";
import type { SkillDetail, SkillDetailResponse, SkillListResponse, SkillSummary } from "@devspace/contracts";
import {
  AnimatePresence,
  CheckIcon,
  ChevronIcon,
  CloseIcon,
  IconButton,
  RefreshIcon,
  SearchIcon,
  ShieldIcon,
  motion,
} from "@devspace/ui";
import type { AdminData } from "./desktop-apps.js";
import "./skills-moderation.css";

export function SkillsModerationApp({ data }: { data: AdminData }) {
  const [pending, setPending] = useState<SkillSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  // Inline reject state
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  // Detail drawer
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SkillDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadPending = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await data.api<SkillListResponse>("/v1/admin/skills/pending?limit=100");
      setPending(res.skills);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load pending skills.");
    } finally {
      setLoading(false);
    }
  }, [data]);

  useEffect(() => {
    void loadPending();
  }, [loadPending]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    data
      .api<SkillDetailResponse>(`/v1/skills/catalogue/${encodeURIComponent(selectedId)}`)
      .then((res) => {
        if (!cancelled) setDetail(res.skill);
      })
      .catch(() => {
        if (!cancelled) setDetail(null);
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [data, selectedId]);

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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return pending;
    return pending.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q),
    );
  }, [pending, query]);

  const handleOrgPublish = async (skill: SkillSummary) => {
    setBusyId(skill.id);
    setNotice(null);
    try {
      await data.api(`/v1/admin/skills/${encodeURIComponent(skill.id)}/org-publish`, "POST", { autoInstall: true });
      setNotice({ tone: "ok", text: `Org-published "${skill.name}" for company members.` });
      if (selectedId === skill.id) setSelectedId(null);
      await loadPending();
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "Could not org-publish skill." });
    } finally {
      setBusyId(null);
    }
  };

  const handleApprove = async (skill: SkillSummary) => {
    setBusyId(skill.id);
    setNotice(null);
    try {
      await data.api<SkillDetailResponse>(`/v1/admin/skills/${encodeURIComponent(skill.id)}/approve`, "POST", {});
      setNotice({ tone: "ok", text: `Approved "${skill.name}" — now visible in the public Marketplace.` });
      if (selectedId === skill.id) setSelectedId(null);
      if (rejectingId === skill.id) setRejectingId(null);
      await loadPending();
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "Approval failed." });
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (skill: SkillSummary) => {
    setBusyId(skill.id);
    setNotice(null);
    try {
      await data.api<SkillDetailResponse>(`/v1/admin/skills/${encodeURIComponent(skill.id)}/reject`, "POST", {
        reason: rejectReason.trim(),
      });
      setNotice({ tone: "ok", text: `Rejected "${skill.name}"${rejectReason.trim() ? `: ${rejectReason.trim()}` : ""}.` });
      setRejectingId(null);
      setRejectReason("");
      if (selectedId === skill.id) setSelectedId(null);
      await loadPending();
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "Rejection failed." });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="ds-amod" data-testid="admin-skills-app">
      <div className="ds-amod-topbar">
        <div className="ds-amod-head-left">
          <ShieldIcon size={16} />
          <h2 className="ds-amod-title">Pending skill submissions</h2>
          <span className={`ds-amod-pill ${total > 0 ? "is-warn" : "is-ok"}`} data-testid="pending-count">
            {total} pending
          </span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flex: 1, justifyContent: "flex-end" }}>
          <div className="ds-amod-search-wrap">
            <span className="ds-amod-search-icon" aria-hidden="true">
              <SearchIcon size={16} />
            </span>
            <input
              className="ds-input ds-amod-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter pending skills…"
              aria-label="Filter pending skills"
            />
          </div>
          <IconButton label="Refresh pending skills" onClick={() => void loadPending()}>
            <RefreshIcon size={16} />
          </IconButton>
        </div>
      </div>

      {notice ? (
        <div className={`ds-amod-alert ${notice.tone === "ok" ? "is-ok" : ""}`} role={notice.tone === "error" ? "alert" : "status"}>
          <span>{notice.text}</span>
          <IconButton label="Dismiss notice" onClick={() => setNotice(null)}>
            <CloseIcon size={16} />
          </IconButton>
        </div>
      ) : null}

      {error ? (
        <div className="ds-amod-alert" role="alert">
          <span>{error}</span>
          <button type="button" className="ds-btn" onClick={() => void loadPending()}>
            Retry
          </button>
        </div>
      ) : loading ? (
        <div className="ds-amod-shelf" aria-busy="true">
          <div style={{ padding: 20, color: "var(--ds-text-3)", fontFamily: "var(--ds-font-mono)", fontSize: 12 }}>
            Loading pending submissions…
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="ds-amod-empty" data-testid="admin-skills-empty">
          <ShieldIcon size={24} />
          <div style={{ fontWeight: 600, fontSize: 14 }}>
            {query ? "No pending skills match that filter" : "Moderation queue is clear"}
          </div>
          <div style={{ fontSize: 12.5, color: "var(--ds-text-3)", maxWidth: 360 }}>
            {query
              ? "Clear the search filter to see all pending submissions."
              : "When developers submit an uploaded skill for the public Marketplace, it will appear here for review."}
          </div>
        </div>
      ) : (
        <div className="ds-amod-shelf" role="list" aria-label="Pending skills">
          {filtered.map((skill) => {
            const isBusy = busyId === skill.id;
            const isRejecting = rejectingId === skill.id;
            return (
              <div
                key={skill.id}
                role="listitem"
                tabIndex={0}
                className="ds-amod-row"
                data-pending-slug={skill.slug}
                onClick={() => setSelectedId(skill.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedId(skill.id);
                  }
                }}
              >
                <div className="ds-amod-rail" aria-hidden="true" />
                <div className="ds-amod-main">
                  <div className="ds-amod-name-line">
                    <span className="ds-amod-name">{skill.name}</span>
                    <span className="ds-amod-pill">v{skill.version}</span>
                    <span className="ds-amod-pill">{skill.category}</span>
                    <span className="ds-amod-pill">{skill.sourceFormat}</span>
                  </div>
                  <div className="ds-amod-desc">{skill.description}</div>
                </div>
                <div className="ds-amod-actions" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className="ds-btn primary"
                    disabled={isBusy}
                    onClick={() => void handleApprove(skill)}
                  >
                    <CheckIcon size={16} /> Approve
                  </button>
                  <button
                    type="button"
                    className="ds-btn"
                    disabled={isBusy}
                    onClick={() => void handleOrgPublish(skill)}
                  >
                    Org-publish
                  </button>
                  <button
                    type="button"
                    className="ds-btn"
                    disabled={isBusy}
                    onClick={() => {
                      setRejectingId(isRejecting ? null : skill.id);
                      setRejectReason("");
                    }}
                  >
                    <CloseIcon size={16} /> Reject
                  </button>
                  <ChevronIcon size={16} direction="right" />
                </div>

                {isRejecting ? (
                  <div className="ds-amod-reject-bar" onClick={(e) => e.stopPropagation()}>
                    <input
                      className="ds-input"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Reason for rejection (recorded in audit log)…"
                      aria-label={`Rejection reason for ${skill.name}`}
                      style={{ flex: 1 }}
                      autoFocus
                    />
                    <button
                      type="button"
                      className="ds-btn primary"
                      disabled={isBusy}
                      onClick={() => void handleReject(skill)}
                    >
                      Confirm reject
                    </button>
                    <button
                      type="button"
                      className="ds-btn"
                      onClick={() => {
                        setRejectingId(null);
                        setRejectReason("");
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <AnimatePresence>
        {selectedId ? (
          <motion.div
            className="ds-amod-drawer-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setSelectedId(null)}
          >
            <motion.aside
              className="ds-amod-drawer"
              role="dialog"
              aria-modal="true"
              aria-label={detail ? `Review skill: ${detail.name}` : "Review skill"}
              initial={{ x: 40, opacity: 0.9 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: 40, opacity: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 36 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="ds-amod-drawer-head">
                <div>
                  <h3 style={{ margin: 0, fontSize: 16 }}>{detail?.name ?? "Loading…"}</h3>
                  {detail ? (
                    <div style={{ fontSize: 11.5, fontFamily: "var(--ds-font-mono)", color: "var(--ds-text-3)", marginTop: 3 }}>
                      {detail.slug} · v{detail.version} · {detail.sourceFormat}
                    </div>
                  ) : null}
                </div>
                <IconButton label="Close review drawer" onClick={() => setSelectedId(null)}>
                  <CloseIcon size={16} />
                </IconButton>
              </div>
              <div className="ds-amod-drawer-body">
                {detailLoading || !detail ? (
                  <div style={{ color: "var(--ds-text-3)", fontFamily: "var(--ds-font-mono)", fontSize: 12 }}>
                    Loading skill content…
                  </div>
                ) : (
                  <>
                    <p style={{ margin: 0, fontSize: 13, color: "var(--ds-text-2)" }}>{detail.description}</p>
                    <pre className="ds-amod-code">{detail.body}</pre>
                    {Object.entries(detail.files).map(([filePath, content]) => (
                      <div key={filePath}>
                        <div style={{ fontSize: 11, fontFamily: "var(--ds-font-mono)", color: "var(--ds-text-3)", marginBottom: 4 }}>
                          {filePath}
                        </div>
                        <pre className="ds-amod-code">{content}</pre>
                      </div>
                    ))}
                    <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingTop: 8, borderTop: "1px solid var(--ds-line)" }}>
                      <input
                        className="ds-input"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Optional rejection reason…"
                        aria-label="Drawer rejection reason"
                      />
                      <div style={{ display: "flex", gap: 8 }}>
                        <button
                          type="button"
                          className="ds-btn primary"
                          disabled={busyId === detail.id}
                          onClick={() => void handleApprove(detail)}
                        >
                          <CheckIcon size={16} /> Approve & publish
                        </button>
                        <button
                          type="button"
                          className="ds-btn"
                          disabled={busyId === detail.id}
                          onClick={() => void handleReject(detail)}
                        >
                          <CloseIcon size={16} /> Reject
                        </button>
                      </div>
                    </div>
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
