import { useEffect, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AnimatedIconHover,
  CloseIcon,
  MaximizeIcon,
  MinimizeIcon,
} from "../icons/animated/index.js";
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

/** A built-in app surface that emerges from its dock icon over the live background. */
export function DesktopWindow(props: DesktopWindowProps) {
  return (
    <motion.section
      layoutId={`ds-surface-${props.appId}`}
      className={`ds-window ${props.maximized ? "is-max" : ""}`}
      style={{ borderRadius: 16 }}
      transition={{ type: "spring", stiffness: 240, damping: 30, mass: 0.9 }}
      role="dialog"
      aria-label={props.title}
    >
      <motion.div
        className="ds-window-inner"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1, transition: { delay: 0.12, duration: 0.22 } }}
        exit={{ opacity: 0, transition: { duration: 0.08 } }}
      >
        <header className="ds-window-bar">
          <div className="ds-window-title">
            {props.icon ? <span className="ds-window-icon">{props.icon}</span> : null}
            <span>{props.title}</span>
          </div>
          <div className="ds-window-actions">
            {props.actions}
            {props.info ? <InfoHint>{props.info}</InfoHint> : null}
            {props.onToggleMaximize ? (
              <IconButton label={props.maximized ? "Restore" : "Maximize"} onClick={props.onToggleMaximize}>
                {props.maximized ? <MinimizeIcon size={15} /> : <MaximizeIcon size={15} />}
              </IconButton>
            ) : null}
            <IconButton label="Close" onClick={props.onClose} className="ds-close">
              <CloseIcon size={15} />
            </IconButton>
          </div>
        </header>
        <div className="ds-window-body">{props.children}</div>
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
