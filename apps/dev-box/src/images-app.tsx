import { useCallback, useEffect, useState } from "react";
import type {
  StudioImageInfo,
  StudioJob,
  StudioJobResponse,
  StudioStreamTicket,
} from "@devspace/contracts";
import type { DevBoxData } from "./desktop-apps.js";
import { subscribeStudioOpenIntent } from "./studio-bridge.js";
import {
  StudioDisabledNotice,
  StudioJobsTray,
  StudioWorkspaceFilePicker,
  extractErrorMessage,
  fmtBytes,
  isFeatureDisabledError,
  newIdempotencyKey,
  resolveStudioUrl,
  useStudioApiBase,
  useStudioJobsPoller,
} from "./studio-shared.js";
import "./studio-apps.css";

export function ImagesApp({ data }: { data: DevBoxData }) {
  const api = data.api;
  const apiBase = useStudioApiBase();

  const [filePath, setFilePath] = useState("");
  const [info, setInfo] = useState<StudioImageInfo | null>(null);
  const [beforeUrl, setBeforeUrl] = useState<string | null>(null);
  const [afterPath, setAfterPath] = useState<string | null>(null);
  const [afterUrl, setAfterUrl] = useState<string | null>(null);
  const [afterInfo, setAfterInfo] = useState<StudioImageInfo | null>(null);
  const [compareMode, setCompareMode] = useState<"side" | "slider">("side");
  const [splitPct, setSplitPct] = useState(50);

  // Transform params
  const [width, setWidth] = useState("");
  const [height, setHeight] = useState("");
  const [format, setFormat] = useState<"png" | "jpeg" | "webp" | "avif">("webp");
  const [quality, setQuality] = useState(85);
  const [watermark, setWatermark] = useState("");
  const [stripMeta, setStripMeta] = useState(true);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [disabledFeature, setDisabledFeature] = useState<{ feature: string; flag: string; detail?: string } | null>(null);

  const openImage = useCallback(
    async (virtualPath: string) => {
      setFilePath(virtualPath);
      setBusy(true);
      setError(null);
      setAfterPath(null);
      setAfterUrl(null);
      setAfterInfo(null);
      try {
        const [imgInfo, ticket] = await Promise.all([
          api<StudioImageInfo>(`/v1/studio/images/info?path=${encodeURIComponent(virtualPath)}`),
          api<StudioStreamTicket>("/v1/studio/stream-ticket", "POST", { path: virtualPath }),
        ]);
        setInfo(imgInfo);
        setBeforeUrl(resolveStudioUrl(apiBase, ticket.url));
        setNotice(`Loaded ${virtualPath.split("/").pop()} (${imgInfo.width}×${imgInfo.height})`);
      } catch (err) {
        setInfo(null);
        setBeforeUrl(null);
        setError(extractErrorMessage(err, "Could not inspect image."));
      } finally {
        setBusy(false);
      }
    },
    [api, apiBase],
  );

  const loadAfterFromDir = useCallback(
    async (outputDir: string) => {
      const candidates = ["out.webp", "out.png", "out.jpg", "out.avif", "stripped.png", "cutout.png"];
      for (const name of candidates) {
        const candidatePath = `${outputDir}/${name}`;
        try {
          const [imgInfo, ticket] = await Promise.all([
            api<StudioImageInfo>(`/v1/studio/images/info?path=${encodeURIComponent(candidatePath)}`),
            api<StudioStreamTicket>("/v1/studio/stream-ticket", "POST", { path: candidatePath }),
          ]);
          setAfterPath(candidatePath);
          setAfterUrl(resolveStudioUrl(apiBase, ticket.url));
          setAfterInfo(imgInfo);
          setNotice(`Transformed image ready (${imgInfo.width}×${imgInfo.height}, ${fmtBytes(imgInfo.size)}).`);
          return;
        } catch {
          // try next candidate
        }
      }
    },
    [api, apiBase],
  );

  const onJobSucceeded = useCallback(
    (job: StudioJob) => {
      if (job.outputPath) void loadAfterFromDir(job.outputPath);
    },
    [loadAfterFromDir],
  );

  const { jobs, trackJob, cancelJob, busyCancelId } = useStudioJobsPoller(api, "images", onJobSucceeded);

  useEffect(() => {
    return subscribeStudioOpenIntent("images", (p) => {
      void openImage(p);
    });
  }, [openImage]);

  async function handleTransform() {
    if (!filePath.trim()) return;
    setBusy(true);
    setError(null);
    setDisabledFeature(null);
    try {
      const res = await api<StudioJobResponse>("/v1/studio/images/transform", "POST", {
        path: filePath.trim(),
        width: width ? Number(width) : undefined,
        height: height ? Number(height) : undefined,
        format,
        quality,
        watermark: watermark.trim() || undefined,
        stripMeta,
        idempotencyKey: newIdempotencyKey("img-transform"),
      });
      trackJob(res.job);
      setNotice("Transforming image…");
    } catch (err) {
      setError(extractErrorMessage(err, "Image transform failed."));
    } finally {
      setBusy(false);
    }
  }

  async function handleStripMeta() {
    if (!filePath.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<StudioJobResponse>("/v1/studio/images/strip-meta", "POST", {
        path: filePath.trim(),
        idempotencyKey: newIdempotencyKey("img-strip"),
      });
      trackJob(res.job);
      setNotice("Stripping EXIF metadata…");
    } catch (err) {
      setError(extractErrorMessage(err, "Could not strip metadata."));
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveBg() {
    if (!filePath.trim()) return;
    setBusy(true);
    setError(null);
    setDisabledFeature(null);
    try {
      const res = await api<StudioJobResponse>("/v1/studio/images/remove-bg", "POST", {
        path: filePath.trim(),
        idempotencyKey: newIdempotencyKey("img-rembg"),
      });
      trackJob(res.job);
      setNotice("Removing background…");
    } catch (err) {
      if (isFeatureDisabledError(err)) {
        setDisabledFeature({
          feature: "Background removal (rembg)",
          flag: "DEVSPACE_STUDIO_BG_REMOVE=1",
          detail: extractErrorMessage(err, ""),
        });
      } else {
        setError(extractErrorMessage(err, "Background removal failed."));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ds-sp" data-testid="images-app">
      <header className="ds-sp-topbar">
        <div className="ds-sp-identity">
          <h1 className="ds-sp-title">Images</h1>
          <span className="ds-sp-pill">Sharp · Before / After</span>
        </div>
        {afterUrl ? (
          <div className="ds-sp-tabs" role="tablist" aria-label="Comparison mode">
            <button
              type="button"
              role="tab"
              aria-selected={compareMode === "side"}
              className={"ds-sp-tab" + (compareMode === "side" ? " is-active" : "")}
              onClick={() => setCompareMode("side")}
            >
              Side by side
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={compareMode === "slider"}
              className={"ds-sp-tab" + (compareMode === "slider" ? " is-active" : "")}
              onClick={() => setCompareMode("slider")}
            >
              Split slider
            </button>
          </div>
        ) : null}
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
        onOpenOutput={(outputPath) => void loadAfterFromDir(outputPath)}
      />

      <section className="ds-sp-card">
        <StudioWorkspaceFilePicker
          api={api}
          value={filePath}
          onChange={setFilePath}
          onOpen={(p) => void openImage(p)}
          extensions={[".png", ".jpg", ".jpeg", ".webp", ".avif", ".gif"]}
          label="Workspace image path"
          placeholder="/workspaces/assets/hero.png"
          inputId="img-file-path"
          buttonLabel="Inspect"
          busy={busy}
        />

        {info ? (
          <div className="ds-sp-metrics-strip ds-sp-mt" data-testid="images-info-strip">
            <span className="ds-sp-pill">{info.width} × {info.height} px</span>
            <span className="ds-sp-pill">{info.format.toUpperCase()}</span>
            <span className="ds-sp-pill">{fmtBytes(info.size)}</span>
            <span className="ds-sp-pill">{info.megapixels.toFixed(2)} MP</span>
            <span className="ds-sp-pill">{info.hasExif ? "EXIF present" : "No EXIF"}</span>
          </div>
        ) : null}

        <div className="ds-sp-form-row ds-sp-mt">
          <div className="ds-sp-field">
            <label htmlFor="img-width" className="ds-sp-label">Width (px)</label>
            <input
              id="img-width"
              type="number"
              min={1}
              max={8192}
              className="ds-sp-input"
              value={width}
              onChange={(e) => setWidth(e.target.value)}
              placeholder={info ? String(info.width) : "Auto"}
            />
          </div>
          <div className="ds-sp-field">
            <label htmlFor="img-height" className="ds-sp-label">Height (px)</label>
            <input
              id="img-height"
              type="number"
              min={1}
              max={8192}
              className="ds-sp-input"
              value={height}
              onChange={(e) => setHeight(e.target.value)}
              placeholder={info ? String(info.height) : "Auto"}
            />
          </div>
          <div className="ds-sp-field">
            <label htmlFor="img-format" className="ds-sp-label">Format</label>
            <select
              id="img-format"
              className="ds-sp-input"
              value={format}
              onChange={(e) => setFormat(e.target.value as "png" | "jpeg" | "webp" | "avif")}
            >
              <option value="webp">WebP</option>
              <option value="png">PNG</option>
              <option value="jpeg">JPEG</option>
              <option value="avif">AVIF</option>
            </select>
          </div>
          <div className="ds-sp-field">
            <label htmlFor="img-quality" className="ds-sp-label">Quality ({quality})</label>
            <input
              id="img-quality"
              type="range"
              min={10}
              max={100}
              value={quality}
              onChange={(e) => setQuality(Number(e.target.value))}
            />
          </div>
          <div className="ds-sp-field ds-sp-grow">
            <label htmlFor="img-watermark" className="ds-sp-label">Watermark (optional)</label>
            <input
              id="img-watermark"
              type="text"
              className="ds-sp-input"
              value={watermark}
              onChange={(e) => setWatermark(e.target.value)}
              placeholder="e.g. DevSpace Draft"
            />
          </div>
        </div>

        <div className="ds-sp-actions ds-sp-mt">
          <label className="ds-sp-check">
            <input type="checkbox" checked={stripMeta} onChange={(e) => setStripMeta(e.target.checked)} />
            <span>Strip EXIF metadata</span>
          </label>
          <button
            type="button"
            className="ds-sp-btn is-primary"
            disabled={busy || !filePath.trim()}
            onClick={() => void handleTransform()}
            data-testid="images-transform-btn"
          >
            Transform
          </button>
          <button type="button" className="ds-sp-btn" disabled={busy || !filePath.trim()} onClick={() => void handleStripMeta()}>
            Strip EXIF
          </button>
          <button
            type="button"
            className="ds-sp-btn is-ghost"
            disabled={busy || !filePath.trim()}
            onClick={() => void handleRemoveBg()}
            data-testid="images-rembg-btn"
          >
            Remove background
          </button>
        </div>
      </section>

      {beforeUrl ? (
        <section className="ds-sp-card" data-testid="images-compare-panel" aria-label="Image comparison">
          {afterUrl && compareMode === "slider" ? (
            <div className="ds-sp-slider-compare">
              <div className="ds-sp-slider-stage">
                <img src={beforeUrl} alt="Original image" className="ds-sp-compare-img" />
                <div className="ds-sp-slider-overlay" style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}>
                  <img src={afterUrl} alt="Transformed image" className="ds-sp-compare-img" />
                </div>
                <div className="ds-sp-slider-divider" style={{ left: `${splitPct}%` }} aria-hidden="true" />
              </div>
              <div className="ds-sp-field ds-sp-mt">
                <label htmlFor="img-split-range" className="ds-sp-label">
                  Before / After split ({splitPct}%)
                </label>
                <input
                  id="img-split-range"
                  type="range"
                  min={0}
                  max={100}
                  value={splitPct}
                  onChange={(e) => setSplitPct(Number(e.target.value))}
                />
              </div>
            </div>
          ) : (
            <div className="ds-sp-compare-grid">
              <figure className="ds-sp-compare-pane">
                <figcaption className="ds-sp-card-head">
                  <strong>Before</strong>
                  {info ? <span className="ds-sp-mono">{info.width}×{info.height} · {fmtBytes(info.size)}</span> : null}
                </figcaption>
                <div className="ds-sp-img-frame">
                  <img src={beforeUrl} alt="Original workspace image" />
                </div>
              </figure>
              {afterUrl ? (
                <figure className="ds-sp-compare-pane" data-testid="images-after-pane">
                  <figcaption className="ds-sp-card-head">
                    <strong>After</strong>
                    <span className="ds-sp-mono">
                      {afterInfo ? `${afterInfo.width}×${afterInfo.height} · ${fmtBytes(afterInfo.size)}` : afterPath?.split("/").pop()}
                    </span>
                  </figcaption>
                  <div className="ds-sp-img-frame">
                    <img src={afterUrl} alt="Transformed output image" />
                  </div>
                </figure>
              ) : null}
            </div>
          )}
        </section>
      ) : (
        <div className="ds-sp-empty" data-testid="images-empty">
          <p>Open any PNG, JPEG, WebP, or AVIF image from your workspace to inspect metadata and compare transformations before &amp; after.</p>
        </div>
      )}
    </div>
  );
}
