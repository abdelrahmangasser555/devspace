import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { motion } from "motion/react";
import { playHaptic } from "../sound/engine.js";

export type PowerBarMeterProps = {
  label: string;
  /** Current level, 0–100. */
  value: number;
  onChange?: (value: number) => void;
  /** Number of slanted segments. Default 18. */
  segments?: number;
  /** Step used by the − / + fine controls and arrow keys, in percent. Default 5. */
  step?: number;
  /** Optional readout override, e.g. "12,000 units". */
  readout?: string;
  disabled?: boolean;
  /** Small caption under the label, e.g. the quota period. */
  caption?: string;
};

/**
 * Segmented power-bar control, like a hardware RPM / boost gauge.
 * Click or drag across the slanted segments to set the level; − / + and
 * arrow keys fine-step it. Reusable anywhere a quota or power level is edited.
 */
export function PowerBarMeter(props: PowerBarMeterProps) {
  const segments = props.segments ?? 18;
  const step = props.step ?? 5;
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const value = Math.max(0, Math.min(100, props.value));
  const lit = Math.round((value / 100) * segments);

  const valueFromPointer = useCallback(
    (clientX: number) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0) return value;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const index = Math.max(1, Math.ceil(ratio * segments));
      return Math.round((index / segments) * 100);
    },
    [segments, value],
  );

  const lastSound = useRef(value);
  function commit(next: number) {
    if (props.disabled || !props.onChange) return;
    const clamped = Math.max(0, Math.min(100, next));
    if (clamped !== lastSound.current) {
      // Rising pitch as the quota is pushed higher, falling as it is lowered.
      playHaptic("powerStep", { step: clamped / 100 });
      lastSound.current = clamped;
    }
    props.onChange(clamped);
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (props.disabled) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    commit(valueFromPointer(event.clientX));
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const rect = trackRef.current?.getBoundingClientRect();
    if (rect) setHoverIndex(Math.ceil(((event.clientX - rect.left) / rect.width) * segments));
    if (dragging) commit(valueFromPointer(event.clientX));
  }
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      commit(value + step);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      commit(value - step);
    } else if (event.key === "Home") {
      event.preventDefault();
      commit(0);
    } else if (event.key === "End") {
      event.preventDefault();
      commit(100);
    }
  }

  return (
    <div className={`ds-power ${props.disabled ? "is-disabled" : ""}`}>
      <div className="ds-power-head">
        <span className="ds-power-label">
          {props.label}
          {props.caption ? <span className="ds-power-caption">{props.caption}</span> : null}
        </span>
        <span className="ds-power-readout">
          {props.readout ?? `${Math.round(value)}%`}
        </span>
      </div>
      <div className="ds-power-row">
        <button
          type="button"
          className="ds-power-step"
          aria-label={`Decrease ${props.label}`}
          disabled={props.disabled}
          onClick={() => commit(value - step)}
        >
          −
        </button>
        <div
          ref={trackRef}
          className={`ds-power-track ${dragging ? "is-dragging" : ""}`}
          role="slider"
          tabIndex={props.disabled ? -1 : 0}
          aria-label={props.label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(value)}
          aria-disabled={props.disabled}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
          onPointerLeave={() => setHoverIndex(null)}
          onKeyDown={onKeyDown}
        >
          {Array.from({ length: segments }, (_, index) => {
            const on = index < lit;
            const peak = on && index === lit - 1;
            const preview = !on && hoverIndex !== null && index < hoverIndex;
            return (
              <motion.span
                key={index}
                className={`ds-power-seg ${on ? "is-on" : ""} ${peak ? "is-peak" : ""} ${preview ? "is-preview" : ""}`}
                animate={{ scaleY: peak && dragging ? 1.18 : 1 }}
                transition={{ type: "spring", stiffness: 520, damping: 22 }}
                style={{ ["--seg" as string]: String(index / Math.max(1, segments - 1)) }}
              />
            );
          })}
        </div>
        <button
          type="button"
          className="ds-power-step"
          aria-label={`Increase ${props.label}`}
          disabled={props.disabled}
          onClick={() => commit(value + step)}
        >
          +
        </button>
      </div>
    </div>
  );
}

/** Compact read-only mini power bars for overview pods. */
export function MiniPowerBars(props: { values: number[]; segments?: number }) {
  const segments = props.segments ?? 8;
  return (
    <span className="ds-minipower" aria-hidden="true">
      {props.values.map((value, row) => {
        const lit = Math.round((Math.max(0, Math.min(100, value)) / 100) * segments);
        return (
          <span className="ds-minipower-row" key={row}>
            {Array.from({ length: segments }, (_, index) => (
              <span key={index} className={`ds-minipower-seg ${index < lit ? "is-on" : ""}`} />
            ))}
          </span>
        );
      })}
    </span>
  );
}
