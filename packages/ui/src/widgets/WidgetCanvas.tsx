import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { DesktopSurface, DesktopWidgetInstance } from "../config/types.js";
import { playHaptic } from "../sound/engine.js";
import { useDesktopTheme } from "../theme/DesktopThemeProvider.js";
import { WIDGET_REGISTRY, clampWidget } from "./registry.js";
import type { WidgetData } from "./types.js";
import { WidgetTrash, TRASH_ZONE } from "./WidgetTrash.js";

const GRID = 16;
const snap = (v: number) => Math.round(v / GRID) * GRID;
const TOSS_MS = 720;

type DragState = {
  id: string;
  mode: "move" | "resize";
  startX: number;
  startY: number;
  origin: DesktopWidgetInstance;
  moved: boolean;
};

type Toss = { id: string; dx: number; dy: number; x: number; y: number };

export type LibraryGhost = { type: string; x: number; y: number } | null;

export function WidgetCanvas(props: {
  widgets: DesktopWidgetInstance[];
  onChange: (widgets: DesktopWidgetInstance[]) => void;
  data: WidgetData;
  surface: DesktopSurface;
  hidden: boolean;
  openApp: (appId: string) => void;
  /** Set while a widget preview is being dragged out of the library drawer. */
  libraryDrag?: boolean;
}) {
  const { theme } = useDesktopTheme();
  const ref = useRef<HTMLDivElement | null>(null);
  const trashRef = useRef<HTMLDivElement | null>(null);
  const [canvas, setCanvas] = useState({ w: 1280, h: 640 });
  const [drag, setDrag] = useState<DragState | null>(null);
  const [live, setLive] = useState<DesktopWidgetInstance | null>(null);
  const [overTrash, setOverTrash] = useState(false);
  const [toss, setToss] = useState<Toss | null>(null);
  const [lidShut, setLidShut] = useState(false);
  const overTrashRef = useRef(false);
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

  function trashHit(clientX: number, clientY: number) {
    const t = trashRef.current?.getBoundingClientRect();
    if (!t) return false;
    const pad = 18;
    return clientX >= t.left - pad && clientX <= t.right + pad && clientY >= t.top - pad && clientY <= t.bottom + pad;
  }

  function start(event: ReactPointerEvent, widget: DesktopWidgetInstance, mode: "move" | "resize") {
    if (event.button !== 0 || toss) return;
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    setDrag({ id: widget.id, mode, startX: event.clientX, startY: event.clientY, origin: widget, moved: false });
    setLive(widget);
  }

  function move(event: ReactPointerEvent) {
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    const moved = drag.moved || Math.hypot(dx, dy) > 3;
    if (moved !== drag.moved) setDrag({ ...drag, moved });
    if (drag.mode === "move") {
      setLive(clampWidget({ ...drag.origin, x: snap(drag.origin.x + dx), y: snap(drag.origin.y + dy) }, canvas));
      const hit = moved && trashHit(event.clientX, event.clientY);
      if (hit !== overTrashRef.current) {
        overTrashRef.current = hit;
        setOverTrash(hit);
        if (hit) playHaptic("hover");
      }
    } else {
      setLive(clampWidget({ ...drag.origin, w: snap(drag.origin.w + dx), h: snap(drag.origin.h + dy) }, canvas));
    }
  }

  function tossWidget(id: string, widget: DesktopWidgetInstance) {
    const stage = ref.current?.getBoundingClientRect();
    const t = trashRef.current?.getBoundingClientRect();
    let dx = -widget.x;
    let dy = canvas.h - widget.y;
    if (stage && t) {
      const targetX = t.left + t.width / 2 - stage.left - widget.w / 2;
      const targetY = t.top + t.height * 0.55 - stage.top - widget.h / 2;
      dx = targetX - widget.x;
      dy = targetY - widget.y;
    }
    playHaptic("toggleOff");
    setToss({ id, dx, dy, x: widget.x, y: widget.y });
    setDrag(null);
    setLive(null);
    overTrashRef.current = false;
    setOverTrash(false);
    window.setTimeout(() => setLidShut(true), TOSS_MS - 160);
    window.setTimeout(() => {
      props.onChange(widgetsRef.current.filter((w) => w.id !== id));
      setToss(null);
      window.setTimeout(() => setLidShut(false), 260);
    }, TOSS_MS);
  }

  function end(event: ReactPointerEvent) {
    if (!drag) return;
    if (drag.mode === "move" && drag.moved && trashHit(event.clientX, event.clientY)) {
      const current = live ?? drag.origin;
      tossWidget(drag.id, current);
      return;
    }
    if (live && (live.x !== drag.origin.x || live.y !== drag.origin.y || live.w !== drag.origin.w || live.h !== drag.origin.h)) {
      commit(live);
      playHaptic("widgetDrop");
    }
    setDrag(null);
    setLive(null);
    overTrashRef.current = false;
    setOverTrash(false);
  }

  function remove(id: string) {
    playHaptic("toggleOff");
    props.onChange(props.widgets.filter((w) => w.id !== id));
  }

  function updateConfig(id: string, patch: Record<string, unknown>) {
    props.onChange(widgetsRef.current.map((w) => (w.id === id ? { ...w, config: { ...(w.config ?? {}), ...patch } } : w)));
  }

  const moving = Boolean(drag && drag.mode === "move" && drag.moved);
  const trashVisible = moving || Boolean(toss) || lidShut || Boolean(props.libraryDrag);

  return (
    <div
      ref={ref}
      className="ds-widget-canvas"
      data-hidden={props.hidden ? "true" : "false"}
      data-trash={trashVisible ? "visible" : "hidden"}
      aria-hidden={props.hidden}
    >
      <AnimatePresence>
        {props.widgets.map((stored) => {
          const def = WIDGET_REGISTRY[stored.type];
          if (!def) return null;
          const isTossing = toss?.id === stored.id;
          const widget =
            isTossing && toss
              ? { ...stored, x: toss.x, y: toss.y }
              : live && live.id === stored.id
                ? live
                : clampWidget(stored, canvas);
          const dragging = drag?.id === stored.id && drag.mode === "move" && drag.moved;
          // Phase 10 polish: while moving, keep left/top at the drag origin and move
          // the widget with a transform so each pointer move stays off the layout path.
          const moveByTransform = Boolean(dragging && live && live.id === stored.id && drag);
          const placed = moveByTransform && drag ? clampWidget(drag.origin, canvas) : widget;
          const dragDx = moveByTransform ? widget.x - placed.x : 0;
          const dragDy = moveByTransform ? widget.y - placed.y : 0;
          const armed = dragging && overTrash;
          return (
            <motion.section
              key={stored.id}
              className={`ds-widget ${dragging ? "is-dragging" : ""} ${armed ? "is-armed" : ""} ${isTossing ? "is-tossing" : ""}`}
              data-widget={stored.type}
              data-widget-theme={theme.id}
              data-armed={armed ? "true" : "false"}
              aria-label={def.name}
              style={{ left: placed.x, top: placed.y, width: widget.w, height: widget.h }}
              initial={{ opacity: 0, scale: 0.94 }}
              animate={
                isTossing && toss
                  ? {
                      x: [0, toss.dx * 0.45, toss.dx * 0.85, toss.dx],
                      y: [0, Math.min(toss.dy * 0.3, toss.dy) - 90, toss.dy * 0.8, toss.dy],
                      rotate: [armed ? -6 : 0, -22, 28, 64],
                      scale: [0.86, 0.62, 0.34, 0.08],
                      opacity: [1, 1, 0.9, 0],
                    }
                  : { x: dragDx, y: dragDy, opacity: 1, scale: armed ? 0.86 : dragging ? 1.03 : 1, rotate: armed ? -6 : 0 }
              }
              exit={{ opacity: 0, scale: 0.92 }}
              transition={
                isTossing
                  ? { duration: TOSS_MS / 1000, times: [0, 0.4, 0.78, 1], ease: ["easeOut", "easeIn", "easeIn"] }
                  : { type: "spring", stiffness: 380, damping: 32 }
              }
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
      <WidgetTrash ref={trashRef} visible={trashVisible} active={overTrash} shut={lidShut} swallowing={Boolean(toss)} zone={TRASH_ZONE} />
    </div>
  );
}
