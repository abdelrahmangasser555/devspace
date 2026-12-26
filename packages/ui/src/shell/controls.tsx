import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AnimatedIconHover, InfoIcon } from "../icons/animated/index.js";
import { playHaptic } from "../sound/engine.js";

export function IconButton(
  props: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean; children: ReactNode },
) {
  const { label, active, children, className, ...rest } = props;
  return (
    <AnimatedIconHover>
      <button
        type="button"
        aria-label={label}
        title={label}
        className={`ds-icon-btn ${active ? "is-active" : ""} ${className ?? ""}`}
        {...rest}
        onPointerEnter={(event) => {
          playHaptic("hover");
          rest.onPointerEnter?.(event);
        }}
        onClick={(event) => {
          playHaptic("click");
          rest.onClick?.(event);
        }}
      >
        {children}
      </button>
    </AnimatedIconHover>
  );
}

/** Quiet `i` trigger that reveals deeper detail in a small popover. */
export function InfoHint(props: { children: ReactNode; align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <span className="ds-info" ref={ref}>
      <IconButton label="Details" active={open} onClick={() => setOpen((v) => !v)} className="ds-info-btn">
        <InfoIcon size={15} />
      </IconButton>
      <AnimatePresence>
        {open ? (
          <motion.div
            className={`ds-popover ds-info-pop ${props.align === "left" ? "align-left" : "align-right"}`}
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            role="tooltip"
          >
            {props.children}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </span>
  );
}

export function Toggle(props: {
  checked: boolean;
  onChange?: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.checked}
      aria-label={props.label}
      disabled={props.disabled}
      className={`ds-toggle ${props.checked ? "is-on" : ""}`}
      onClick={() => {
        playHaptic(props.checked ? "toggleOff" : "toggleOn");
        props.onChange?.(!props.checked);
      }}
    >
      <motion.span className="ds-toggle-knob" layout transition={{ type: "spring", stiffness: 600, damping: 36 }} />
    </button>
  );
}

export function Segmented<T extends string>(props: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  label: string;
  disabled?: boolean;
}) {
  const id = props.label.replace(/\s+/g, "-").toLowerCase();
  return (
    <div className="ds-seg" role="radiogroup" aria-label={props.label}>
      {props.options.map((option) => {
        const selected = option.value === props.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={props.disabled}
            className={`ds-seg-item ${selected ? "is-selected" : ""}`}
            onClick={() => {
              if (!selected) playHaptic("click");
              props.onChange(option.value);
            }}
          >
            {selected ? (
              <motion.span className="ds-seg-thumb" layoutId={`seg-${id}`} transition={{ type: "spring", stiffness: 500, damping: 38 }} />
            ) : null}
            <span className="ds-seg-label">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Small labeled meter bar. */
export function MeterBar(props: { value: number; tone?: "accent" | "ok" | "warn" }) {
  const value = Math.max(0, Math.min(100, props.value));
  return (
    <span className={`ds-meter tone-${props.tone ?? "accent"}`}>
      <span className="ds-meter-fill" style={{ width: `${value}%` }} />
    </span>
  );
}
