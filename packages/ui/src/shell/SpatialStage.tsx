import { useEffect, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AnimatedIconHover, CloseIcon, MaximizeIcon } from "../icons/animated/index.js";
import { useDesktopTheme } from "../theme/DesktopThemeProvider.js";
import type { WindowLayoutMode } from "../config/types.js";
import { IconButton, InfoHint } from "./controls.js";

export type DesktopWindowProps = {
  appId: string;
  title: string;
  icon?: ReactNode;
  info?: ReactNode;
  actions?: ReactNode;
  maximized?: boolean;
  onToggleMaximize?: () => void;
  layoutMode?: WindowLayoutMode;
  onCycleLayout?: () => void;
  onClose: () => void;
  children: ReactNode;
};

const LAYOUT_LABELS: Record<WindowLayoutMode, string> = {
  standard: "Expand window width (Alt+M)",
  wide: "Maximise window (Alt+M)",
  maximized: "Restore standard window size (Alt+M)",
};

/**
 * A built-in app projected directly onto the live desktop. There is no outer
 * window box or tab frame: the content emerges from its dock icon and floats
 * framelessly over the gently blurred background, with a minimal header strip
 * (app name, layout/maximise control, info, close).
 */
export function DesktopWindow(props: DesktopWindowProps) {
  const { reducedMotion } = useDesktopTheme();
  const mode: WindowLayoutMode = props.layoutMode ?? (props.maximized ? "maximized" : "standard");
  const handleLayout = props.onCycleLayout ?? props.onToggleMaximize;

  useEffect(() => {
    if (!handleLayout) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === "m") {
        event.preventDefault();
        // Run the layout change after this keydown task finishes, so the handler itself
        // does not hold the main thread while React renders and the browser restyles.
        requestAnimationFrame(() => handleLayout());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleLayout]);

  return (
    <motion.section
      className={`ds-app ds-app-mode-${mode}${mode === "maximized" ? " is-maximized" : ""}`}
      data-window-mode={mode}
      initial={reducedMotion ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.985 }}
      animate={{ opacity: 1, scale: 1, transition: reducedMotion ? { duration: 0 } : { duration: 0.24, ease: [0.22, 1, 0.36, 1] } }}
      exit={reducedMotion ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, scale: 0.99, transition: { duration: 0.14 } }}
      role="dialog"
      aria-label={props.title}
    >
      <div className="ds-app-surface">
        <div className="ds-app-inner">
          <header className="ds-app-head">
            <div className="ds-app-title">
              {props.icon ? <span className="ds-app-icon">{props.icon}</span> : null}
              <span>{props.title}</span>
              <span className="ds-app-title-rule" aria-hidden="true" />
            </div>
            <div className="ds-app-actions">
              {props.actions}
              {handleLayout ? (
                <IconButton
                  label={LAYOUT_LABELS[mode]}
                  active={mode !== "standard"}
                  onClick={handleLayout}
                  className="ds-window-layout-btn"
                >
                  <MaximizeIcon size={16} />
                </IconButton>
              ) : null}
              {props.info ? <InfoHint>{props.info}</InfoHint> : null}
              <IconButton label="Close" onClick={props.onClose} className="ds-close">
                <CloseIcon size={16} />
              </IconButton>
            </div>
          </header>
          <div className="ds-app-body">{props.children}</div>
        </div>
      </div>
    </motion.section>
  );
}

export function SpatialStage(props: { children: ReactNode; dimmed?: boolean }) {
  return (
    <div className="ds-stage">
      <AnimatePresence>{props.children}</AnimatePresence>
    </div>
  );
}

export function useEscape(handler: () => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") handler();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handler, enabled]);
}

export { AnimatedIconHover };
