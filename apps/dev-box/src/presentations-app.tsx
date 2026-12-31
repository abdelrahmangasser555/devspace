import { useCallback, useEffect, useState, type FormEvent } from "react";
import type {
  StudioArtifact,
  StudioDeck,
  StudioJobResponse,
  StudioListArtifactsResponse,
  StudioStreamTicket,
} from "@devspace/contracts";
import { IconButton, PresentationsLogo, RefreshIcon, Segmented } from "@devspace/ui";
import { subscribeStudioOpenIntent, toStudioWorkspacePath } from "./studio-bridge.js";
import {
  StudioJobsTray,
  extractErrorMessage,
  fmtShortDate,
  isUnsupportedConversionError,
  newIdempotencyKey,
  resolveStudioUrl,
  useStudioApiBase,
  useStudioJobsPoller,
  type StudioApi,
} from "./studio-shared.js";
import "./studio-apps.css";

type DeckTheme = "gaming" | "sketchbook" | "studio" | "export";
type DeckBlock =
  | { type: "markdown"; text: string }
  | { type: "image"; src: string; alt?: string }
  | { type: "code"; language: string; text: string }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "chart"; labels: string[]; values: number[] };

type DeckSlide = {
  id: string;
  layout: string;
  title: string;
  blocks: DeckBlock[];
  notes: string;
  direction?: "ltr" | "rtl" | "auto";
};

type DeckData = {
  title: string;
  language: string;
  direction: "ltr" | "rtl" | "auto";
  aspect: "16:9" | "4:3";
  theme: DeckTheme;
  slides: DeckSlide[];
};

type SlidesTab = "decks" | "viewer" | "open";

