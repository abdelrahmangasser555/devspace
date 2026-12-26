import type { ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";

export type SpatialExpandItem = {
  id: string;
  /** Collapsed row content. */
  summary: ReactNode;
  /** Expanded detail HUD. */
  detail: ReactNode;
};

const spring = { type: "spring", stiffness: 260, damping: 30, mass: 0.9 } as const;

/**
 * Continuous in-place expand/collapse. Clicking an item expands it into a
 * detail HUD via shared `layoutId`; the surrounding items stay in place and
 * softly recede (opacity + slight scale). Closing glides everything back.
 * The live desktop background stays visible throughout.
 */
export function SpatialExpandList(props: {
  items: SpatialExpandItem[];
  expandedId: string | null;
  onExpandedChange: (id: string | null) => void;
  idPrefix: string;
  emptyLabel?: string;
}) {
  const expanded = props.items.find((item) => item.id === props.expandedId) ?? null;
  return (
    <div className={`ds-expand ${expanded ? "has-expanded" : ""}`}>
      <div className="ds-expand-list">
        {props.items.length === 0 ? <div className="ds-empty">{props.emptyLabel ?? "—"}</div> : null}
        {props.items.map((item) => {
          const isExpanded = expanded?.id === item.id;
          const receded = expanded !== null && !isExpanded;
          if (isExpanded) {
            return (
              <motion.div
                key={item.id}
                layoutId={`${props.idPrefix}-${item.id}`}
                className="ds-expand-detail"
                style={{ borderRadius: 14 }}
                transition={spring}
              >
                <motion.div
                  className="ds-expand-detail-inner"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1, transition: { delay: 0.16, duration: 0.24 } }}
                  exit={{ opacity: 0, transition: { duration: 0.08 } }}
                >
                  {item.detail}
                </motion.div>
              </motion.div>
            );
          }
          return (
            <motion.div
              key={item.id}
              layout
              className="ds-expand-slot"
              animate={{ opacity: receded ? 0.32 : 1, scale: receded ? 0.975 : 1, filter: receded ? "saturate(0.6)" : "saturate(1)" }}
              transition={spring}
            >
              <motion.button
                type="button"
                layoutId={`${props.idPrefix}-${item.id}`}
                className="ds-expand-row"
                style={{ borderRadius: 10 }}
                transition={spring}
                onClick={() => props.onExpandedChange(item.id)}
                disabled={expanded !== null}
              >
                <motion.span
                  className="ds-expand-row-inner"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1, transition: { delay: 0.1, duration: 0.2 } }}
                >
                  {item.summary}
                </motion.span>
              </motion.button>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}

export { AnimatePresence };
