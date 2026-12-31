import { useId } from "react";

const TOKEN_COLORS = [
  "var(--ds-chart-1)",
  "var(--ds-chart-2)",
  "var(--ds-chart-3)",
  "var(--ds-chart-4)",
  "var(--ds-chart-5)",
];

function radialArcLength(value: number, circumference: number, strokeWidth: number): number {
  const clamped = Math.max(0, Math.min(100, value)) / 100;
  const arc = circumference * clamped;
  return Math.max(0, arc - strokeWidth * clamped);
}

function useUid() {
  return "c" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
}

export function RadialMeterChart(props: {
  items: Array<{ label: string; value: number; color?: string }>;
  centerValue?: string;
  centerLabel?: string;
  size?: number;
}) {
  const size = props.size ?? 168;
  const compact = size <= 116;
  const stroke = compact ? 4.5 : 7;
  const gap = compact ? 3.5 : 5;
  const summary = props.items
    .map((item) => `${item.label}: ${Math.round(Math.max(0, Math.min(100, item.value)))}%`)
    .join(", ");
  const ariaLabel = [props.centerLabel, props.centerValue, summary].filter(Boolean).join(" — ");

  return (
    <div
      className={compact ? "ec-radial is-compact" : "ec-radial"}
      style={{ width: size, height: size }}
      role="img"
      aria-label={ariaLabel || "Allowance radial meter"}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          {props.items.map((item, index) => {
            const radius = size / 2 - stroke / 2 - 2 - index * (stroke + gap);
            if (radius <= 4) return null;
            const circumference = 2 * Math.PI * radius;
            const value = Math.max(0, Math.min(100, item.value));
            const arc = radialArcLength(value, circumference, stroke);
            const color = item.color ?? TOKEN_COLORS[index % TOKEN_COLORS.length];
            return (
              <g key={item.label}>
                <circle
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="none"
                  stroke="var(--ds-line)"
                  strokeWidth={stroke}
                  strokeDasharray="1.5 3"
                />
                <circle
                  className="ec-radial-arc"
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="none"
                  stroke={color}
                  strokeWidth={stroke}
                  strokeLinecap="round"
                  strokeDasharray={`${arc} ${circumference}`}
                />
              </g>
            );
          })}
        </g>
      </svg>
      <div className="ec-radial-center">
        {props.centerValue ? <strong>{props.centerValue}</strong> : null}
        {props.centerLabel ? <span>{props.centerLabel}</span> : null}
      </div>
    </div>
  );
}

export function MicroSparkline(props: {
  values: number[];
  width?: number;
  height?: number;
  color?: string;
  label?: string;
}) {
  const uid = useUid();
  const width = props.width ?? 72;
  const height = props.height ?? 20;
  const values = props.values.length ? props.values : [0];
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const padY = 2.5;
  const pts = values.map((value, index) => {
    const x = values.length === 1 ? width / 2 : (index / (values.length - 1)) * (width - 4) + 2;
    const y = height - padY - ((value - min) / span) * (height - padY * 2);
    return { x, y };
  });
  const plot = values.length === 1 ? [pts[0]!, { x: width - 2, y: pts[0]!.y }] : pts;
  const points = plot.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const last = plot[plot.length - 1]!;
  const areaPoints = `${plot[0]!.x.toFixed(1)},${(height - 1).toFixed(1)} ${points} ${last.x.toFixed(1)},${(height - 1).toFixed(1)}`;
  const strokeColor = props.color ?? "var(--ds-accent)";

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role={props.label ? "img" : undefined}
      aria-label={props.label}
      aria-hidden={props.label ? undefined : true}
      style={{ display: "block" }}
    >
      <defs>
        <linearGradient id={`${uid}-fill`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      <line
        x1="2"
        y1={height - 1}
        x2={width - 2}
        y2={height - 1}
        stroke="var(--ds-line)"
        strokeWidth="1"
        strokeDasharray="2 3"
      />
      <polygon points={areaPoints} fill={`url(#${uid}-fill)`} />
      <polyline
        points={points}
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.6"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle cx={last.x} cy={last.y} r="2.2" fill={strokeColor} />
    </svg>
  );
}
