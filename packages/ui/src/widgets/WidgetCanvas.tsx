import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { DesktopSurface, DesktopWidgetInstance } from "../config/types.js";
import { playHaptic } from "../sound/engine.js";
import { WIDGET_REGISTRY, clampWidget } from "./registry.js";
import type { WidgetData } from "./types.js";

const GRID = 16;
const snap = (v: number) => Math.round(v / GRID) * GRID;

type DragState = {
  id: string;
  mode: "move" | "resize";
  startX: number;
  startY: number;
  origin: DesktopWidgetInstance;
};

export function WidgetCanvas(props: {
  widgets: DesktopWidgetInstance[];
  onChange: (widgets: DesktopWidgetInstance[]) => void;
  data: WidgetData;
  surface: DesktopSurface;
  hidden: boolean;
  openApp: (appId: string) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [canvas, setCanvas] = useState({ w: 1280, h: 640 });
  const [drag, setDrag] = useState<DragState | null>(null);
  const [live, setLive] = useState<DesktopWidgetInstance | null>(null);
  const widgetsRef = useRef(props.widgets);
  widgetsRef.current = props.widgets;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setCanvas({ w: el.clientWidth, h: el.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const commit = useCallback(
    (next: DesktopWidgetInstance) => {
      props.onChange(widgetsRef.current.map((w) => (w.id === next.id ? next : w)));
    },
    [props],
  );

  function start(event: ReactPointerEvent, widget: DesktopWidgetInstance, mode: "move" | "resize") {
    if (event.button !== 0) return;
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    setDrag({ id: widget.id, mode, startX: event.clientX, startY: event.clientY, origin: widget });
    setLive(widget);
  }

  function move(event: ReactPointerEvent) {
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (drag.mode === "move") {
      setLive(clampWidget({ ...drag.origin, x: snap(drag.origin.x + dx), y: snap(drag.origin.y + dy) }, canvas));
    } else {
      setLive(clampWidget({ ...drag.origin, w: snap(drag.origin.w + dx), h: snap(drag.origin.h + dy) }, canvas));
    }
  }

  function end() {
    if (!drag) return;
    if (live && (live.x !== drag.origin.x || live.y !== drag.origin.y || live.w !== drag.origin.w || live.h !== drag.origin.h)) {
      commit(live);
      playHaptic("widgetDrop");
    }
    setDrag(null);
    setLive(null);
  }

  function remove(id: string) {
    playHaptic("toggleOff");
    props.onChange(props.widgets.filter((w) => w.id !== id));
  }

  function updateConfig(id: string, patch: Record<string, unknown>) {
    props.onChange(widgetsRef.current.map((w) => (w.id === id ? { ...w, config: { ...(w.config ?? {}), ...patch } } : w)));
  }

  return (
    <div ref={ref} className="ds-widget-canvas" data-hidden={props.hidden ? "true" : "false"} aria-hidden={props.hidden}>
      <AnimatePresence>
        {props.widgets.map((stored) => {
          const def = WIDGET_REGISTRY[stored.type];
          if (!def) return null;
          const widget = live && live.id === stored.id ? live : clampWidget(stored, canvas);
          const dragging = drag?.id === stored.id;
          return (
            <motion.section
              key={stored.id}
              className={`ds-widget ${dragging ? "is-dragging" : ""}`}
              data-widget={stored.type}
              aria-label={def.name}
              style={{ left: widget.x, top: widget.y, width: widget.w, height: widget.h }}
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: dragging ? 1.02 : 1 }}
              exit={{ opacity: 0, scale: 0.92 }}
              transition={{ type: "spring", stiffness: 380, damping: 32 }}
            >
              <div
                className="ds-widget-drag"
                onPointerDown={(event) => {
                  const target = event.target as HTMLElement;
                  if (target.closest("button, input, textarea, a")) return;
                  start(event, widget, "move");
                }}
                onPointerMove={move}
                onPointerUp={end}
                onPointerCancel={end}
              >
                {def.render({
                  data: props.data,
                  instance: stored,
                  updateConfig: (patch) => updateConfig(stored.id, patch),
                  openApp: props.openApp,
                  surface: props.surface,
                })}
              </div>
              <button
                type="button"
                className="ds-widget-remove"
                aria-label={`Remove ${def.name}`}
                title="Remove widget"
                onClick={() => remove(stored.id)}
              >
                ×
              </button>
              <span
                className="ds-widget-resize"
                role="separator"
                aria-label={`Resize ${def.name}`}
                onPointerDown={(event) => {
                  event.stopPropagation();
                  start(event, widget, "resize");
                }}
                onPointerMove={move}
                onPointerUp={end}
                onPointerCancel={end}
              />
            </motion.section>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
