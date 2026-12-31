import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type {
  StudioArtifact,
  StudioFileMeta,
  StudioJobResponse,
  StudioListArtifactsResponse,
  StudioProbe,
  StudioStreamTicket,
  StudioVideoProject,
} from "@devspace/contracts";
import { IconButton, RefreshIcon, Segmented, VideoLogo } from "@devspace/ui";
import { subscribeStudioOpenIntent, toStudioWorkspacePath } from "./studio-bridge.js";
import {
  StudioJobsTray,
  extractErrorMessage,
  fmtBytes,
  fmtDurationMs,
  fmtShortDate,
  isRevisionConflictError,
  newIdempotencyKey,
  resolveStudioUrl,
  useStudioApiBase,
  useStudioJobsPoller,
  type StudioApi,
} from "./studio-shared.js";
import "./studio-apps.css";

type TimelineClip = {
  id: string;
  src: string;
  inMs: number;
  outMs: number;
  fit: "contain" | "cover" | "stretch";
  speed: number;
  volume: number;
  transition?: { type: "fade" | "none"; durationMs: number };
};
type TimelineAudio = { id: string; src: string; startMs: number; gainDb: number; fadeInMs: number; fadeOutMs: number };
type TimelineOverlay = { id: string; type: "title" | "image"; text?: string; src?: string; startMs: number; endMs: number; position: "center" | "top" | "bottom" };
type TimelineCaption = { lang: string; src: string; burnIn: boolean };
type VideoTimeline = {
  schemaVersion: 1;
  width: number;
  height: number;
  fps: number;
  video: TimelineClip[];
  audio: TimelineAudio[];
  overlays: TimelineOverlay[];
  captions: TimelineCaption[];
};

type VideoTab = "projects" | "studio" | "open";

