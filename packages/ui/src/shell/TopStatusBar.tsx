import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AnimatedIconHover, LayersIcon, PauseIcon, PlayIcon, PowerIcon, SearchIcon } from "../icons/animated/index.js";
import { dsPopoverMotion } from "../motion/presets.js";
import { IconButton, InfoHint } from "./controls.js";

export type StatusTone = "ok" | "warn" | "danger" | "neutral";

export type StatusIndicator = {
  id: string;
  label: string;
  /** Short value shown next to the glyph, e.g. "12 ms". */
  value?: string;
  tone?: StatusTone;
  glyph: ReactNode;
  /** 0–100 micro meter drawn under the indicator. */
  meter?: number;
  popover: ReactNode;
};

export function DevSpaceMark(props: { size?: number }) {
  const s = props.size ?? 18;
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" aria-hidden="true" style={{ display: "block" }}>
      <path d="M5 2 H15 L22 9 V19 L19 22 H9 L2 15 V5 Z" fill="#0E1015" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
      <path d="M7 7 H13 L17 11 V17 H11 L7 13 Z" fill="none" stroke="#E6E9EF" strokeWidth="1.6" strokeLinejoin="miter" />
      <path d="M13 7 L17 11" stroke="var(--ds-accent, #FF1E3C)" strokeWidth="1.8" />
      <path d="M2 15 L9 22" stroke="var(--ds-accent, #FF1E3C)" strokeWidth="1.6" />
    </svg>
  );
}

function Indicator(props: { item: StatusIndicator; open: boolean; onToggle: () => void; showLabel: boolean }) {
  const { item } = props;
  return (
    <div className="ds-status-item">
      <AnimatedIconHover>
        <button
          type="button"
          className={`ds-status-btn tone-${item.tone ?? "neutral"} ${props.open ? "is-open" : ""}`}
          aria-expanded={props.open}
          aria-label={item.label}
          onClick={props.onToggle}
        >
          <span className="ds-status-glyph">{item.glyph}</span>
          {props.showLabel ? <span className="ds-status-label">{item.label}</span> : null}
          {item.value ? <span className="ds-status-value">{item.value}</span> : null}
          {item.meter !== undefined ? (
            <span className="ds-status-meter">
              <span style={{ width: `${Math.max(0, Math.min(100, item.meter))}%` }} />
            </span>
          ) : null}
        </button>
      </AnimatedIconHover>
      <AnimatePresence>
        {props.open ? (
          <motion.div
            className="ds-popover ds-status-pop"
            initial={dsPopoverMotion.initial}
            animate={dsPopoverMotion.animate}
            exit={dsPopoverMotion.exit}
            transition={dsPopoverMotion.transition}
            role="dialog"
            aria-label={item.label}
          >
            <div className="ds-pop-head">
              <span className={`ds-dot tone-${item.tone ?? "neutral"}`} />
              <span>{item.label}</span>
            </div>
            {item.popover}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

export const TopStatusBar = memo(function TopStatusBar(props: {
  workspaceLabel: string;
  indicators: StatusIndicator[];
  showLabels?: boolean;
  backdropPaused: boolean;
  onToggleBackdrop: () => void;
  themeName: string;
  scenes?: Array<{ id: string; name: string }>;
  sceneId?: string;
  onSceneChange?: (sceneId: string) => void;
  info?: ReactNode;
  userName?: string;
  onSignOut?: () => void;
  clock?: boolean;
  widgetsOpen?: boolean;
  onToggleWidgets?: () => void;
  onOpenCommandPalette?: () => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!openId) return;
    const onDown = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpenId(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenId(null);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [openId]);

  const time = now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
  const day = now.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short" });

  return (
    <header className="ds-topbar" ref={ref}>
      <div className="ds-topbar-left">
        <DevSpaceMark />
        <span className="ds-brand">DEVSPACE</span>
        <span className="ds-region-pill">{props.workspaceLabel}</span>
        {props.onOpenCommandPalette ? (
          <button
            type="button"
            className="ds-cmdk-trigger"
            aria-label="Open command palette (Ctrl+K)"
            title="Search apps, files, skills, Brain & Studio (Ctrl+K)"
            onClick={props.onOpenCommandPalette}
          >
            <SearchIcon size={12} />
            <span className="ds-cmdk-trigger-label">Search</span>
            <kbd className="ds-cmdk-trigger-kbd">Ctrl K</kbd>
          </button>
        ) : null}
      </div>
      <div className="ds-topbar-right">
        {props.indicators.map((item) => (
          <Indicator
            key={item.id}
            item={item}
            open={openId === item.id}
            showLabel={Boolean(props.showLabels)}
            onToggle={() => setOpenId((current) => (current === item.id ? null : item.id))}
          />
        ))}
        <span className="ds-topbar-sep" />
        <div className="ds-status-item">
          <button
            type="button"
            className={`ds-theme-badge ds-scene-switch ${openId === "scene" ? "is-open" : ""}`}
            title={props.themeName}
            aria-expanded={openId === "scene"}
            aria-haspopup="dialog"
            aria-label="Background scene"
            onClick={() => setOpenId((current) => (current === "scene" ? null : "scene"))}
          >
            <span className="ds-theme-badge-dot" />
            {props.themeName}
          </button>
          <AnimatePresence>
            {openId === "scene" && props.scenes ? (
              <motion.div
                className="ds-popover ds-status-pop ds-scene-pop"
                initial={dsPopoverMotion.initial}
                animate={dsPopoverMotion.animate}
                exit={dsPopoverMotion.exit}
                transition={dsPopoverMotion.transition}
                role="dialog"
                aria-label="Background scene"
              >
                <div className="ds-pop-head">
                  <span className="ds-dot tone-danger" />
                  <span>Background</span>
                </div>
                <div className="ds-scene-list">
                  {props.scenes.map((scene) => (
                    <button
                      key={scene.id}
                      type="button"
                      className={`ds-scene-option ${props.sceneId === scene.id ? "is-selected" : ""}`}
                      onClick={() => {
                        props.onSceneChange?.(scene.id);
                        setOpenId(null);
                      }}
                    >
                      <span className="ds-scene-option-mark" />
                      {scene.name}
                    </button>
                  ))}
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
        {props.onToggleWidgets ? (
          <button
            type="button"
            className={`ds-theme-badge ds-widgets-btn ${props.widgetsOpen ? "is-open" : ""}`}
            aria-pressed={Boolean(props.widgetsOpen)}
            aria-label="Widgets"
            title="Widgets"
            onClick={props.onToggleWidgets}
          >
            <AnimatedIconHover>
              <span className="ds-widgets-btn-icon"><LayersIcon size={14} /></span>
            </AnimatedIconHover>
            Widgets
          </button>
        ) : null}
        <IconButton
          label={props.backdropPaused ? "Resume background" : "Pause background"}
          active={props.backdropPaused}
          onClick={props.onToggleBackdrop}
        >
          {props.backdropPaused ? <PlayIcon size={15} /> : <PauseIcon size={15} />}
        </IconButton>
        {props.info ? <InfoHint>{props.info}</InfoHint> : null}
        <span className="ds-topbar-sep" />
        <span className="ds-clock">
          <span className="ds-clock-day">{day}</span>
          <span className="ds-clock-time">{time}</span>
        </span>
        {props.onSignOut ? (
          <IconButton label={props.userName ? `Sign out ${props.userName}` : "Sign out"} onClick={props.onSignOut}>
            <PowerIcon size={15} />
          </IconButton>
        ) : null}
      </div>
    </header>
  );
});
