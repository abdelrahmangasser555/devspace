import { AnimatePresence, motion } from "motion/react";
import type { DesktopSurface, DesktopWidgetInstance } from "../config/types.js";
import { CloseIcon } from "../icons/animated/index.js";
import { IconButton } from "../shell/controls.js";
import { playHaptic } from "../sound/engine.js";
import { WIDGET_REGISTRY, listWidgets } from "./registry.js";

export function WidgetDrawer(props: {
  open: boolean;
  surface: DesktopSurface;
  widgets: DesktopWidgetInstance[];
  onAdd: (type: string) => void;
  onRemoveType: (type: string) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const available = listWidgets(props.surface);
  return (
    <AnimatePresence>
      {props.open ? (
        <motion.aside
          className="ds-widget-drawer"
          role="dialog"
          aria-label="Widget library"
          initial={{ x: 40, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: 40, opacity: 0 }}
          transition={{ type: "spring", stiffness: 360, damping: 34 }}
        >
          <div className="ds-widget-drawer-head">
            <span className="ds-widget-drawer-title">Widgets</span>
            <span className="ds-widget-drawer-count">{props.widgets.length} on desktop</span>
            <IconButton label="Close widget library" onClick={props.onClose}>
              <CloseIcon size={15} />
            </IconButton>
          </div>
          <div className="ds-widget-drawer-list">
            {available.map((def) => {
              const count = props.widgets.filter((w) => w.type === def.type).length;
              return (
                <div className={`ds-widget-lib ${count ? "is-active" : ""}`} key={def.type} data-widget-lib={def.type}>
                  <div className="ds-widget-lib-preview" aria-hidden="true">
                    <span className="ds-widget-lib-bar" style={{ width: "70%" }} />
                    <span className="ds-widget-lib-bar" style={{ width: "45%" }} />
                    <span className="ds-widget-lib-bar accent" style={{ width: "58%" }} />
                  </div>
                  <div className="ds-widget-lib-text">
                    <strong>{def.name}</strong>
                    <span>{def.description}</span>
                  </div>
                  {count ? (
                    <button
                      type="button"
                      className="ds-btn ds-widget-lib-btn is-active"
                      onClick={() => props.onRemoveType(def.type)}
                      aria-label={`Remove ${def.name}`}
                    >
                      Added ✓
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="ds-btn ds-widget-lib-btn"
                      onClick={() => {
                        playHaptic("widgetDrop");
                        props.onAdd(def.type);
                      }}
                      aria-label={`Add ${def.name}`}
                    >
                      + Add
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <div className="ds-widget-drawer-foot">
            <button type="button" className="ds-btn" onClick={props.onReset}>Reset layout</button>
          </div>
        </motion.aside>
      ) : null}
    </AnimatePresence>
  );
}

export { WIDGET_REGISTRY };
