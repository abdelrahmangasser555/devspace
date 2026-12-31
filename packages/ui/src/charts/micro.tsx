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
  const uid = useUid();
  const size = props.size ?? 168;
  const stroke = 7;
  const gap = 5;
  return (
    <div className="ec-radial" style={{ width: size, height: size }}>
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

export function MicroSparkline(props: { values: number[]; width?: number; height?: number; color?: string }) {
  const width = props.width ?? 72;
  const height = props.height ?? 20;
  const values = props.values.length ? props.values : [0];
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const pts = values.map((value, index) => {
    const x = values.length === 1 ? width / 2 : (index / (values.length - 1)) * width;
    const y = height - ((value - min) / span) * (height - 2) - 1;
    return { x, y };
  });
  const plot = values.length === 1 ? [pts[0]!, { x: width, y: pts[0]!.y }] : pts;
  const points = plot.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" style={{ display: "block" }}>
      <polyline points={points} fill="none" stroke={props.color ?? "var(--ds-accent)"} strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}
