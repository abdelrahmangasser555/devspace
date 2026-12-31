import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CloseIcon } from "../icons/animated/index.js";

export type ToastTone = "info" | "success" | "warn" | "error";

export type ToastInput = {
  message: string;
  tone?: ToastTone;
  durationMs?: number;
};

type ToastItem = {
  id: string;
  message: string;
  tone: ToastTone;
};

export type ToastApi = {
  push: (input: ToastInput | string) => string;
  dismiss: (id: string) => void;
  info: (message: string, durationMs?: number) => string;
  success: (message: string, durationMs?: number) => string;
  warn: (message: string, durationMs?: number) => string;
  error: (message: string, durationMs?: number) => string;
};

const noop = () => "";
const ToastContext = createContext<ToastApi>({
  push: noop,
  dismiss: () => {},
  info: noop,
  success: noop,
  warn: noop,
  error: noop,
});

const MAX_TOASTS = 3;

export function ToastProvider(props: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timers = useRef<Map<string, number>>(new Map());
  const seq = useRef(0);

  const dismiss = useCallback((id: string) => {
    const t = timers.current.get(id);
    if (t !== undefined) {
      window.clearTimeout(t);
      timers.current.delete(id);
    }
    setItems((cur) => cur.filter((x) => x.id !== id));
  }, []);

  const push = useCallback(
    (input: ToastInput | string) => {
      const norm: ToastInput = typeof input === "string" ? { message: input } : input;
      const id = `ds-toast-${++seq.current}`;
      const tone: ToastTone = norm.tone ?? "info";
      const durationMs = norm.durationMs ?? (tone === "error" ? 4500 : 2800);
      setItems((cur) => {
        const next = [...cur, { id, message: norm.message, tone }];
        while (next.length > MAX_TOASTS) {
          const dropped = next.shift();
          if (dropped) {
            const oldTimer = timers.current.get(dropped.id);
            if (oldTimer !== undefined) {
              window.clearTimeout(oldTimer);
              timers.current.delete(dropped.id);
            }
          }
        }
        return next;
      });
      if (durationMs > 0) {
        const timer = window.setTimeout(() => {
          timers.current.delete(id);
          setItems((cur) => cur.filter((x) => x.id !== id));
        }, durationMs);
        timers.current.set(id, timer);
      }
      return id;
    },
    [],
  );

  useEffect(() => {
    return () => {
      for (const t of timers.current.values()) window.clearTimeout(t);
      timers.current.clear();
    };
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      push,
      dismiss,
      info: (message, durationMs) => push({ message, tone: "info", durationMs }),
      success: (message, durationMs) => push({ message, tone: "success", durationMs }),
      warn: (message, durationMs) => push({ message, tone: "warn", durationMs }),
      error: (message, durationMs) => push({ message, tone: "error", durationMs }),
    }),
    [push, dismiss],
  );

  return (
    <ToastContext.Provider value={api}>
      {props.children}
      <div className="ds-toast-stack" role="region" aria-label="Notifications" aria-live="polite" aria-atomic="false">
        {items.map((item) => (
          <div key={item.id} className={`ds-toast-item tone-${item.tone}`} role={item.tone === "error" ? "alert" : "status"}>
            <span className="ds-toast-dot" aria-hidden="true" />
            <span className="ds-toast-msg">{item.message}</span>
            <button
              type="button"
              className="ds-toast-close"
              aria-label="Dismiss notification"
              onClick={() => dismiss(item.id)}
            >
              <CloseIcon size={12} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  return useContext(ToastContext);
}
