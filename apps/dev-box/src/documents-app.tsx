import { useCallback, useEffect, useState, type FormEvent } from "react";
import type {
  StudioArtifact,
  StudioDocument,
  StudioJob,
  StudioJobResponse,
  StudioListArtifactsResponse,
  StudioStreamTicket,
} from "@devspace/contracts";
import type { DevBoxData } from "./desktop-apps.js";
import { subscribeStudioOpenIntent } from "./studio-bridge.js";
import {
  StudioDisabledNotice,
  StudioJobsTray,
  StudioWorkspaceFilePicker,
  extractErrorMessage,
  fmtShortDate,
  isFeatureDisabledError,
  newIdempotencyKey,
  resolveStudioUrl,
  useStudioApiBase,
  useStudioJobsPoller,
} from "./studio-shared.js";
import "./studio-apps.css";

type DocTab = "editor" | "pdf";
type ExtractedTextPayload = { pages?: Array<{ page: number; text: string }>; text?: string };

const STARTER_MD = `# Quarterly Architecture Brief

## Summary
DevSpace Studio compiles Markdown and structured documents into clean HTML, PDF, and DOCX deliverables.

- **Owner:** Engineering
- **Status:** Ready for review
- **Engine:** Pandoc / pdf-lib / docx
`;

export function DocumentsApp({ data }: { data: DevBoxData }) {
  const api = data.api;
  const apiBase = useStudioApiBase();

  const [tab, setTab] = useState<DocTab>("editor");
  const [docs, setDocs] = useState<StudioArtifact[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [selected, setSelected] = useState<StudioDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [disabledFeature, setDisabledFeature] = useState<{ feature: string; flag: string; detail?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Create form
  const [newTitle, setNewTitle] = useState("");
  const [newMarkdown, setNewMarkdown] = useState(STARTER_MD);

  // Preview & PDF tools state
  const [previewHtmlUrl, setPreviewHtmlUrl] = useState<string | null>(null);
  const [pdfPath, setPdfPath] = useState("");
  const [pdfStreamUrl, setPdfStreamUrl] = useState<string | null>(null);
  const [mergeSecondPath, setMergeSecondPath] = useState("");
  const [thumbnails, setThumbnails] = useState<Array<{ page: number; url: string; path: string }>>([]);
  const [extractedText, setExtractedText] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await api<StudioListArtifactsResponse>("/v1/studio/documents?limit=24");
      setDocs(res.items ?? []);
      setError(null);
    } catch (err) {
      setError(extractErrorMessage(err, "Could not load documents."));
    } finally {
      setLoadingList(false);
    }
  }, [api]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const openStreamUrl = useCallback(
    async (virtualPath: string): Promise<string | null> => {
      try {
        const ticket = await api<StudioStreamTicket>("/v1/studio/stream-ticket", "POST", { path: virtualPath });
        return resolveStudioUrl(apiBase, ticket.url);
      } catch {
        return null;
      }
    },
    [api, apiBase],
  );

  const openPdfPath = useCallback(
    async (virtualPath: string) => {
      setPdfPath(virtualPath);
      setTab("pdf");
      setError(null);
      setThumbnails([]);
      setExtractedText(null);
      const url = await openStreamUrl(virtualPath);
      if (url) {
        setPdfStreamUrl(url);
        setNotice(`Opened ${virtualPath.split("/").pop()}`);
      } else {
        setPdfStreamUrl(null);
        setError(`Could not open ${virtualPath}. Check that the file exists in /workspaces.`);
      }
    },
    [openStreamUrl],
  );

  const loadThumbnailsFromDir = useCallback(
    async (virtualDir: string) => {
      try {
        const rel = virtualDir.replace(/^\/workspaces/, "") || "/";
        const listed = await api<{ entries: Array<{ name: string; path: string; kind: string }> }>(
          `/v1/devbox/fs/list?path=${encodeURIComponent(rel)}`,
        );
        const pngs = (listed.entries ?? [])
          .filter((e) => e.kind === "file" && /^page-\d+\.png$/i.test(e.name))
          .sort((a, b) => {
            const na = Number(a.name.match(/\d+/)?.[0] ?? 0);
            const nb = Number(b.name.match(/\d+/)?.[0] ?? 0);
            return na - nb;
          });
        const items: Array<{ page: number; url: string; path: string }> = [];
        for (const entry of pngs.slice(0, 24)) {
          const vp = entry.path.startsWith("/workspaces/") ? entry.path : `/workspaces${entry.path}`;
          const url = await openStreamUrl(vp);
          if (url) {
            items.push({ page: Number(entry.name.match(/\d+/)?.[0] ?? items.length + 1), url, path: vp });
          }
        }
        setThumbnails(items);
      } catch {
        // leave existing state
      }
    },
    [api, openStreamUrl],
  );

  const loadExtractedText = useCallback(
    async (virtualDir: string) => {
      try {
        const rel = (virtualDir + "/text.json").replace(/^\/workspaces/, "");
        const file = await api<{ content: string }>(`/v1/devbox/fs/file?path=${encodeURIComponent(rel)}`);
        const parsed = JSON.parse(file.content) as ExtractedTextPayload;
        if (Array.isArray(parsed.pages)) {
          setExtractedText(parsed.pages.map((p) => `--- Page ${p.page} ---\n${p.text}`).join("\n\n"));
        } else if (typeof parsed.text === "string") {
          setExtractedText(parsed.text);
        } else {
          setExtractedText(file.content);
        }
      } catch {
        // optional
      }
    },
    [api],
  );

  const onJobSucceeded = useCallback(
    (job: StudioJob) => {
      if (!job.outputPath) return;
      const dir = job.outputPath;
      if (job.kind === "docs_export") {
        void openStreamUrl(`${dir}/document.html`).then((u) => {
          if (u) setPreviewHtmlUrl(u);
        });
        void openStreamUrl(`${dir}/document.pdf`).then((u) => {
          if (u) {
            setPdfPath(`${dir}/document.pdf`);
            setPdfStreamUrl(u);
          }
        });
        setNotice("Document export completed.");
      } else if (job.kind === "docs_pdf") {
        void loadThumbnailsFromDir(dir);
        void loadExtractedText(dir);
        void openStreamUrl(`${dir}/merged.pdf`).then((u) => {
          if (u) {
            setPdfPath(`${dir}/merged.pdf`);
            setPdfStreamUrl(u);
          }
        });
        setNotice("PDF job completed.");
      }
    },
    [openStreamUrl, loadThumbnailsFromDir, loadExtractedText],
  );

  const { jobs, trackJob, cancelJob, busyCancelId } = useStudioJobsPoller(api, "documents", onJobSucceeded);

  useEffect(() => {
    return subscribeStudioOpenIntent("documents", (incomingPath) => {
      if (incomingPath.toLowerCase().endsWith(".pdf")) {
        void openPdfPath(incomingPath);
      } else {
        setPdfPath(incomingPath);
        setTab("pdf");
      }
    });
  }, [openPdfPath]);

  const selectDocument = useCallback(
    async (id: string) => {
      setBusy(true);
      setError(null);
      try {
        const res = await api<{ document: StudioDocument }>(`/v1/studio/documents/${encodeURIComponent(id)}`);
        setSelected(res.document);
        setTab("editor");
        setPreviewHtmlUrl(null);
      } catch (err) {
        setError(extractErrorMessage(err, "Could not load document."));
      } finally {
        setBusy(false);
      }
    },
    [api],
  );

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ document: StudioDocument }>("/v1/studio/documents", "POST", {
        title,
        markdown: newMarkdown,
        idempotencyKey: newIdempotencyKey("doc-create"),
      });
      setSelected(res.document);
      setNewTitle("");
      setTab("editor");
      setNotice(`Created "${res.document.title}".`);
      void loadList();
    } catch (err) {
      setError(extractErrorMessage(err, "Could not create document."));
    } finally {
      setBusy(false);
    }
  }

  async function handleExport(formats: Array<"html" | "pdf" | "docx">) {
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<StudioJobResponse>(
        `/v1/studio/documents/${encodeURIComponent(selected.id)}/export`,
        "POST",
        { formats, idempotencyKey: newIdempotencyKey("doc-export") },
      );
      trackJob(res.job);
      setNotice(`Exporting ${formats.join(", ").toUpperCase()}…`);
    } catch (err) {
      setError(extractErrorMessage(err, "Export failed."));
    } finally {
      setBusy(false);
    }
  }

  async function runPdfTool(op: "thumbnails" | "extract-text" | "split" | "merge" | "ocr") {
    if (!pdfPath.trim()) {
      setError("Enter or browse a workspace PDF path first.");
      return;
    }
    setBusy(true);
    setError(null);
    setDisabledFeature(null);
    try {
      const endpoint = `/v1/studio/documents/${op}`;
      const body =
        op === "merge"
          ? {
              paths: [pdfPath.trim(), mergeSecondPath.trim() || pdfPath.trim()],
              idempotencyKey: newIdempotencyKey(`doc-${op}`),
            }
          : {
              path: pdfPath.trim(),
              width: op === "thumbnails" ? 256 : undefined,
              idempotencyKey: newIdempotencyKey(`doc-${op}`),
            };
      const res = await api<StudioJobResponse>(endpoint, "POST", body);
      trackJob(res.job);
      setNotice(`Started ${op} job.`);
    } catch (err) {
      if (op === "ocr" && isFeatureDisabledError(err)) {
        setDisabledFeature({
          feature: "Document OCR (Tesseract)",
          flag: "DEVSPACE_STUDIO_OCR=1",
          detail: extractErrorMessage(err, ""),
        });
      } else {
        setError(extractErrorMessage(err, `PDF ${op} failed.`));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ds-sp" data-testid="documents-app">
      <header className="ds-sp-topbar">
        <div className="ds-sp-identity">
          <h1 className="ds-sp-title">Documents &amp; PDF</h1>
          <span className="ds-sp-pill">{docs.length} saved</span>
        </div>
        <div className="ds-sp-tabs" role="tablist" aria-label="Documents workspace mode">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "editor"}
            className={"ds-sp-tab" + (tab === "editor" ? " is-active" : "")}
            onClick={() => setTab("editor")}
          >
            Author &amp; Export
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "pdf"}
            className={"ds-sp-tab" + (tab === "pdf" ? " is-active" : "")}
            onClick={() => setTab("pdf")}
          >
            PDF Viewer &amp; Tools
          </button>
        </div>
      </header>

      {error ? (
        <div className="ds-sp-alert is-error" role="alert">
          <span>{error}</span>
          <button type="button" className="ds-sp-btn is-ghost is-sm" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      ) : null}
      {notice ? (
        <div className="ds-sp-alert is-info" role="status">
          <span>{notice}</span>
          <button type="button" className="ds-sp-btn is-ghost is-sm" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      ) : null}
      {disabledFeature ? (
        <StudioDisabledNotice
          feature={disabledFeature.feature}
          flagHint={disabledFeature.flag}
          detail={disabledFeature.detail}
          onDismiss={() => setDisabledFeature(null)}
        />
      ) : null}

      <StudioJobsTray compact
        jobs={jobs}
        busyCancelId={busyCancelId}
        onCancel={cancelJob}
        onOpenOutput={(outputPath, job) => {
          if (job.kind === "docs_export") {
            void openPdfPath(`${outputPath}/document.pdf`);
          } else {
            void loadThumbnailsFromDir(outputPath);
            void loadExtractedText(outputPath);
          }
        }}
      />

      {tab === "editor" ? (
        <div className="ds-sp-split">
          <aside className="ds-sp-rail" aria-label="Documents list">
            <form className="ds-sp-card" onSubmit={handleCreate}>
              <h2 className="ds-sp-card-title">New document</h2>
              <div className="ds-sp-field">
                <label htmlFor="doc-new-title" className="ds-sp-label">
                  Title
                </label>
                <input
                  id="doc-new-title"
                  type="text"
                  className="ds-sp-input"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Q1 Product Brief"
                />
              </div>
              <div className="ds-sp-field">
                <label htmlFor="doc-new-md" className="ds-sp-label">
                  Markdown content
                </label>
                <textarea
                  id="doc-new-md"
                  className="ds-sp-textarea ds-sp-mono"
                  rows={6}
                  value={newMarkdown}
                  onChange={(e) => setNewMarkdown(e.target.value)}
                />
              </div>
              <button type="submit" className="ds-sp-btn is-primary" disabled={busy || !newTitle.trim()}>
                Create document
              </button>
            </form>

            <section className="ds-sp-card">
              <h2 className="ds-sp-card-title">Saved documents</h2>
              {loadingList ? (
                <p className="ds-sp-muted">Loading documents…</p>
              ) : docs.length === 0 ? (
                <p className="ds-sp-muted">No documents yet. Create one above or open any workspace PDF.</p>
              ) : (
                <ul className="ds-sp-list">
                  {docs.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        className={"ds-sp-list-btn" + (selected?.id === item.id ? " is-selected" : "")}
                        onClick={() => void selectDocument(item.id)}
                      >
                        <span className="ds-sp-list-title">{item.title}</span>
                        <span className="ds-sp-list-sub">{fmtShortDate(item.updatedAt)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </aside>

          <main className="ds-sp-main">
            {selected ? (
              <section className="ds-sp-card">
                <div className="ds-sp-card-head">
                  <div>
                    <h2 className="ds-sp-card-title">{selected.title}</h2>
                    <span className="ds-sp-mono ds-sp-muted">{selected.path}</span>
                  </div>
                  <div className="ds-sp-actions">
                    <button
                      type="button"
                      className="ds-sp-btn is-primary"
                      disabled={busy}
                      onClick={() => void handleExport(["html", "pdf", "docx"])}
                    >
                      Export HTML + PDF + DOCX
                    </button>
                    <button
                      type="button"
                      className="ds-sp-btn"
                      disabled={busy}
                      onClick={() => void handleExport(["pdf"])}
                    >
                      Export PDF
                    </button>
                  </div>
                </div>

                <div className="ds-sp-field">
                  <label htmlFor="doc-selected-md" className="ds-sp-label">
                    Document source (Markdown)
                  </label>
                  <textarea
                    id="doc-selected-md"
                    className="ds-sp-textarea ds-sp-mono"
                    rows={10}
                    readOnly
                    value={selected.markdown ?? ""}
                  />
                </div>

                {previewHtmlUrl ? (
                  <div className="ds-sp-preview-box">
                    <div className="ds-sp-card-head">
                      <span className="ds-sp-label">Exported HTML preview (sandboxed)</span>
                      <a className="ds-sp-btn is-ghost is-sm" href={previewHtmlUrl} target="_blank" rel="noreferrer">
                        Open in tab
                      </a>
                    </div>
                    <iframe
                      title="Exported document HTML preview"
                      src={previewHtmlUrl}
                      sandbox=""
                      className="ds-sp-iframe"
                    />
                  </div>
                ) : null}
              </section>
            ) : (
              <div className="ds-sp-empty" data-testid="documents-empty">
                <p>Select a document from the left rail, create a new Markdown brief, or switch to PDF Viewer &amp; Tools to inspect any workspace PDF.</p>
              </div>
            )}
          </main>
        </div>
      ) : (
        <section className="ds-sp-band" data-testid="documents-pdf-panel">
          <div className="ds-sp-card">
            <StudioWorkspaceFilePicker
              api={api}
              value={pdfPath}
              onChange={setPdfPath}
              onOpen={(p) => void openPdfPath(p)}
              extensions={[".pdf", ".docx", ".md", ".html"]}
              label="Workspace PDF path"
              placeholder="/workspaces/studio/documents/.../document.pdf"
              inputId="doc-pdf-path"
              buttonLabel="Open PDF"
              busy={busy}
            />

            <div className="ds-sp-actions ds-sp-mt">
              <button type="button" className="ds-sp-btn is-primary" disabled={busy || !pdfPath} onClick={() => void runPdfTool("thumbnails")}>
                Generate page thumbnails
              </button>
              <button type="button" className="ds-sp-btn" disabled={busy || !pdfPath} onClick={() => void runPdfTool("extract-text")}>
                Extract text
              </button>
              <button type="button" className="ds-sp-btn" disabled={busy || !pdfPath} onClick={() => void runPdfTool("split")}>
                Split pages
              </button>
              <button type="button" className="ds-sp-btn" disabled={busy || !pdfPath} onClick={() => void runPdfTool("merge")}>
                Merge PDF
              </button>
              <button
                type="button"
                className="ds-sp-btn is-ghost"
                disabled={busy || !pdfPath}
                onClick={() => void runPdfTool("ocr")}
                data-testid="doc-ocr-btn"
              >
                Run OCR
              </button>
            </div>

            <div className="ds-sp-field ds-sp-mt">
              <label htmlFor="doc-merge-second" className="ds-sp-label">
                Second PDF path (optional, for Merge PDF — defaults to duplicating current PDF)
              </label>
              <input
                id="doc-merge-second"
                type="text"
                className="ds-sp-input"
                value={mergeSecondPath}
                onChange={(e) => setMergeSecondPath(e.target.value)}
                placeholder="/workspaces/path/to/second.pdf"
              />
            </div>
          </div>

          {thumbnails.length > 0 ? (
            <section className="ds-sp-card" data-testid="doc-thumbnails-grid" aria-label="PDF page thumbnails">
              <h2 className="ds-sp-card-title">Page thumbnails ({thumbnails.length})</h2>
              <div className="ds-sp-thumb-grid">
                {thumbnails.map((thumb) => (
                  <figure key={thumb.page} className="ds-sp-thumb-card">
                    <img src={thumb.url} alt={`Page ${thumb.page} thumbnail`} loading="lazy" />
                    <figcaption>Page {thumb.page}</figcaption>
                  </figure>
                ))}
              </div>
            </section>
          ) : null}

          {extractedText ? (
            <section className="ds-sp-card" data-testid="doc-extracted-text">
              <h2 className="ds-sp-card-title">Extracted text</h2>
              <pre className="ds-sp-pre">{extractedText}</pre>
            </section>
          ) : null}

          {pdfStreamUrl ? (
            <section className="ds-sp-card" data-testid="doc-pdf-viewer">
              <div className="ds-sp-card-head">
                <h2 className="ds-sp-card-title">PDF preview</h2>
                <a className="ds-sp-btn is-ghost is-sm" href={pdfStreamUrl} target="_blank" rel="noreferrer">
                  Download / open PDF
                </a>
              </div>
              <iframe title="PDF document viewer" src={pdfStreamUrl} className="ds-sp-iframe is-tall" />
            </section>
          ) : (
            <div className="ds-sp-empty">
              <p>Open any PDF in your workspace or export a document to view it here and generate page thumbnails.</p>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