export function VideoApp({ data }: { data: { api: StudioApi; userName: string } }) {
  const api = data.api;
  const apiBase = useStudioApiBase();
  const [tab, setTab] = useState<VideoTab>("projects");
  const [projects, setProjects] = useState<StudioArtifact[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Selected project state
  const [active, setActive] = useState<StudioVideoProject | null>(null);
  const [revisions, setRevisions] = useState<number[]>([]);
  const [renderFormat, setRenderFormat] = useState<"mp4" | "webm" | "gif">("mp4");
  const [busyAction, setBusyAction] = useState(false);

  // New project form
  const [newTitle, setNewTitle] = useState("");
  const [newAspect, setNewAspect] = useState<"16:9" | "9:16" | "1:1">("16:9");

  // Quick overlay form
  const [overlayText, setOverlayText] = useState("");
  const [overlayPos, setOverlayPos] = useState<"top" | "center" | "bottom">("bottom");

  // Stream & probe state (used for both rendered project clips and external files)
  const [mediaPath, setMediaPath] = useState("");
  const [externalInput, setExternalInput] = useState("");
  const [ticket, setTicket] = useState<StudioStreamTicket | null>(null);
  const [fileMeta, setFileMeta] = useState<StudioFileMeta | null>(null);
  const [probe, setProbe] = useState<StudioProbe | null>(null);
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const openMediaFile = useCallback(
    async (rawPath: string) => {
      const virtualPath = toStudioWorkspacePath(rawPath);
      setMediaPath(virtualPath);
      setExternalInput(virtualPath);
      setLoadingMedia(true);
      setError(null);
      try {
        const [metaRes, ticketRes, probeRes] = await Promise.allSettled([
          api<StudioFileMeta>(`/v1/studio/file-meta?path=${encodeURIComponent(virtualPath)}`),
          api<StudioStreamTicket>("/v1/studio/stream-ticket", "POST", { path: virtualPath }),
          api<{ probe: StudioProbe } | StudioJobResponse>(`/v1/studio/probe?path=${encodeURIComponent(virtualPath)}`),
        ]);
        if (ticketRes.status === "rejected") {
          throw ticketRes.reason;
        }
        setTicket(ticketRes.value);
        setFileMeta(metaRes.status === "fulfilled" ? metaRes.value : null);
        if (probeRes.status === "fulfilled" && "probe" in probeRes.value) {
          setProbe(probeRes.value.probe);
        } else {
          setProbe(null);
        }
        setCurrentTimeSec(0);
        setDurationSec(0);
      } catch (err) {
        setTicket(null);
        setProbe(null);
        setError(extractErrorMessage(err, "Could not open media file."));
      } finally {
        setLoadingMedia(false);
      }
    },
    [api],
  );

  const jobsState = useStudioJobsPoller(api, "video", (job) => {
    if (job.outputPath) {
      setNotice(`Render finished: ${job.outputPath.split("/").pop()}`);
      void openMediaFile(job.outputPath);
    }
  });

  const loadProjects = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<StudioListArtifactsResponse>("/v1/studio/video?limit=50");
      setProjects(res.items ?? []);
      setError(null);
    } catch (err) {
      setError(extractErrorMessage(err, "Could not load video projects."));
    } finally {
      setLoading(false);
    }
  }, [api]);

  const loadRevisions = useCallback(
    async (id: string) => {
      try {
        const res = await api<{ currentRevision: number; revisions: number[] }>(
          `/v1/studio/video/${encodeURIComponent(id)}/revisions`,
        );
        setRevisions(res.revisions ?? []);
      } catch {
        setRevisions([]);
      }
    },
    [api],
  );

  const selectProject = useCallback(
    async (id: string) => {
      setBusyAction(true);
      setError(null);
      try {
        const res = await api<{ project: StudioVideoProject }>(`/v1/studio/video/${encodeURIComponent(id)}`);
        setActive(res.project);
        setTab("studio");
        void loadRevisions(id);
        const tl = res.project.timeline as VideoTimeline | undefined;
        const firstClip = tl?.video?.[0];
        if (firstClip?.src) {
          const clipVirtual = firstClip.src.startsWith("/workspaces/")
            ? firstClip.src
            : `${res.project.path}/${firstClip.src}`;
          void openMediaFile(clipVirtual);
        }
      } catch (err) {
        setError(extractErrorMessage(err, "Could not load video project."));
      } finally {
        setBusyAction(false);
      }
    },
    [api, loadRevisions, openMediaFile],
  );

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    return subscribeStudioOpenIntent("video", (filePath) => {
      setTab("open");
      void openMediaFile(filePath);
    });
  }, [openMediaFile]);

  async function onCreateProject(e: FormEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    setBusyAction(true);
    setError(null);
    try {
      const res = await api<{ project: StudioVideoProject }>("/v1/studio/video", "POST", {
        title,
        aspect: newAspect,
        idempotencyKey: newIdempotencyKey("vid-create"),
      });
      setNewTitle("");
      setActive(res.project);
      setTab("studio");
      setNotice(`Created video project "${res.project.title}".`);
      void loadProjects();
      void loadRevisions(res.project.id);
      const tl = res.project.timeline as VideoTimeline | undefined;
      if (tl?.video?.[0]?.src) {
        const clipPath = tl.video[0].src.startsWith("/workspaces/")
          ? tl.video[0].src
          : `${res.project.path}/${tl.video[0].src}`;
        void openMediaFile(clipPath);
      }
    } catch (err) {
      setError(extractErrorMessage(err, "Could not create video project."));
    } finally {
      setBusyAction(false);
    }
  }

  async function onAddOverlay(e: FormEvent) {
    e.preventDefault();
    if (!active || !overlayText.trim()) return;
    setBusyAction(true);
    setError(null);
    try {
      const res = await api<{ project: StudioVideoProject }>(
        `/v1/studio/video/${encodeURIComponent(active.id)}`,
        "PATCH",
        {
          expectedRevision: active.revision,
          operations: [
            {
              op: "add_overlay",
              overlay: {
                id: `ov_${Date.now().toString(36)}`,
                type: "title",
                text: overlayText.trim(),
                startMs: 0,
                endMs: 2500,
                position: overlayPos,
              },
            },
          ],
        },
      );
      setActive(res.project);
      setOverlayText("");
      setNotice(`Added title overlay (rev ${res.project.revision}).`);
      void loadRevisions(res.project.id);
    } catch (err) {
      const msg = extractErrorMessage(err, "Could not update timeline.");
      setError(isRevisionConflictError(msg) ? "Timeline changed elsewhere (409 conflict). Reloaded latest revision." : msg);
      if (isRevisionConflictError(msg)) void selectProject(active.id);
    } finally {
      setBusyAction(false);
    }
  }

  async function onRestoreRevision(rev: number) {
    if (!active) return;
    setBusyAction(true);
    setError(null);
    try {
      const res = await api<{ project: StudioVideoProject }>(
        `/v1/studio/video/${encodeURIComponent(active.id)}/restore`,
        "POST",
        { revision: rev, expectedRevision: active.revision },
      );
      setActive(res.project);
      setNotice(`Restored revision ${rev} as revision ${res.project.revision}.`);
      void loadRevisions(res.project.id);
    } catch (err) {
      setError(extractErrorMessage(err, `Could not restore revision ${rev}.`));
    } finally {
      setBusyAction(false);
    }
  }

  async function onTriggerRender(preview = false) {
    if (!active) return;
    setBusyAction(true);
    setError(null);
    try {
      const endpoint = preview
        ? `/v1/studio/video/${encodeURIComponent(active.id)}/preview`
        : `/v1/studio/video/${encodeURIComponent(active.id)}/render`;
      const res = await api<StudioJobResponse>(endpoint, "POST", {
        format: preview ? "mp4" : renderFormat,
        idempotencyKey: newIdempotencyKey(preview ? "vid-prev" : "vid-rend"),
      });
      jobsState.trackJob(res.job);
      setNotice(preview ? "Preview render queued." : `Render (${renderFormat.toUpperCase()}) queued.`);
    } catch (err) {
      setError(extractErrorMessage(err, "Could not start render job."));
    } finally {
      setBusyAction(false);
    }
  }

  function seekTo(sec: number) {
    const el = videoRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(durationSec || probe?.durationSec || 60, sec));
    el.currentTime = clamped;
    setCurrentTimeSec(clamped);
  }

  const timeline = (active?.timeline as VideoTimeline | undefined) ?? null;
  const streamUrl = ticket ? resolveStudioUrl(apiBase, ticket.url) : null;

  return (
    <div className="ds-sp" data-testid="video-app">
      <header className="ds-sp-topbar">
        <div className="ds-sp-identity">
          <VideoLogo size={24} />
          <h2 className="ds-sp-title">Video Studio</h2>
          <span className="ds-sp-pill">Range streaming · FFmpeg</span>
        </div>
        <div className="ds-sp-actions">
          <IconButton label="Refresh video projects" onClick={() => void loadProjects()}>
            <RefreshIcon size={16} />
          </IconButton>
        </div>
      </header>

      <nav className="ds-sp-nav" aria-label="Video studio sections">
        <Segmented
          label="Video views"
          value={tab}
          onChange={(v) => setTab(v as VideoTab)}
          options={[
            { value: "projects", label: `Projects (${projects.length})` },
            { value: "studio", label: active ? `Studio · ${active.title}` : "Player & Timeline" },
            { value: "open", label: "Open File" },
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
        onOpenOutput={(outputPath) => {
          setTab("studio");
          void openMediaFile(outputPath);
        }}
      />

      {tab === "projects" ? (
        <>
          <section className="ds-sp-band" aria-label="Create video project">
            <div className="ds-sp-band-head">
              <h3 className="ds-sp-band-title">New video project</h3>
              <span className="ds-sp-mono">Seeds starter clips automatically</span>
            </div>
            <form className="ds-sp-form-row" onSubmit={(e) => void onCreateProject(e)}>
              <div className="ds-sp-field">
                <label className="ds-sp-label" htmlFor="vid-new-title">Project title</label>
                <input
                  id="vid-new-title"
                  className="ds-sp-input"
                  placeholder="Product demo reel"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                />
              </div>
              <div className="ds-sp-field">
                <label className="ds-sp-label" htmlFor="vid-new-aspect">Aspect ratio</label>
                <select
                  id="vid-new-aspect"
                  className="ds-sp-select"
                  value={newAspect}
                  onChange={(e) => setNewAspect(e.target.value as "16:9" | "9:16" | "1:1")}
                >
                  <option value="16:9">16:9 Widescreen (1920×1080)</option>
                  <option value="9:16">9:16 Vertical (1080×1920)</option>
                  <option value="1:1">1:1 Square (1080×1080)</option>
                </select>
              </div>
              <button type="submit" className="ds-sp-btn is-primary" disabled={busyAction || !newTitle.trim()}>
                {busyAction ? "Creating…" : "Create project"}
              </button>
            </form>
          </section>

          <section className="ds-sp-band" aria-label="Video projects list">
            <div className="ds-sp-band-head">
              <h3 className="ds-sp-band-title">Your projects</h3>
              <span className="ds-sp-mono">{projects.length} total</span>
            </div>
            {loading ? (
              <p className="ds-sp-muted">Loading video projects…</p>
            ) : projects.length === 0 ? (
              <div className="ds-sp-empty">
                <strong>No video projects yet.</strong>
                <span>Create a project above, or open any MP4 / WebM / MOV file from Explorer or the Open File tab.</span>
              </div>
            ) : (
              <ul className="ds-sp-list" data-testid="video-projects-list">
                {projects.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className={"ds-sp-list-row" + (active?.id === p.id ? " is-active" : "")}
                      onClick={() => void selectProject(p.id)}
                    >
                      <span className="ds-sp-list-main">
                        <span className="ds-sp-list-name">{p.title}</span>
                        <span className="ds-sp-mono">{p.path}</span>
                      </span>
                      <span className="ds-sp-actions">
                        <span className="ds-sp-badge">rev {p.revision}</span>
                        <span className="ds-sp-mono">{fmtShortDate(p.updatedAt)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : null}

      {tab === "open" ? (
        <section className="ds-sp-band" aria-label="Open external media file">
          <div className="ds-sp-band-head">
            <h3 className="ds-sp-band-title">Open any workspace video or audio</h3>
            <span className="ds-sp-mono">Plays directly via Range stream ticket — no render job</span>
          </div>
          <form
            className="ds-sp-form-row"
            onSubmit={(e) => {
              e.preventDefault();
              if (externalInput.trim()) void openMediaFile(externalInput.trim());
            }}
          >
            <div className="ds-sp-field">
              <label className="ds-sp-label" htmlFor="vid-ext-path">Workspace file path</label>
              <input
                id="vid-ext-path"
                className="ds-sp-input is-mono"
                placeholder="/workspaces/demo/sample.mp4"
                value={externalInput}
                onChange={(e) => setExternalInput(e.target.value)}
              />
            </div>
            <button type="submit" className="ds-sp-btn is-primary" disabled={loadingMedia || !externalInput.trim()}>
              {loadingMedia ? "Opening…" : "Open media"}
            </button>
          </form>
        </section>
      ) : null}

      {(tab === "studio" || tab === "open") ? (
        <>
          <section className="ds-sp-band" aria-label="Video player">
            <div className="ds-sp-band-head">
              <h3 className="ds-sp-band-title">
                {active && tab === "studio" ? `Player · ${active.title} (rev ${active.revision})` : "Media Player"}
              </h3>
              {mediaPath ? <span className="ds-sp-mono">{mediaPath}</span> : null}
            </div>

            {loadingMedia ? (
              <p className="ds-sp-muted">Requesting stream ticket and probing file…</p>
            ) : streamUrl ? (
              <>
                <div className="ds-video-stage">
                  <video
                    ref={videoRef}
                    key={streamUrl}
                    className="ds-video-el"
                    src={streamUrl}
                    controls
                    preload="metadata"
                    data-testid="studio-video-player"
                    onLoadedMetadata={(e) => setDurationSec(e.currentTarget.duration || 0)}
                    onTimeUpdate={(e) => setCurrentTimeSec(e.currentTarget.currentTime || 0)}
                  />
                </div>
                <div className="ds-video-meta-bar">
                  <div className="ds-sp-actions">
                    <button type="button" className="ds-sp-btn is-sm" onClick={() => seekTo(0)}>Start</button>
                    <button type="button" className="ds-sp-btn is-sm" onClick={() => seekTo(currentTimeSec + 1)}>+1s seek</button>
                    <span className="ds-sp-mono" data-testid="video-timecode">
                      {currentTimeSec.toFixed(1)}s / {(durationSec || probe?.durationSec || 0).toFixed(1)}s
                    </span>
                  </div>
                  <div className="ds-sp-actions">
                    {ticket ? <span className="ds-sp-badge">{ticket.mime}</span> : null}
                    {ticket ? <span className="ds-sp-mono">{fmtBytes(ticket.size)}</span> : null}
                    {fileMeta ? <span className="ds-sp-badge">{fileMeta.kind}</span> : null}
                  </div>
                </div>
              </>
            ) : (
              <div className="ds-sp-empty">
                <strong>No media loaded.</strong>
                <span>Select a project clip, render a video, or open an MP4/WebM/MOV file.</span>
              </div>
            )}

            {probe ? (
              <div className="ds-sp-kpis" data-testid="video-probe-info">
                <div className="ds-sp-kpi">
                  <span className="ds-sp-kpi-label">Resolution</span>
                  <span className="ds-sp-kpi-value">{probe.width}×{probe.height}</span>
                </div>
                <div className="ds-sp-kpi">
                  <span className="ds-sp-kpi-label">Duration</span>
                  <span className="ds-sp-kpi-value">{probe.durationSec.toFixed(2)} s</span>
                </div>
                <div className="ds-sp-kpi">
                  <span className="ds-sp-kpi-label">Codecs</span>
                  <span className="ds-sp-kpi-value">{probe.videoCodec ?? "—"} / {probe.audioCodec ?? "none"}</span>
                </div>
                <div className="ds-sp-kpi">
                  <span className="ds-sp-kpi-label">Format & Captions</span>
                  <span className="ds-sp-kpi-value" title={probe.format}>{(probe.format.includes("mp4") ? "MP4" : probe.format.split(",")[0]?.toUpperCase() || "MEDIA")} · {probe.captionStreams} cc</span>
                </div>
              </div>
            ) : null}
          </section>

          {tab === "studio" && active && timeline ? (
            <>
              <section className="ds-sp-band" aria-label="Render controls">
                <div className="ds-sp-band-head">
                  <h3 className="ds-sp-band-title">Render & Export</h3>
                  <span className="ds-sp-mono">
                    {timeline.width}×{timeline.height} · {timeline.fps} fps
                  </span>
                </div>
                <div className="ds-sp-actions">
                  <label className="ds-sp-label" htmlFor="vid-render-fmt">Format</label>
                  <select
                    id="vid-render-fmt"
                    className="ds-sp-select"
                    style={{ width: "auto" }}
                    value={renderFormat}
                    onChange={(e) => setRenderFormat(e.target.value as "mp4" | "webm" | "gif")}
                  >
                    <option value="mp4">MP4 (H.264 + AAC)</option>
                    <option value="webm">WebM (VP9)</option>
                    <option value="gif">GIF preview</option>
                  </select>
                  <button
                    type="button"
                    className="ds-sp-btn is-primary"
                    disabled={busyAction}
                    onClick={() => void onTriggerRender(false)}
                  >
                    Render {renderFormat.toUpperCase()}
                  </button>
                  <button
                    type="button"
                    className="ds-sp-btn"
                    disabled={busyAction}
                    onClick={() => void onTriggerRender(true)}
                  >
                    Quick preview
                  </button>
                </div>
              </section>

              <section className="ds-sp-band" aria-label="Timeline tracks">
                <div className="ds-sp-band-head">
                  <h3 className="ds-sp-band-title">Timeline</h3>
                  <span className="ds-sp-mono">
                    {timeline.video.length} clips · {timeline.overlays.length} overlays · {timeline.audio.length} audio · {timeline.captions.length} captions
                  </span>
                </div>
                <div className="ds-sp-scroll" tabIndex={0}>
                  <div className="ds-timeline" data-testid="video-timeline">
                    <div className="ds-timeline-track">
                      <span className="ds-timeline-track-label">VIDEO ({timeline.video.length})</span>
                      <div className="ds-timeline-lane">
                        {timeline.video.length === 0 ? (
                          <span className="ds-sp-mono">No video clips</span>
                        ) : (
                          timeline.video.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              className="ds-timeline-clip"
                              onClick={() => {
                                const clipPath = c.src.startsWith("/workspaces/")
                                  ? c.src
                                  : `${active.path}/${c.src}`;
                                void openMediaFile(clipPath);
                              }}
                              title={`Preview ${c.src}`}
                            >
                              <strong>{c.id}</strong>
                              <span className="ds-sp-mono">
                                {fmtDurationMs(c.inMs)}–{fmtDurationMs(c.outMs)} · {c.speed}×
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    </div>

                    <div className="ds-timeline-track">
                      <span className="ds-timeline-track-label">OVERLAY ({timeline.overlays.length})</span>
                      <div className="ds-timeline-lane">
                        {timeline.overlays.length === 0 ? (
                          <span className="ds-sp-mono">No overlays</span>
                        ) : (
                          timeline.overlays.map((o) => (
                            <div key={o.id} className="ds-timeline-clip">
                              <strong>{o.type === "title" ? o.text || "Title" : o.src || "Image"}</strong>
                              <span className="ds-sp-mono">
                                {fmtDurationMs(o.startMs)}–{fmtDurationMs(o.endMs)} · {o.position}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    <div className="ds-timeline-track">
                      <span className="ds-timeline-track-label">AUDIO ({timeline.audio.length})</span>
                      <div className="ds-timeline-lane">
                        {timeline.audio.length === 0 ? (
                          <span className="ds-sp-mono">Using clip audio</span>
                        ) : (
                          timeline.audio.map((a) => (
                            <div key={a.id} className="ds-timeline-clip">
                              <strong>{a.id}</strong>
                              <span className="ds-sp-mono">
                                @{fmtDurationMs(a.startMs)} · {a.gainDb} dB
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    <div className="ds-timeline-track">
                      <span className="ds-timeline-track-label">CAPTIONS ({timeline.captions.length})</span>
                      <div className="ds-timeline-lane">
                        {timeline.captions.length === 0 ? (
                          <span className="ds-sp-mono">No caption tracks</span>
                        ) : (
                          timeline.captions.map((cc) => (
                            <div key={cc.lang + cc.src} className="ds-timeline-clip">
                              <strong>{cc.lang.toUpperCase()}</strong>
                              <span className="ds-sp-mono">{cc.burnIn ? "Burn-in" : "Sidecar"}</span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <form className="ds-sp-form-row" onSubmit={(e) => void onAddOverlay(e)}>
                  <div className="ds-sp-field">
                    <label className="ds-sp-label" htmlFor="vid-ov-text">Add title overlay</label>
                    <input
                      id="vid-ov-text"
                      className="ds-sp-input"
                      placeholder="Chapter 1 — Overview"
                      value={overlayText}
                      onChange={(e) => setOverlayText(e.target.value)}
                    />
                  </div>
                  <div className="ds-sp-field">
                    <label className="ds-sp-label" htmlFor="vid-ov-pos">Position</label>
                    <select
                      id="vid-ov-pos"
                      className="ds-sp-select"
                      value={overlayPos}
                      onChange={(e) => setOverlayPos(e.target.value as "top" | "center" | "bottom")}
                    >
                      <option value="bottom">Bottom</option>
                      <option value="center">Centre</option>
                      <option value="top">Top</option>
                    </select>
                  </div>
                  <button type="submit" className="ds-sp-btn" disabled={busyAction || !overlayText.trim()}>
                    Add overlay
                  </button>
                </form>
              </section>

              <section className="ds-sp-band" aria-label="Revision history">
                <div className="ds-sp-band-head">
                  <h3 className="ds-sp-band-title">Revisions</h3>
                  <span className="ds-sp-mono">Current: rev {active.revision}</span>
                </div>
                {revisions.length === 0 ? (
                  <p className="ds-sp-muted">Edit the timeline to create restore points (last 5 revisions kept).</p>
                ) : (
                  <div className="ds-sp-actions" data-testid="video-revisions">
                    {revisions.map((rev) => (
                      <button
                        key={rev}
                        type="button"
                        className="ds-sp-btn is-sm"
                        disabled={busyAction}
                        onClick={() => void onRestoreRevision(rev)}
                      >
                        Restore rev {rev}
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