function SlideChartSvg({ labels, values }: { labels: string[]; values: number[] }) {
  const max = Math.max(1, ...values.map((v) => Math.abs(v)));
  const w = 420;
  const h = 150;
  const barW = Math.max(18, Math.floor((w - 40) / Math.max(1, labels.length)) - 10);
  return (
    <div className="ds-sp-scroll" tabIndex={0}>
      <svg className="ds-sp-chart-svg" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Slide bar chart">
        {values.map((val, i) => {
          const bh = Math.max(4, Math.round((Math.abs(val) / max) * 95));
          const x = 24 + i * (barW + 10);
          const y = 115 - bh;
          return (
            <g key={i}>
              <rect x={x} y={y} width={barW} height={bh} rx={3} fill="var(--ds-accent)" />
              <text x={x + barW / 2} y={y - 5} textAnchor="middle" fontSize="11" fill="currentColor">
                {val}
              </text>
              <text x={x + barW / 2} y={134} textAnchor="middle" fontSize="11" fill="currentColor">
                {labels[i] ?? `#${i + 1}`}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function SlideStage({ slide, theme, aspect, defaultDir }: { slide: DeckSlide; theme: DeckTheme; aspect: "16:9" | "4:3"; defaultDir: string }) {
  const dir = slide.direction && slide.direction !== "auto" ? slide.direction : defaultDir === "rtl" ? "rtl" : "ltr";
  return (
    <article
      className={"ds-slide-stage" + (aspect === "4:3" ? " is-4-3" : "")} tabIndex={0}
      data-deck-theme={theme}
      dir={dir}
      data-testid="slide-stage"
    >
      <div className="ds-sp-band-head">
        <h3 className="ds-slide-stage-title">{slide.title || "Untitled slide"}</h3>
        <span className="ds-sp-badge">{slide.layout}</span>
      </div>
      {slide.blocks.map((block, idx) => {
        if (block.type === "markdown") {
          return (
            <div key={idx} style={{ whiteSpace: "pre-wrap", fontSize: 14, lineHeight: 1.55 }}>
              {block.text}
            </div>
          );
        }
        if (block.type === "code") {
          return (
            <pre key={idx} className="ds-slide-code">
              <code>{block.text}</code>
            </pre>
          );
        }
        if (block.type === "table") {
          return (
            <div key={idx} className="ds-sp-scroll" tabIndex={0}>
              <table className="ds-sp-table">
                <thead>
                  <tr>
                    {block.headers.map((h, i) => (
                      <th key={i}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((r, ri) => (
                    <tr key={ri}>
                      {r.map((cell, ci) => (
                        <td key={ci}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (block.type === "chart") {
          return <SlideChartSvg key={idx} labels={block.labels} values={block.values} />;
        }
        return (
          <div key={idx} className="ds-sp-mono">
            Image: {block.alt || block.src}
          </div>
        );
      })}
    </article>
  );
}

export function PresentationsApp({ data }: { data: { api: StudioApi; userName: string } }) {
  const api = data.api;
  const apiBase = useStudioApiBase();
  const [tab, setTab] = useState<SlidesTab>("decks");
  const [decks, setDecks] = useState<StudioArtifact[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [active, setActive] = useState<StudioDeck | null>(null);
  const [slideIdx, setSlideIdx] = useState(0);
  const [presentMode, setPresentMode] = useState(false);
  const [showNotes, setShowNotes] = useState(false);

  // New deck form
  const [newTitle, setNewTitle] = useState("");
  const [newTheme, setNewTheme] = useState<DeckTheme>("studio");
  const [newMarkdown, setNewMarkdown] = useState(
    "# Q1 Product Update\n\nKey milestones and architecture progress\n---\n# Performance\n\n- 60 fps across all three themes\n- On-demand studio render jobs",
  );

  // External file state (PDF, HTML deck, or PPTX import)
  const [extPath, setExtPath] = useState("");
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [htmlDeck, setHtmlDeck] = useState<{ path: string; html: string } | null>(null);

  const openExternalDeckFile = useCallback(
    async (rawPath: string) => {
      const virtualPath = toStudioWorkspacePath(rawPath);
      setExtPath(virtualPath);
      setTab("open");
      setBusy(true);
      setError(null);
      setPdfUrl(null);
      setHtmlDeck(null);
      const lower = virtualPath.toLowerCase();
      try {
        if (lower.endsWith(".pdf")) {
          const ticket = await api<StudioStreamTicket>("/v1/studio/stream-ticket", "POST", { path: virtualPath });
          setPdfUrl(resolveStudioUrl(apiBase, ticket.url));
          setNotice(`Opened PDF: ${virtualPath.split("/").pop()}`);
        } else if (lower.endsWith(".html")) {
          const rep = await api<{ html: string; path: string }>(
            `/v1/studio/report?path=${encodeURIComponent(virtualPath)}`,
          );
          setHtmlDeck(rep);
          setNotice(`Opened deck HTML: ${virtualPath.split("/").pop()}`);
        } else if (lower.endsWith(".pptx") || lower.endsWith(".ppt")) {
          const res = await api<{ deck?: StudioDeck; job?: StudioJobResponse["job"] }>("/v1/studio/presentations/import", "POST", {
            path: virtualPath,
            idempotencyKey: newIdempotencyKey("pptx-imp"),
          });
          if (res.deck) {
            setActive(res.deck);
            setSlideIdx(0);
            setTab("viewer");
            setNotice(`Imported PPTX as "${res.deck.title}".`);
          } else if (res.job) {
            jobsState.trackJob(res.job);
            setNotice("PPTX import job queued.");
          }
        } else {
          setError("Unsupported file type for Presentations. Open a .pdf, .html deck, or .pptx file.");
        }
      } catch (err) {
        const msg = extractErrorMessage(err, "Could not open presentation file.");
        if (isUnsupportedConversionError(msg)) {
          setError(
            "PPTX conversion is unavailable on this machine (LibreOffice is not installed). Export as PDF or HTML, or import Markdown slides instead.",
          );
        } else {
          setError(msg);
        }
      } finally {
        setBusy(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, apiBase],
  );

  const jobsState = useStudioJobsPoller(api, "presentations", (job) => {
    if (job.outputPath) {
      setNotice(`Export ready: ${job.outputPath.split("/").pop()}`);
    }
  });

  const loadDecks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<StudioListArtifactsResponse>("/v1/studio/presentations?limit=50");
      setDecks(res.items ?? []);
      setError(null);
    } catch (err) {
      setError(extractErrorMessage(err, "Could not load presentations."));
    } finally {
      setLoading(false);
    }
  }, [api]);

  const selectDeck = useCallback(
    async (id: string) => {
      setBusy(true);
      setError(null);
      try {
        const res = await api<{ deck: StudioDeck }>(`/v1/studio/presentations/${encodeURIComponent(id)}`);
        setActive(res.deck);
        setSlideIdx(0);
        setTab("viewer");
      } catch (err) {
        setError(extractErrorMessage(err, "Could not load deck."));
      } finally {
        setBusy(false);
      }
    },
    [api],
  );

  useEffect(() => {
    void loadDecks();
  }, [loadDecks]);

  useEffect(() => {
    return subscribeStudioOpenIntent("presentations", (filePath) => {
      void openExternalDeckFile(filePath);
    });
  }, [openExternalDeckFile]);

  const deckData = (active?.deck as DeckData | undefined) ?? null;
  const slides: DeckSlide[] = deckData?.slides ?? ((active?.slides as DeckSlide[] | undefined) ?? []);
  const currentSlide = slides[slideIdx] ?? null;

  // Keyboard navigation when viewing a deck or in fullscreen present mode
  useEffect(() => {
    if (tab !== "viewer" && !presentMode) return;
    if (slides.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        setSlideIdx((i) => Math.min(slides.length - 1, i + 1));
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        setSlideIdx((i) => Math.max(0, i - 1));
      } else if (e.key === "Home") {
        e.preventDefault();
        setSlideIdx(0);
      } else if (e.key === "End") {
        e.preventDefault();
        setSlideIdx(slides.length - 1);
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        setPresentMode((v) => !v);
      } else if (e.key === "Escape" && presentMode) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setPresentMode(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [tab, presentMode, slides.length]);

  async function onCreateDeck(e: FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ deck: StudioDeck }>("/v1/studio/presentations", "POST", {
        title: newTitle.trim(),
        theme: newTheme,
        markdown: newMarkdown.replace(/\\n/g, "\n"),
        idempotencyKey: newIdempotencyKey("deck-create"),
      });
      setNewTitle("");
      setActive(res.deck);
      setSlideIdx(0);
      setTab("viewer");
      setNotice(`Created deck "${res.deck.title}".`);
      void loadDecks();
    } catch (err) {
      setError(extractErrorMessage(err, "Could not create presentation."));
    } finally {
      setBusy(false);
    }
  }

  async function onChangeTheme(theme: DeckTheme) {
    if (!active) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ deck: StudioDeck }>(
        `/v1/studio/presentations/${encodeURIComponent(active.id)}/theme`,
        "POST",
        { theme },
      );
      setActive(res.deck);
      setNotice(`Switched deck theme to ${theme}.`);
    } catch (err) {
      setError(extractErrorMessage(err, "Could not update deck theme."));
    } finally {
      setBusy(false);
    }
  }

  async function onExport(format: "html" | "pdf" | "pptx") {
    if (!active) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<StudioJobResponse>(
        `/v1/studio/presentations/${encodeURIComponent(active.id)}/export`,
        "POST",
        { formats: [format], idempotencyKey: newIdempotencyKey(`deck-${format}`) },
      );
      jobsState.trackJob(res.job);
      setNotice(`Exporting ${format.toUpperCase()}…`);
    } catch (err) {
      const msg = extractErrorMessage(err, `Could not export ${format.toUpperCase()}.`);
      setError(
        isUnsupportedConversionError(msg)
          ? "PDF/PPTX conversion is not available without LibreOffice. HTML export is always supported."
          : msg,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ds-sp" data-testid="presentations-app">
      <header className="ds-sp-topbar">
        <div className="ds-sp-identity">
          <PresentationsLogo size={24} />
          <h2 className="ds-sp-title">Presentations</h2>
          <span className="ds-sp-pill">Slides · PDF · PPTX</span>
        </div>
        <div className="ds-sp-actions">
          <IconButton label="Refresh presentations" onClick={() => void loadDecks()}>
            <RefreshIcon size={16} />
          </IconButton>
        </div>
      </header>

      <nav className="ds-sp-nav" aria-label="Presentations sections">
        <Segmented
          label="Presentations views"
          value={tab}
          onChange={(v) => setTab(v as SlidesTab)}
          options={[
            { value: "decks", label: `Decks (${decks.length})` },
            { value: "viewer", label: active ? `Deck · ${active.title}` : "Slide Viewer" },
            { value: "open", label: "Open PDF / File" },
          ]}
        />
      </nav>

      {error ? (
        <div className="ds-sp-banner is-error" role="alert">
          <span>{error}</span>
          <button type="button" className="ds-sp-btn is-sm" onClick={() => setError(null)}>Dismiss</button>
        </div>
      ) : null}

      {notice ? (
        <div className="ds-sp-banner is-ok" role="status">
          <span>{notice}</span>
          <button type="button" className="ds-sp-btn is-sm is-ghost" onClick={() => setNotice(null)}>Hide</button>
        </div>
      ) : null}

      <StudioJobsTray
        jobs={jobsState.jobs}
        busyCancelId={jobsState.busyCancelId}
        onCancel={jobsState.cancelJob}
        onOpenOutput={(outputPath) => void openExternalDeckFile(outputPath)}
      />

      {tab === "decks" ? (
        <>
          <section className="ds-sp-band" aria-label="Create presentation">
            <div className="ds-sp-band-head">
              <h3 className="ds-sp-band-title">New deck</h3>
              <span className="ds-sp-mono">Separate slides with ---</span>
            </div>
            <form className="ds-sp-band" style={{ padding: 0, border: "none", background: "transparent" }} onSubmit={(e) => void onCreateDeck(e)}>
              <div className="ds-sp-form-row">
                <div className="ds-sp-field">
                  <label className="ds-sp-label" htmlFor="deck-new-title">Deck title</label>
                  <input
                    id="deck-new-title"
                    className="ds-sp-input"
                    placeholder="DevSpace Investor Update"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                  />
                </div>
                <div className="ds-sp-field">
                  <label className="ds-sp-label" htmlFor="deck-new-theme">Theme</label>
                  <select
                    id="deck-new-theme"
                    className="ds-sp-select"
                    value={newTheme}
                    onChange={(e) => setNewTheme(e.target.value as DeckTheme)}
                  >
                    <option value="studio">Studio</option>
                    <option value="gaming">Gaming</option>
                    <option value="sketchbook">Sketchbook</option>
                    <option value="export">Export (clean white)</option>
                  </select>
                </div>
                <button type="submit" className="ds-sp-btn is-primary" disabled={busy || !newTitle.trim()}>
                  {busy ? "Creating…" : "Create deck"}
                </button>
              </div>
              <div className="ds-sp-field">
                <label className="ds-sp-label" htmlFor="deck-new-md">Starter Markdown slides</label>
                <textarea
                  id="deck-new-md"
                  className="ds-sp-textarea is-mono"
                  rows={3}
                  value={newMarkdown}
                  onChange={(e) => setNewMarkdown(e.target.value)}
                />
              </div>
            </form>
          </section>

          <section className="ds-sp-band" aria-label="Decks list">
            <div className="ds-sp-band-head">
              <h3 className="ds-sp-band-title">Your decks</h3>
              <span className="ds-sp-mono">{decks.length} total</span>
            </div>
            {loading ? (
              <p className="ds-sp-muted">Loading decks…</p>
            ) : decks.length === 0 ? (
              <div className="ds-sp-empty">
                <strong>No decks yet.</strong>
                <span>Create a deck above or open a PDF / HTML deck / PPTX from Explorer.</span>
              </div>
            ) : (
              <ul className="ds-sp-list" data-testid="decks-list">
                {decks.map((d) => (
                  <li key={d.id}>
                    <button
                      type="button"
                      className={"ds-sp-list-row" + (active?.id === d.id ? " is-active" : "")}
                      onClick={() => void selectDeck(d.id)}
                    >
                      <span className="ds-sp-list-main">
                        <span className="ds-sp-list-name">{d.title}</span>
                        <span className="ds-sp-mono">{d.path}</span>
                      </span>
                      <span className="ds-sp-actions">
                        <span className="ds-sp-badge">rev {d.revision}</span>
                        <span className="ds-sp-mono">{fmtShortDate(d.updatedAt)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : null}

      {tab === "viewer" ? (
        active && currentSlide ? (
          <section className="ds-sp-band" aria-label="Slide viewer">
            <div className="ds-sp-band-head">
              <div className="ds-sp-actions">
                <button
                  type="button"
                  className="ds-sp-btn is-sm"
                  disabled={slideIdx <= 0}
                  onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
                >
                  Previous
                </button>
                <span className="ds-sp-mono" data-testid="slide-counter">
                  Slide {slideIdx + 1} / {slides.length}
                </span>
                <button
                  type="button"
                  className="ds-sp-btn is-sm"
                  disabled={slideIdx >= slides.length - 1}
                  onClick={() => setSlideIdx((i) => Math.min(slides.length - 1, i + 1))}
                >
                  Next
                </button>
                <button
                  type="button"
                  className="ds-sp-btn is-sm is-primary"
                  onClick={() => setPresentMode(true)}
                >
                  Present (F)
                </button>
              </div>

              <div className="ds-sp-actions">
                <label className="ds-sp-label" htmlFor="deck-theme-switch">Theme</label>
                <select
                  id="deck-theme-switch"
                  className="ds-sp-select"
                  style={{ width: "auto" }}
                  value={deckData?.theme ?? "studio"}
                  onChange={(e) => void onChangeTheme(e.target.value as DeckTheme)}
                >
                  <option value="studio">Studio</option>
                  <option value="gaming">Gaming</option>
                  <option value="sketchbook">Sketchbook</option>
                  <option value="export">Export</option>
                </select>
                <button type="button" className="ds-sp-btn is-sm" disabled={busy} onClick={() => void onExport("html")}>
                  Export HTML
                </button>
                <button type="button" className="ds-sp-btn is-sm" disabled={busy} onClick={() => void onExport("pdf")}>
                  Export PDF
                </button>
                <button type="button" className="ds-sp-btn is-sm" disabled={busy} onClick={() => void onExport("pptx")}>
                  Export PPTX
                </button>
              </div>
            </div>

            <div className="ds-slides-shell">
              <div className="ds-slides-rail" role="listbox" aria-label="Slide thumbnails" data-testid="slides-rail">
                {slides.map((s, idx) => (
                  <button
                    key={s.id}
                    type="button"
                    role="option"
                    aria-selected={idx === slideIdx}
                    className={"ds-slide-thumb" + (idx === slideIdx ? " is-active" : "")}
                    onClick={() => setSlideIdx(idx)}
                  >
                    <span className="ds-sp-mono">#{idx + 1} · {s.layout}</span>
                    <strong>{s.title || "Untitled"}</strong>
                  </button>
                ))}
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "var(--ds-space-3)", minWidth: 0 }}>
                <SlideStage
                  slide={currentSlide}
                  theme={deckData?.theme ?? "studio"}
                  aspect={deckData?.aspect ?? "16:9"}
                  defaultDir={deckData?.direction ?? "ltr"}
                />
                <div className="ds-sp-band-head">
                  <button
                    type="button"
                    className="ds-sp-btn is-sm is-ghost"
                    onClick={() => setShowNotes((v) => !v)}
                  >
                    {showNotes ? "Hide speaker notes" : "Speaker notes"}
                  </button>
                  <span className="ds-sp-mono">Keys: ← / → navigate · F fullscreen · Esc exit</span>
                </div>
                {showNotes ? (
                  <div className="ds-sp-banner">
                    <span>{currentSlide.notes || "No speaker notes for this slide."}</span>
                  </div>
                ) : null}
              </div>
            </div>
          </section>
        ) : (
          <div className="ds-sp-empty">
            <strong>No deck selected.</strong>
            <span>Choose a deck from the Decks tab or create a new one.</span>
          </div>
        )
      ) : null}

      {tab === "open" ? (
        <section className="ds-sp-band" aria-label="Open external PDF or deck">
          <div className="ds-sp-band-head">
            <h3 className="ds-sp-band-title">Open PDF, deck HTML, or PPTX</h3>
            <span className="ds-sp-mono">Works with files not created by the harness</span>
          </div>
          <form
            className="ds-sp-form-row"
            onSubmit={(e) => {
              e.preventDefault();
              if (extPath.trim()) void openExternalDeckFile(extPath.trim());
            }}
          >
            <div className="ds-sp-field">
              <label className="ds-sp-label" htmlFor="slides-ext-path">Workspace file path</label>
              <input
                id="slides-ext-path"
                className="ds-sp-input is-mono"
                placeholder="/workspaces/demo/brochure.pdf"
                value={extPath}
                onChange={(e) => setExtPath(e.target.value)}
              />
            </div>
            <button type="submit" className="ds-sp-btn is-primary" disabled={busy || !extPath.trim()}>
              {busy ? "Opening…" : "Open file"}
            </button>
          </form>

          {pdfUrl ? (
            <iframe
              title="PDF viewer"
              src={pdfUrl}
              className="ds-sp-frame"
              data-testid="slides-pdf-viewer"
            />
          ) : htmlDeck ? (
            <iframe
              title="Deck HTML viewer"
              sandbox=""
              srcDoc={htmlDeck.html}
              className="ds-sp-frame"
              data-testid="slides-html-viewer"
            />
          ) : null}
        </section>
      ) : null}

      {presentMode && currentSlide ? (
        <div className="ds-slide-present-overlay" role="dialog" aria-modal="true" aria-label="Fullscreen presentation mode" data-testid="slides-present-overlay">
          <SlideStage
            slide={currentSlide}
            theme={deckData?.theme ?? "studio"}
            aspect={deckData?.aspect ?? "16:9"}
            defaultDir={deckData?.direction ?? "ltr"}
          />
          <div className="ds-slide-present-bar">
            <span>{active?.title} · Slide {slideIdx + 1} of {slides.length}</span>
            <div className="ds-sp-actions">
              <button type="button" className="ds-sp-btn is-sm" disabled={slideIdx <= 0} onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}>
                Previous
              </button>
              <button type="button" className="ds-sp-btn is-sm" disabled={slideIdx >= slides.length - 1} onClick={() => setSlideIdx((i) => Math.min(slides.length - 1, i + 1))}>
                Next
              </button>
              <button type="button" className="ds-sp-btn is-sm is-primary" onClick={() => setPresentMode(false)}>
                Exit present (Esc)
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
