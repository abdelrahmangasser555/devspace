import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { DesktopSurface, DesktopWidgetInstance } from "../config/types.js";
import { CloseIcon } from "../icons/animated/index.js";
import { IconButton } from "../shell/controls.js";
import { playHaptic } from "../sound/engine.js";
import { useDesktopTheme } from "../theme/DesktopThemeProvider.js";
import { WIDGET_REGISTRY, listWidgets } from "./registry.js";
import type { WidgetData } from "./types.js";

const PREVIEW_SCALE = 0.62;
const DRAG_THRESHOLD = 6;

/** Live, scaled-down render of the real widget (not a text row). */
export function WidgetPreview(props: {
  type: string;
  data: WidgetData;
  surface: DesktopSurface;
  scale?: number;
  instance?: DesktopWidgetInstance;
}) {
  const { theme } = useDesktopTheme();
  const def = WIDGET_REGISTRY[props.type];
  if (!def) return null;
  const scale = props.scale ?? PREVIEW_SCALE;
  const size = def.defaultSize;
  const instance: DesktopWidgetInstance = props.instance ?? {
    id: `preview-${props.type}`,
    type: props.type,
    x: 0,
    y: 0,
    w: size.w,
    h: size.h,
  };
  return (
    <div
      className="ds-widget-preview-frame"
      style={{ width: Math.round(size.w * scale), height: Math.round(size.h * scale) }}
      aria-hidden="true"
    >
      <div
        className="ds-widget ds-widget-preview"
        data-widget={props.type}
        data-widget-theme={theme.id}
        style={{ width: size.w, height: size.h, transform: `scale(${scale})` }}
      >
        <div className="ds-widget-drag">
          {def.render({
            data: props.data,
            instance,
            updateConfig: () => {},
            openApp: () => {},
            surface: props.surface,
          })}
        </div>
      </div>
    </div>
  );
}

export function WidgetDrawer(props: {
  open: boolean;
  surface: DesktopSurface;
  widgets: DesktopWidgetInstance[];
  data: WidgetData;
  /** True while a preview is being dragged out of the drawer. */
  draggingOut: boolean;
  onAdd: (type: string) => void;
  onRemoveType: (type: string) => void;
  onReset: () => void;
  onClose: () => void;
  onDragOutStart: (type: string, point: { x: number; y: number }) => void;
  onDragOutMove: (point: { x: number; y: number }) => void;
  onDragOutEnd: (type: string, point: { x: number; y: number }) => void;
}) {
  const available = listWidgets(props.surface);
  const suppressClick = useRef(false);
  const press = useRef<{ type: string; x: number; y: number; moved: boolean; pointerId: number } | null>(null);

  function down(event: ReactPointerEvent, type: string) {
    if (event.button !== 0) return;
    event.preventDefault();
    const pointerId = event.pointerId;
    press.current = { type, x: event.clientX, y: event.clientY, moved: false, pointerId };
    const onMove = (e: PointerEvent) => {
      const p = press.current;
      if (!p || p.pointerId !== e.pointerId) return;
      if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) > DRAG_THRESHOLD) {
        p.moved = true;
        props.onDragOutStart(p.type, { x: e.clientX, y: e.clientY });
      }
      if (p.moved) props.onDragOutMove({ x: e.clientX, y: e.clientY });
    };
    const onUp = (e: PointerEvent) => {
      const p = press.current;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (!p || p.pointerId !== e.pointerId) return;
      press.current = null;
      if (p.moved) {
        suppressClick.current = true;
        props.onDragOutEnd(p.type, { x: e.clientX, y: e.clientY });
        window.setTimeout(() => {
          suppressClick.current = false;
        }, 0);
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  return (
    <AnimatePresence>
      {props.open ? (
        <motion.aside
          className="ds-widget-drawer"
          data-dragging-out={props.draggingOut ? "true" : "false"}
          role="dialog"
          aria-label="Widget library"
          initial={{ x: 40, opacity: 0 }}
          animate={props.draggingOut ? { x: 60, opacity: 0.12 } : { x: 0, opacity: 1 }}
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
          <p className="ds-widget-drawer-hint">Drag a widget onto the desktop, or click to add it.</p>
          <div className="ds-widget-drawer-list">
            {available.map((def) => {
              const placed = props.widgets.find((w) => w.type === def.type);
              const count = props.widgets.filter((w) => w.type === def.type).length;
              return (
                <div
                  className={`ds-widget-lib ${count ? "is-active" : ""}`}
                  key={def.type}
                  data-widget-lib={def.type}
                  role="button"
                  tabIndex={0}
                  aria-label={count ? `Remove ${def.name} from desktop` : `Add ${def.name} to desktop`}
                  aria-pressed={count > 0}
                  onPointerDown={(e) => down(e, def.type)}
                  onClick={() => {
                    if (suppressClick.current) return;
                    if (count) {
                      props.onRemoveType(def.type);
                    } else {
                      playHaptic("widgetDrop");
                      props.onAdd(def.type);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      if (count) props.onRemoveType(def.type);
                      else {
                        playHaptic("widgetDrop");
                        props.onAdd(def.type);
                      }
                    }
                  }}
                >
                  <WidgetPreview type={def.type} data={props.data} surface={props.surface} instance={placed} />
                  <div className="ds-widget-lib-caption">
                    <span className="ds-widget-lib-name">{def.name}</span>
                    {count ? <span className="ds-widget-lib-badge">On desktop ✓</span> : <span className="ds-widget-lib-badge is-add">Drag or click to add</span>}
                  </div>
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
