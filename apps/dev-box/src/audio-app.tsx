import { useCallback, useEffect, useRef, useState } from "react";
import type {
  StudioJob,
  StudioJobResponse,
  StudioProbe,
  StudioStreamTicket,
  StudioWaveformPeaks,
} from "@devspace/contracts";
import type { DevBoxData } from "./desktop-apps.js";
import { subscribeStudioOpenIntent } from "./studio-bridge.js";
import {
  StudioDisabledNotice,
  StudioJobsTray,
  StudioWorkspaceFilePicker,
  extractErrorMessage,
  fmtDurationMs,
  isFeatureDisabledError,
  newIdempotencyKey,
  resolveStudioUrl,
  useStudioApiBase,
  useStudioJobsPoller,
} from "./studio-shared.js";
import "./studio-apps.css";

export function AudioApp({ data }: { data: DevBoxData }) {
  const api = data.api;
  const apiBase = useStudioApiBase();
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [filePath, setFilePath] = useState("");
  const [probe, setProbe] = useState<StudioProbe | null>(null);
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [waveform, setWaveform] = useState<StudioWaveformPeaks | null>(null);
  const [currentTime, setCurrentTime] = useState(0);

  // Trim & process controls
  const [startMs, setStartMs] = useState(0);
  const [endMs, setEndMs] = useState(1000);
  const [convertFormat, setConvertFormat] = useState<"wav" | "mp3" | "ogg" | "flac">("wav");
  const [outputUrl, setOutputUrl] = useState<string | null>(null);
  const [outputLabel, setOutputLabel] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [disabledFeature, setDisabledFeature] = useState<{ feature: string; flag: string; detail?: string } | null>(null);

  const openAudio = useCallback(
    async (virtualPath: string) => {
      setFilePath(virtualPath);
      setBusy(true);
      setError(null);
      setWaveform(null);
      setOutputUrl(null);
      setOutputLabel(null);
      try {
        const [probeRes, ticket] = await Promise.all([
          api<{ probe: StudioProbe }>(`/v1/studio/audio/probe?path=${encodeURIComponent(virtualPath)}`),
          api<StudioStreamTicket>("/v1/studio/stream-ticket", "POST", { path: virtualPath }),
        ]);
        setProbe(probeRes.probe);
        setStreamUrl(resolveStudioUrl(apiBase, ticket.url));
        const durMs = Math.max(100, Math.round((probeRes.probe.durationSec || 1) * 1000));
        setStartMs(0);
        setEndMs(durMs);
        setNotice(`Loaded ${virtualPath.split("/").pop()} (${fmtDurationMs(durMs)})`);
      } catch (err) {
        setProbe(null);
        setStreamUrl(null);
        setError(extractErrorMessage(err, "Could not probe audio file."));
      } finally {
        setBusy(false);
      }
    },
    [api, apiBase],
  );

  const loadJobOutput = useCallback(
    async (outputDir: string) => {
      // Check peaks.json first
      try {
        const rel = `${outputDir}/peaks.json`.replace(/^\/workspaces/, "");
        const f = await api<{ content: string }>(`/v1/devbox/fs/file?path=${encodeURIComponent(rel)}`);
        const parsed = JSON.parse(f.content) as StudioWaveformPeaks;
        if (Array.isArray(parsed.peaks)) {
          setWaveform(parsed);
          setNotice(`Waveform ready (${parsed.peaks.length} peaks).`);
          return;
        }
      } catch {
        // not a waveform job
      }
      // Check audio outputs
      const candidates = ["trim.wav", "loudnorm.wav", "concat.wav", "out.wav", "out.mp3", "out.ogg", "out.flac"];
      for (const name of candidates) {
        try {
          const vp = `${outputDir}/${name}`;
          const ticket = await api<StudioStreamTicket>("/v1/studio/stream-ticket", "POST", { path: vp });
          setOutputUrl(resolveStudioUrl(apiBase, ticket.url));
          setOutputLabel(name);
          setNotice(`Audio output ready: ${name}`);
          return;
        } catch {
          // try next
        }
      }
    },
    [api, apiBase],
  );

  const onJobSucceeded = useCallback(
    (job: StudioJob) => {
      if (job.outputPath) void loadJobOutput(job.outputPath);
    },
    [loadJobOutput],
  );

  const { jobs, trackJob, cancelJob, busyCancelId } = useStudioJobsPoller(api, "audio", onJobSucceeded);

  useEffect(() => {
    return subscribeStudioOpenIntent("audio", (p) => {
      void openAudio(p);
    });
  }, [openAudio]);

  async function runAudioOp(op: "waveform" | "trim" | "normalise" | "convert" | "transcribe") {
    if (!filePath.trim()) return;
    setBusy(true);
    setError(null);
    setDisabledFeature(null);
    try {
      const body: Record<string, unknown> = {
        path: filePath.trim(),
        idempotencyKey: newIdempotencyKey(`audio-${op}`),
      };
      if (op === "waveform") body.points = 128;
      if (op === "trim") {
        body.startMs = Math.max(0, startMs);
        body.endMs = Math.max(startMs + 50, endMs);
      }
      if (op === "convert") body.format = convertFormat;

      const res = await api<StudioJobResponse>(`/v1/studio/audio/${op}`, "POST", body);
      trackJob(res.job);
      setNotice(`Started audio ${op} job.`);
    } catch (err) {
      if (op === "transcribe" && isFeatureDisabledError(err)) {
        setDisabledFeature({
          feature: "Audio transcription (Whisper)",
          flag: "DEVSPACE_STUDIO_WHISPER=1",
          detail: extractErrorMessage(err, ""),
        });
      } else {
        setError(extractErrorMessage(err, `Audio ${op} failed.`));
      }
    } finally {
      setBusy(false);
    }
  }

  const durationSec = waveform?.durationSec || probe?.durationSec || 1;
  const trimStartPct = Math.max(0, Math.min(100, (startMs / (durationSec * 1000)) * 100));
  const trimEndPct = Math.max(trimStartPct, Math.min(100, (endMs / (durationSec * 1000)) * 100));
  const playheadPct = Math.max(0, Math.min(100, (currentTime / durationSec) * 100));

  function seekToRatio(ratio: number) {
    const clamped = Math.max(0, Math.min(1, ratio));
    const sec = clamped * durationSec;
    if (audioRef.current) {
      audioRef.current.currentTime = sec;
    }
    setCurrentTime(sec);
  }

  return (
    <div className="ds-sp" data-testid="audio-app">
      <header className="ds-sp-topbar">
        <div className="ds-sp-identity">
          <h1 className="ds-sp-title">Audio</h1>
          <span className="ds-sp-pill">FFmpeg · Waveform &amp; Trim</span>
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
        onOpenOutput={(outputPath) => void loadJobOutput(outputPath)}
      />

      <section className="ds-sp-card">
        <StudioWorkspaceFilePicker
          api={api}
          value={filePath}
          onChange={setFilePath}
          onOpen={(p) => void openAudio(p)}
          extensions={[".wav", ".mp3", ".ogg", ".flac", ".m4a"]}
          label="Workspace audio path"
          placeholder="/workspaces/audio/voiceover.wav"
          inputId="audio-file-path"
          buttonLabel="Probe & Open"
          busy={busy}
        />

        {probe ? (
          <div className="ds-sp-metrics-strip ds-sp-mt" data-testid="audio-probe-strip">
            <span className="ds-sp-pill">Duration {fmtDurationMs(probe.durationSec * 1000)}</span>
            <span className="ds-sp-pill">{probe.format.toUpperCase()}</span>
            {probe.audioCodec ? <span className="ds-sp-pill">Codec {probe.audioCodec}</span> : null}
            <span className="ds-sp-pill">{probe.captionStreams} caption tracks</span>
          </div>
        ) : null}
      </section>

      {streamUrl ? (
        <section className="ds-sp-card" data-testid="audio-player-panel">
          <div className="ds-sp-card-head">
            <h2 className="ds-sp-card-title">Playback &amp; Waveform</h2>
            <div className="ds-sp-actions">
              <button
                type="button"
                className="ds-sp-btn is-primary"
                disabled={busy}
                onClick={() => void runAudioOp("waveform")}
                data-testid="audio-waveform-btn"
              >
                Generate waveform
              </button>
              <button
                type="button"
                className="ds-sp-btn"
                disabled={busy}
                onClick={() => void runAudioOp("normalise")}
              >
                Normalise loudness
              </button>
              <button
                type="button"
                className="ds-sp-btn is-ghost"
                disabled={busy}
                onClick={() => void runAudioOp("transcribe")}
                data-testid="audio-transcribe-btn"
              >
                Transcribe (Whisper)
              </button>
            </div>
          </div>

          <audio
            ref={audioRef}
            controls
            src={streamUrl}
            className="ds-sp-audio-el"
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            data-testid="studio-audio-player"
          />

          {waveform ? (
            <div
              className="ds-sp-waveform-box"
              role="slider"
              tabIndex={0}
              aria-label="Audio waveform scrubber"
              aria-valuemin={0}
              aria-valuemax={Math.round(durationSec * 1000)}
              aria-valuenow={Math.round(currentTime * 1000)}
              data-testid="audio-waveform-svg"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                if (rect.width > 0) seekToRatio((e.clientX - rect.left) / rect.width);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight") seekToRatio((currentTime + 0.5) / durationSec);
                if (e.key === "ArrowLeft") seekToRatio((currentTime - 0.5) / durationSec);
              }}
            >
              <div
                className="ds-sp-waveform-trim"
                style={{ left: `${trimStartPct}%`, width: `${Math.max(1, trimEndPct - trimStartPct)}%` }}
                aria-hidden="true"
              />
              <svg viewBox={`0 0 ${waveform.peaks.length * 4} 80`} preserveAspectRatio="none" className="ds-sp-waveform-svg">
                {waveform.peaks.map((pk, idx) => {
                  const h = Math.max(4, Math.min(72, Math.abs(pk) * 72));
                  const y = (80 - h) / 2;
                  return <rect key={idx} x={idx * 4 + 0.5} y={y} width={2.8} height={h} rx={1.2} className="ds-sp-wave-bar" />;
                })}
              </svg>
              <div className="ds-sp-waveform-playhead" style={{ left: `${playheadPct}%` }} aria-hidden="true" />
            </div>
          ) : (
            <p className="ds-sp-muted ds-sp-mt">Click <strong>Generate waveform</strong> to render peaks and scrub visually.</p>
          )}

          <div className="ds-sp-form-row ds-sp-mt">
            <div className="ds-sp-field">
              <label htmlFor="audio-trim-start" className="ds-sp-label">Trim start (ms)</label>
              <input
                id="audio-trim-start"
                type="number"
                min={0}
                step={50}
                className="ds-sp-input"
                value={startMs}
                onChange={(e) => setStartMs(Math.max(0, Number(e.target.value) || 0))}
              />
            </div>
            <div className="ds-sp-field">
              <label htmlFor="audio-trim-end" className="ds-sp-label">Trim end (ms)</label>
              <input
                id="audio-trim-end"
                type="number"
                min={50}
                step={50}
                className="ds-sp-input"
                value={endMs}
                onChange={(e) => setEndMs(Math.max(50, Number(e.target.value) || 50))}
              />
            </div>
            <div className="ds-sp-picker-btns">
              <button
                type="button"
                className="ds-sp-btn is-primary"
                disabled={busy}
                onClick={() => void runAudioOp("trim")}
                data-testid="audio-trim-btn"
              >
                Trim audio
              </button>
            </div>
            <div className="ds-sp-field">
              <label htmlFor="audio-convert-fmt" className="ds-sp-label">Convert format</label>
              <select
                id="audio-convert-fmt"
                className="ds-sp-input"
                value={convertFormat}
                onChange={(e) => setConvertFormat(e.target.value as "wav" | "mp3" | "ogg" | "flac")}
              >
                <option value="wav">WAV</option>
                <option value="mp3">MP3</option>
                <option value="ogg">OGG</option>
                <option value="flac">FLAC</option>
              </select>
            </div>
            <div className="ds-sp-picker-btns">
              <button type="button" className="ds-sp-btn" disabled={busy} onClick={() => void runAudioOp("convert")}>
                Convert
              </button>
            </div>
          </div>

          {outputUrl ? (
            <div className="ds-sp-preview-box ds-sp-mt" data-testid="audio-output-preview">
              <div className="ds-sp-card-head">
                <span className="ds-sp-label">Processed output ({outputLabel})</span>
                <a className="ds-sp-btn is-ghost is-sm" href={outputUrl} target="_blank" rel="noreferrer">
                  Download
                </a>
              </div>
              <audio controls src={outputUrl} className="ds-sp-audio-el" />
            </div>
          ) : null}
        </section>
      ) : (
        <div className="ds-sp-empty" data-testid="audio-empty">
          <p>Open any WAV, MP3, OGG, FLAC, or M4A file from your workspace to probe, render its waveform, trim, or normalise.</p>
        </div>
      )}
    </div>
  );
}
