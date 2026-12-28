/**
 * EvilCharts-style chart components (https://evilcharts.com, MIT License,
 * Copyright (c) 2026 Gurbinder). DevSpace does not use Tailwind, so the
 * EvilCharts visual language — hairline dashed grids, thin strokes, soft
 * outer glow, dotted series, gradient / clipped areas, monospace tick labels,
 * and glassy tooltips — is re-implemented on Recharts (dev-box widgets) and
 * Apache ECharts (dense admin telemetry), colored from the theme tokens.
 */
import { useId, type CSSProperties, type ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { colorWithAlpha } from "./chart-utils.js";

export type ChartSeries = {
  key: string;
  label: string;
  /** CSS color. Defaults cycle through the theme chart tokens. */
  color?: string;
};

export type ChartDatum = Record<string, string | number>;

const TOKEN_COLORS = [
  "var(--ds-chart-1)",
  "var(--ds-chart-2)",
  "var(--ds-chart-3)",
  "var(--ds-chart-4)",
  "var(--ds-chart-5)",
];

function seriesColor(series: ChartSeries, index: number): string {
  return series.color ?? TOKEN_COLORS[index % TOKEN_COLORS.length] ?? "var(--ds-accent)";
}

function radialArcLength(value: number, circumference: number, strokeWidth: number): number {
  const clamped = Math.max(0, Math.min(100, value)) / 100;
  const arc = circumference * clamped;
  return Math.max(0, arc - strokeWidth * clamped);
}

function useUid() {
  return "c" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
}

type TooltipEntry = { name?: string | number; value?: string | number | Array<string | number>; color?: string; dataKey?: string | number };

function EvilTooltip(props: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string | number;
  unit?: string;
  series: ChartSeries[];
}) {
  if (!props.active || !props.payload || props.payload.length === 0) return null;
  return (
    <div className="ec-tooltip">
      {props.label !== undefined ? <div className="ec-tooltip-label">{String(props.label)}</div> : null}
      {props.payload.map((entry, index) => {
        const key = String(entry.dataKey ?? entry.name ?? index);
        const meta = props.series.find((s) => s.key === key);
        return (
          <div className="ec-tooltip-row" key={key}>
            <span className="ec-tooltip-dot" style={{ background: entry.color ?? seriesColor(meta ?? { key, label: key }, index) }} />
            <span className="ec-tooltip-name">{meta?.label ?? String(entry.name ?? key)}</span>
            <span className="ec-tooltip-value">
              {String(entry.value ?? "")}
              {props.unit ?? ""}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function ChartLegend(props: { series: ChartSeries[] }) {
  if (props.series.length < 2) return null;
  return (
    <div className="ec-legend">
      {props.series.map((series, index) => (
        <span className="ec-legend-item" key={series.key}>
          <span className="ec-legend-swatch" style={{ background: seriesColor(series, index) }} />
          {series.label}
        </span>
      ))}
    </div>
  );
}

export function ChartFrame(props: { height?: number; children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div className={`ec-frame ${props.className ?? ""}`} style={{ height: props.height ?? 200, minHeight: 0, ...props.style }}>
      {props.children}
    </div>
  );
}

const axisTick = { fill: "var(--ds-text-3)", fontSize: 10, fontFamily: "var(--ds-font-mono)" } as const;

type CartesianProps = {
  data: ChartDatum[];
  xKey: string;
  series: ChartSeries[];
  height?: number;
  unit?: string;
  yDomain?: [number | "auto", number | "auto"];
  showYAxis?: boolean;
};

/** EvilCharts glowing line chart. */
export function GlowingLineChart(props: CartesianProps & { glow?: boolean }) {
  return (
    <ChartFrame height={props.height}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={props.data} margin={{ top: 10, right: 8, bottom: 0, left: props.showYAxis ? -14 : 0 }}>
          <CartesianGrid vertical={false} stroke="var(--ds-line)" strokeDasharray="3 3" />
          <XAxis dataKey={props.xKey} tickLine={false} axisLine={false} tick={axisTick} dy={6} minTickGap={16} />
          {props.showYAxis ? (
            <YAxis tickLine={false} axisLine={false} tick={axisTick} domain={props.yDomain} width={44} />
          ) : null}
          <Tooltip
            cursor={{ stroke: "var(--ds-line-strong)", strokeDasharray: "3 3" }}
            content={<EvilTooltip series={props.series} unit={props.unit} />}
          />
          {props.series.map((series, index) => (
            <Line
              key={series.key}
              type="monotone"
              dataKey={series.key}
              stroke={seriesColor(series, index)}
              strokeWidth={props.glow ? 2 : 1.6}
              strokeOpacity={props.glow ? 1 : 0.92}
              dot={false}
              activeDot={{ r: 3.5, strokeWidth: 0, fill: seriesColor(series, index) }}
              isAnimationActive={false}
              animationDuration={0}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

/** EvilCharts dotted line chart. */
export function DottedLineChart(props: CartesianProps) {
  return (
    <ChartFrame height={props.height}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={props.data} margin={{ top: 10, right: 8, bottom: 0, left: props.showYAxis ? -14 : 0 }}>
          <CartesianGrid vertical={false} stroke="var(--ds-line)" strokeDasharray="3 3" />
          <XAxis dataKey={props.xKey} tickLine={false} axisLine={false} tick={axisTick} dy={6} minTickGap={16} />
          {props.showYAxis ? <YAxis tickLine={false} axisLine={false} tick={axisTick} domain={props.yDomain} width={44} /> : null}
          <Tooltip
            cursor={{ stroke: "var(--ds-line-strong)", strokeDasharray: "3 3" }}
            content={<EvilTooltip series={props.series} unit={props.unit} />}
          />
          {props.series.map((series, index) => (
            <Line
              key={series.key}
              type="monotone"
              dataKey={series.key}
              stroke={seriesColor(series, index)}
              strokeWidth={2.4}
              strokeDasharray="0.5 6"
              strokeLinecap="round"
              dot={false}
              activeDot={{ r: 3.5, strokeWidth: 0 }}
              animationDuration={700}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

/** EvilCharts gradient area chart with a soft vertical fade. */
export function GradientAreaChart(props: CartesianProps) {
  const uid = useUid();
  return (
    <ChartFrame height={props.height}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={props.data} margin={{ top: 10, right: 8, bottom: 0, left: props.showYAxis ? -14 : 0 }}>
          <defs>
            {props.series.map((series, index) => (
              <linearGradient key={series.key} id={`${uid}-area-${index}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={seriesColor(series, index)} stopOpacity={0.45} />
                <stop offset="100%" stopColor={seriesColor(series, index)} stopOpacity={0.02} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid vertical={false} stroke="var(--ds-line)" strokeDasharray="3 3" />
          <XAxis dataKey={props.xKey} tickLine={false} axisLine={false} tick={axisTick} dy={6} minTickGap={16} />
          {props.showYAxis ? <YAxis tickLine={false} axisLine={false} tick={axisTick} domain={props.yDomain} width={44} /> : null}
          <Tooltip
            cursor={{ stroke: "var(--ds-line-strong)", strokeDasharray: "3 3" }}
            content={<EvilTooltip series={props.series} unit={props.unit} />}
          />
          {props.series.map((series, index) => (
            <Area
              key={series.key}
              type="monotone"
              dataKey={series.key}
              stroke={seriesColor(series, index)}
              strokeWidth={1.6}
              fill={`url(#${uid}-area-${index})`}
              dot={false}
              activeDot={{ r: 3.5, strokeWidth: 0 }}
              isAnimationActive={false}
              animationDuration={0}
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

/** EvilCharts clipped area chart: dotted fill clipped by the area shape, solid glowing stroke. */
export function ClippedAreaChart(props: CartesianProps) {
  const uid = useUid();
  return (
    <ChartFrame height={props.height}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={props.data} margin={{ top: 10, right: 8, bottom: 0, left: props.showYAxis ? -14 : 0 }}>
          <defs>
            <pattern id={`${uid}-dots`} width="6" height="6" patternUnits="userSpaceOnUse">
              <circle cx="1.5" cy="1.5" r="1.1" fill="var(--ds-accent)" fillOpacity="0.75" />
            </pattern>
            {props.series.map((series, index) => (
              <linearGradient key={series.key} id={`${uid}-fade-${index}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fff" stopOpacity="1" />
                <stop offset="100%" stopColor="#fff" stopOpacity="0.05" />
              </linearGradient>
            ))}
            {props.series.map((series, index) => (
              <mask key={series.key} id={`${uid}-mask-${index}`}>
                <rect width="100%" height="100%" fill={`url(#${uid}-fade-${index})`} />
              </mask>
            ))}
          </defs>
          <CartesianGrid vertical={false} stroke="var(--ds-line)" strokeDasharray="3 3" />
          <XAxis dataKey={props.xKey} tickLine={false} axisLine={false} tick={axisTick} dy={6} minTickGap={16} />
          {props.showYAxis ? <YAxis tickLine={false} axisLine={false} tick={axisTick} domain={props.yDomain} width={44} /> : null}
          <Tooltip
            cursor={{ stroke: "var(--ds-line-strong)", strokeDasharray: "3 3" }}
            content={<EvilTooltip series={props.series} unit={props.unit} />}
          />
          {props.series.map((series, index) => (
            <Area
              key={`fill-${series.key}`}
              type="monotone"
              dataKey={series.key}
              stroke="none"
              fill={`url(#${uid}-dots)`}
              mask={index === 0 ? undefined : undefined}
              isAnimationActive={false}
            />
          ))}
          {props.series.map((series, index) => (
            <Area
              key={series.key}
              type="monotone"
              dataKey={series.key}
              stroke={seriesColor(series, index)}
              strokeWidth={1.6}
              fill="none"
              dot={false}
              isAnimationActive={false}
              animationDuration={0}
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

/** EvilCharts glowing bar chart with rounded tops and a vertical gradient. */
export function GlowingBarChart(props: CartesianProps & { layout?: "vertical" | "horizontal" }) {
  const uid = useUid();
  return (
    <ChartFrame height={props.height}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={props.data}
          margin={{ top: 10, right: 8, bottom: 0, left: props.showYAxis ? -14 : 0 }}
          barCategoryGap="28%"
        >
          <defs>
            {props.series.map((series, index) => (
              <linearGradient key={series.key} id={`${uid}-bar-${index}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={seriesColor(series, index)} stopOpacity={1} />
                <stop offset="100%" stopColor={seriesColor(series, index)} stopOpacity={0.35} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid vertical={false} stroke="var(--ds-line)" strokeDasharray="3 3" />
          <XAxis dataKey={props.xKey} tickLine={false} axisLine={false} tick={axisTick} dy={6} minTickGap={8} />
          {props.showYAxis ? <YAxis tickLine={false} axisLine={false} tick={axisTick} domain={props.yDomain} width={44} /> : null}
          <Tooltip cursor={{ fill: "var(--ds-surface-soft)" }} content={<EvilTooltip series={props.series} unit={props.unit} />} />
          {props.series.map((series, index) => (
            <Bar
              key={series.key}
              dataKey={series.key}
              fill={`url(#${uid}-bar-${index})`}
              radius={[3, 3, 0, 0]}
              isAnimationActive={false}
              animationDuration={0}
              maxBarSize={26}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

/** EvilCharts radial meter: concentric glowing arcs, one per item, with a centered readout. */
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

/** Day-by-hour activity as a 24-hour rhythm, not a raw heatmap grid. */
export function ActivityRhythmChart(props: {
  days: Array<{ day: string; hours: number[] }>;
  height?: number;
}) {
  const uid = useUid();
  const hours = Array.from({ length: 24 }, (_, hour) => {
    const row: ChartDatum = { hour: String(hour).padStart(2, "0") };
    for (const day of props.days) row[day.day] = day.hours[hour] ?? 0;
    return row;
  });
  const peak = props.days.reduce(
    (best, day) => {
      day.hours.forEach((value, hour) => {
        if (value > best.value) best = { day: day.day, hour, value };
      });
      return best;
    },
    { day: "—", hour: 0, value: 0 },
  );
  const series = props.days.map((day, index) => ({
    key: day.day,
    label: day.day,
    color: TOKEN_COLORS[index % TOKEN_COLORS.length],
  }));
  return (
    <div className="ds-rhythm">
      <div className="ds-rhythm-peak">
        <span>Peak</span>
        <strong>
          {peak.day} {String(peak.hour).padStart(2, "0")}:00
        </strong>
      </div>
      <ChartFrame height={props.height ?? 220}>
        <ResponsiveContainer width="100%" height="100%">
          <RadarChart data={hours} outerRadius="70%">
            <PolarGrid stroke="var(--ds-line)" gridType="circle" />
            <PolarAngleAxis dataKey="hour" tick={axisTick} />
            <PolarRadiusAxis tick={false} axisLine={false} />
            <Tooltip content={<EvilTooltip series={series} />} />
            {series.map((item, index) => (
              <Radar
                key={item.key}
                dataKey={item.key}
                stroke={seriesColor(item, index)}
                strokeWidth={index === 0 ? 1.8 : 1.2}
                fill={seriesColor(item, index)}
                fillOpacity={0.08}
                dot={false}
              />
            ))}
          </RadarChart>
        </ResponsiveContainer>
      </ChartFrame>
    </div>
  );
}

/** EvilCharts radar telemetry chart. */
export function RadarTelemetryChart(props: {
  data: ChartDatum[];
  axisKey: string;
  series: ChartSeries[];
  height?: number;
}) {
  const uid = useUid();
  return (
    <ChartFrame height={props.height ?? 220}>
      <ResponsiveContainer width="100%" height="100%">
        <RadarChart data={props.data} outerRadius="72%">
          <PolarGrid stroke="var(--ds-line)" gridType="polygon" />
          <PolarAngleAxis dataKey={props.axisKey} tick={axisTick} />
          <PolarRadiusAxis tick={false} axisLine={false} domain={[0, 100]} />
          <Tooltip content={<EvilTooltip series={props.series} />} />
          {props.series.map((series, index) => (
            <Radar
              key={series.key}
              dataKey={series.key}
              stroke={seriesColor(series, index)}
              strokeWidth={1.5}
              fill={seriesColor(series, index)}
              fillOpacity={index === 0 ? 0.22 : 0.1}
              dot={{ r: 2, fill: seriesColor(series, index), strokeWidth: 0 }}
            />
          ))}
        </RadarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

/** Tiny inline sparkline for status popovers and table rows. */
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
