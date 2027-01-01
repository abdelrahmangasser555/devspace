import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type {
  StudioArtifact,
  StudioDiagram,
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

const TEMPLATES: Record<string, string> = {
  flowchart: `flowchart LR
  User([Developer]) --> Box[Dev Box]
  Box --> API[DevSpace API]
  API --> Worker[Studio Worker]
  Worker --> Out[(Workspace Artefacts)]
`,
  sequence: `sequenceDiagram
  participant UI as Dev Box UI
  participant API as Studio API
  participant W as Worker Job
  UI->>API: POST /render
  API-->>UI: 200 job queued
  API->>W: Execute Mermaid CLI
  W-->>API: diagram.svg + diagram.png
`,
  architecture: `graph TD
  subgraph Cluster
    GW[MCP Gateway] --> H1[Documents]
    GW --> H2[Diagrams]
    GW --> H3[Data DuckDB]
    GW --> H4[Images Sharp]
    GW --> H5[Audio FFmpeg]
  end
`,
};

export function DiagramsApp({ data }: { data: DevBoxData }) {
  const api = data.api;
  const apiBase = useStudioApiBase();

  const [diagrams, setDiagrams] = useState<StudioArtifact[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [selected, setSelected] = useState<StudioDiagram | null>(null);
  const [title, setTitle] = useState("System Architecture");
  const [engine, setEngine] = useState<"mermaid" | "d2">("mermaid");
  const [source, setSource] = useState(TEMPLATES.flowchart!);
  const [validation, setValidation] = useState<{ state: "idle" | "checking" | "ok" | "invalid"; error?: string }>({
    state: "idle",
  });
  const [svgUrl, setSvgUrl] = useState<string | null>(null);
  const [pngUrl, setPngUrl] = useState<string | null>(null);
  const [zoom, setZoom] = useState(100);
  const [externalPath, setExternalPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [disabledFeature, setDisabledFeature] = useState<{ feature: string; flag: string; detail?: string } | null>(null);
  const validateTimerRef = useRef<number | null>(null);

  const loadList = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await api<StudioListArtifactsResponse>("/v1/studio/diagrams?limit=24");
      setDiagrams(res.items ?? []);
      setError(null);
    } catch (err) {
      setError(extractErrorMessage(err, "Could not load diagrams."));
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

  // Debounced live validation for Mermaid
  useEffect(() => {
    if (validateTimerRef.current !== null) {
      window.clearTimeout(validateTimerRef.current);
      validateTimerRef.current = null;
    }
    if (!source.trim()) {
      setValidation({ state: "idle" });
      return;
    }
    if (engine === "d2") {
      setValidation({ state: "ok" });
      return;
    }
    setValidation({ state: "checking" });
    validateTimerRef.current = window.setTimeout(() => {
      void api<{ ok: boolean; error?: string }>("/v1/studio/diagrams/validate", "POST", { source, engine })
        .then((res) => {
          if (res.ok) setValidation({ state: "ok" });
          else setValidation({ state: "invalid", error: res.error ?? "Invalid diagram syntax." });
        })
        .catch((err) => {
          setValidation({ state: "invalid", error: extractErrorMessage(err, "Validation failed.") });
        });
    }, 350);
    return () => {
      if (validateTimerRef.current !== null) window.clearTimeout(validateTimerRef.current);
    };
  }, [api, source, engine]);

  const loadOutputPreview = useCallback(
    async (outputDir: string) => {
      const [sUrl, pUrl] = await Promise.all([
        openStreamUrl(`${outputDir}/diagram.svg`),
        openStreamUrl(`${outputDir}/diagram.png`),
      ]);
      if (sUrl) setSvgUrl(sUrl);
      if (pUrl) setPngUrl(pUrl);
    },
    [openStreamUrl],
  );

  const onJobSucceeded = useCallback(
    (job: StudioJob) => {
      if (job.outputPath) {
        void loadOutputPreview(job.outputPath);
        setNotice("Diagram rendered.");
      }
    },
    [loadOutputPreview],
  );

  const { jobs, trackJob, cancelJob, busyCancelId } = useStudioJobsPoller(api, "diagrams", onJobSucceeded);

  const openWorkspaceFile = useCallback(
    async (virtualPath: string) => {
      setExternalPath(virtualPath);
      setError(null);
      if (virtualPath.toLowerCase().endsWith(".svg")) {
        const u = await openStreamUrl(virtualPath);
        if (u) {
          setSvgUrl(u);
          setPngUrl(null);
          setNotice(`Previewing ${virtualPath.split("/").pop()}`);
        } else {
          setError(`Could not open ${virtualPath}`);
        }
      } else {
        try {
          const rel = virtualPath.replace(/^\/workspaces/, "");
          const file = await api<{ content: string }>(`/v1/devbox/fs/file?path=${encodeURIComponent(rel)}`);
          setSource(file.content);
          setEngine(virtualPath.toLowerCase().endsWith(".d2") ? "d2" : "mermaid");
          setTitle(virtualPath.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "Diagram");
          setNotice(`Loaded source from ${virtualPath.split("/").pop()}`);
        } catch (err) {
          setError(extractErrorMessage(err, "Could not read diagram source file."));
        }
      }
    },
    [api, openStreamUrl],
  );

  useEffect(() => {
    return subscribeStudioOpenIntent("diagrams", (p) => {
      void openWorkspaceFile(p);
    });
  }, [openWorkspaceFile]);

  const selectDiagram = useCallback(
    async (id: string) => {
      setBusy(true);
      setError(null);
      try {
        const res = await api<{ diagram: StudioDiagram }>(`/v1/studio/diagrams/${encodeURIComponent(id)}`);
        setSelected(res.diagram);
        setTitle(res.diagram.title);
        setSource(res.diagram.source ?? "");
        setEngine(res.diagram.engine === "d2" ? "d2" : "mermaid");
        setSvgUrl(null);
        setPngUrl(null);
      } catch (err) {
        setError(extractErrorMessage(err, "Could not load diagram."));
      } finally {
        setBusy(false);
      }
    },
    [api],
  );

  async function handleSaveAndRender(e?: FormEvent) {
    e?.preventDefault();
    if (!title.trim() || !source.trim()) return;
    setBusy(true);
    setError(null);
    setDisabledFeature(null);
    try {
      const created = await api<{ diagram: StudioDiagram }>("/v1/studio/diagrams", "POST", {
        title: title.trim(),
        source,
        engine,
        idempotencyKey: newIdempotencyKey("diag-create"),
      });
      setSelected(created.diagram);
      void loadList();
      const jobRes = await api<StudioJobResponse>(
        `/v1/studio/diagrams/${encodeURIComponent(created.diagram.id)}/render`,
        "POST",
        {
          formats: engine === "d2" ? ["svg"] : ["svg", "png"],
          idempotencyKey: newIdempotencyKey("diag-render"),
        },
      );
      trackJob(jobRes.job);
      setNotice("Rendering diagram…");
    } catch (err) {
      if (engine === "d2" && isFeatureDisabledError(err)) {
        setDisabledFeature({
          feature: "D2 diagram engine",
          flag: "d2 binary on PATH",
          detail: extractErrorMessage(err, ""),
        });
      } else {
        setError(extractErrorMessage(err, "Could not save or render diagram."));
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateFrom(kind: "brain" | "project") {
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ diagram: StudioDiagram }>("/v1/studio/diagrams/from-data", "POST", {
        title: kind === "brain" ? "Brain Overview" : "Project Map",
        kind,
      });
      setSelected(res.diagram);
      setTitle(res.diagram.title);
      setSource(res.diagram.source);
      setEngine("mermaid");
      void loadList();
      setNotice(`Generated diagram from ${kind}.`);
    } catch (err) {
      setError(extractErrorMessage(err, "Could not generate diagram from data."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ds-sp" data-testid="diagrams-app">
      <header className="ds-sp-topbar">
        <div className="ds-sp-identity">
          <h1 className="ds-sp-title">Diagrams</h1>
          <span className="ds-sp-pill">{diagrams.length} saved</span>
          <span
            className={
              "ds-sp-badge " +
              (validation.state === "ok"
                ? "is-succeeded"
                : validation.state === "invalid"
                  ? "is-failed"
                  : "is-queued")
            }
            data-testid="diagram-validation-badge"
            role="status"
          >
            {validation.state === "ok"
              ? "Valid syntax"
              : validation.state === "invalid"
                ? "Syntax error"
                : validation.state === "checking"
                  ? "Checking…"
                  : "Ready"}
          </span>
        </div>
        <div className="ds-sp-actions">
          <button type="button" className="ds-sp-btn is-ghost is-sm" disabled={busy} onClick={() => void handleGenerateFrom("brain")}>
            From Brain
          </button>
          <button type="button" className="ds-sp-btn is-ghost is-sm" disabled={busy} onClick={() => void handleGenerateFrom("project")}>
            From Project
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
        onOpenOutput={(outputPath) => void loadOutputPreview(outputPath)}
      />

      <div className="ds-sp-card">
        <StudioWorkspaceFilePicker
          api={api}
          value={externalPath}
          onChange={setExternalPath}
          onOpen={(p) => void openWorkspaceFile(p)}
          extensions={[".mmd", ".mermaid", ".d2", ".svg"]}
          label="Open any workspace .mmd, .d2, or .svg file"
          placeholder="/workspaces/studio/diagrams/.../diagram.svg"
          inputId="diag-open-path"
          buttonLabel="Open file"
          busy={busy}
        />
      </div>

      <div className="ds-sp-split">
        <aside className="ds-sp-rail" aria-label="Saved diagrams">
          <section className="ds-sp-card">
            <h2 className="ds-sp-card-title">Saved diagrams</h2>
            {loadingList ? (
              <p className="ds-sp-muted">Loading…</p>
            ) : diagrams.length === 0 ? (
              <p className="ds-sp-muted">No saved diagrams yet. Edit the source and click Save &amp; Render.</p>
            ) : (
              <ul className="ds-sp-list">
                {diagrams.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={"ds-sp-list-btn" + (selected?.id === item.id ? " is-selected" : "")}
                      onClick={() => void selectDiagram(item.id)}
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
          <div className="ds-sp-two-col">
            <form className="ds-sp-card" onSubmit={handleSaveAndRender}>
              <div className="ds-sp-card-head">
                <h2 className="ds-sp-card-title">Editor</h2>
                <div className="ds-sp-actions">
                  {Object.keys(TEMPLATES).map((k) => (
                    <button
                      key={k}
                      type="button"
                      className="ds-sp-btn is-ghost is-sm"
                      onClick={() => {
                        setEngine("mermaid");
                        setSource(TEMPLATES[k]!);
                      }}
                    >
                      {k}
                    </button>
                  ))}
                </div>
              </div>

              <div className="ds-sp-form-row">
                <div className="ds-sp-field ds-sp-grow">
                  <label htmlFor="diag-title" className="ds-sp-label">
                    Title
                  </label>
                  <input
                    id="diag-title"
                    type="text"
                    className="ds-sp-input"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </div>
                <div className="ds-sp-field">
                  <label htmlFor="diag-engine" className="ds-sp-label">
                    Engine
                  </label>
                  <select
                    id="diag-engine"
                    className="ds-sp-input"
                    value={engine}
                    onChange={(e) => setEngine(e.target.value === "d2" ? "d2" : "mermaid")}
                  >
                    <option value="mermaid">Mermaid</option>
                    <option value="d2">D2 (optional)</option>
                  </select>
                </div>
              </div>

              <div className="ds-sp-field">
                <label htmlFor="diag-source" className="ds-sp-label">
                  Diagram source
                </label>
                <textarea
                  id="diag-source"
                  className="ds-sp-textarea ds-sp-mono"
                  rows={12}
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                  spellCheck={false}
                />
              </div>

              {validation.state === "invalid" && validation.error ? (
                <p className="ds-sp-err" role="alert" data-testid="diagram-validation-error">
                  {validation.error}
                </p>
              ) : null}

              <div className="ds-sp-actions">
                <button
                  type="submit"
                  className="ds-sp-btn is-primary"
                  disabled={busy || !title.trim() || !source.trim() || validation.state === "invalid"}
                  data-testid="diagram-render-btn"
                >
                  Save &amp; Render SVG
                </button>
              </div>
            </form>

            <section className="ds-sp-card" aria-label="Diagram preview" data-testid="diagram-preview-panel">
              <div className="ds-sp-card-head">
                <h2 className="ds-sp-card-title">SVG Preview</h2>
                <div className="ds-sp-actions">
                  <button
                    type="button"
                    className="ds-sp-btn is-ghost is-sm"
                    onClick={() => setZoom((z) => Math.max(50, z - 25))}
                    aria-label="Zoom out"
                  >
                    −
                  </button>
                  <span className="ds-sp-mono">{zoom}%</span>
                  <button
                    type="button"
                    className="ds-sp-btn is-ghost is-sm"
                    onClick={() => setZoom((z) => Math.min(200, z + 25))}
                    aria-label="Zoom in"
                  >
                    +
                  </button>
                  {svgUrl ? (
                    <a className="ds-sp-btn is-sm" href={svgUrl} target="_blank" rel="noreferrer">
                      SVG
                    </a>
                  ) : null}
                  {pngUrl ? (
                    <a className="ds-sp-btn is-sm" href={pngUrl} target="_blank" rel="noreferrer">
                      PNG
                    </a>
                  ) : null}
                </div>
              </div>

              {svgUrl ? (
                <div className="ds-sp-svg-stage" data-testid="diagram-svg-stage">
                  <img
                    src={svgUrl}
                    alt={`Rendered diagram: ${title}`}
                    style={{ width: `${zoom}%`, maxWidth: "none" }}
                  />
                </div>
              ) : (
                <div className="ds-sp-empty">
                  <p>Click <strong>Save &amp; Render SVG</strong> to render your diagram, or open any workspace <code>.svg</code> file above.</p>
                </div>
              )}
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
