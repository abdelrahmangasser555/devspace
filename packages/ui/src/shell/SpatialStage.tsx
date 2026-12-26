import { useEffect, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AnimatedIconHover, CloseIcon } from "../icons/animated/index.js";
import { IconButton, InfoHint } from "./controls.js";

export type DesktopWindowProps = {
  appId: string;
  title: string;
  icon?: ReactNode;
  info?: ReactNode;
  actions?: ReactNode;
  maximized?: boolean;
  onToggleMaximize?: () => void;
  onClose: () => void;
  children: ReactNode;
};

/**
 * A built-in app projected directly onto the live desktop. There is no outer
 * window box or tab frame: the content emerges from its dock icon and floats
 * framelessly over the gently blurred background, with only a minimal header
 * strip (app name, info, close).
 */
export function DesktopWindow(props: DesktopWindowProps) {
  return (
    <motion.section
      className="ds-app"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: 0.2 } }}
      exit={{ opacity: 0, transition: { duration: 0.16 } }}
      role="dialog"
      aria-label={props.title}
    >
      <motion.div
        layoutId={`ds-surface-${props.appId}`}
        className="ds-app-surface"
        style={{ borderRadius: 14 }}
        transition={{ type: "spring", stiffness: 240, damping: 30, mass: 0.9 }}
      >
        <motion.div
          className="ds-app-inner"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0, transition: { delay: 0.14, duration: 0.28, ease: [0.22, 1, 0.36, 1] } }}
          exit={{ opacity: 0, transition: { duration: 0.08 } }}
        >
          <header className="ds-app-head">
            <div className="ds-app-title">
              {props.icon ? <span className="ds-app-icon">{props.icon}</span> : null}
              <span>{props.title}</span>
              <span className="ds-app-title-rule" aria-hidden="true" />
            </div>
            <div className="ds-app-actions">
              {props.actions}
              {props.info ? <InfoHint>{props.info}</InfoHint> : null}
              <IconButton label="Close" onClick={props.onClose} className="ds-close">
                <CloseIcon size={16} />
              </IconButton>
            </div>
          </header>
          <div className="ds-app-body">{props.children}</div>
        </motion.div>
      </motion.div>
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
