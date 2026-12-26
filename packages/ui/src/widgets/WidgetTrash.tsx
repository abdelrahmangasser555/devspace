import { forwardRef } from "react";
import { AnimatePresence, motion } from "motion/react";

export const TRASH_ZONE = { size: 92 };

/**
 * Bottom-left trash drop zone shown while a widget is dragged.
 * The lid opens when the dragged widget hovers the zone and snaps shut
 * after the throw animation. Styled per theme in desktop.css.
 */
export const WidgetTrash = forwardRef<
  HTMLDivElement,
  { visible: boolean; active: boolean; shut: boolean; swallowing: boolean; zone: { size: number } }
>(function WidgetTrash(props, ref) {
  const open = props.active && !props.shut;
  return (
    <AnimatePresence>
      {props.visible ? (
        <motion.div
          ref={ref}
          className={`ds-widget-trash ${props.active ? "is-active" : ""} ${props.swallowing ? "is-swallowing" : ""}`}
          data-trash-zone="true"
          data-open={open ? "true" : "false"}
          aria-hidden="true"
          initial={{ opacity: 0, y: 40, scale: 0.6 }}
          animate={{ opacity: 1, y: 0, scale: props.active ? 1.16 : 1 }}
          exit={{ opacity: 0, y: 36, scale: 0.6 }}
          transition={{ type: "spring", stiffness: 420, damping: 28 }}
        >
          <svg viewBox="0 0 96 104" width={props.zone.size} height={Math.round(props.zone.size * 1.08)}>
            {/* glow */}
            <ellipse className="ds-trash-glow" cx="48" cy="60" rx="44" ry="40" />
            {/* bin body */}
            <g className="ds-trash-body">
              <path className="ds-trash-bin" d="M 20 34 L 25 92 Q 25.5 97 31 97 H 65 Q 70.5 97 71 92 L 76 34 Z" />
              <path className="ds-trash-rib" d="M 36 44 L 38 88 M 48 44 V 88 M 60 44 L 58 88" />
              <path className="ds-trash-shine" d="M 27 40 L 30 86" />
            </g>
            {/* lid */}
            <g className={`ds-trash-lid ${open ? "is-open" : ""} ${props.shut ? "is-shut" : ""}`}>
              <path className="ds-trash-lid-plate" d="M 14 32 H 82 L 80 26 H 16 Z" />
              <path className="ds-trash-lid-plate" d="M 38 26 V 20 Q 38 17 41 17 H 55 Q 58 17 58 20 V 26" />
            </g>
          </svg>
          <span className="ds-widget-trash-label">{props.active ? "Release to toss" : "Drag here to remove"}</span>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
});
