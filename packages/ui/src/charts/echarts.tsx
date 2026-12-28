import { useEffect, useMemo, useRef } from "react";
import * as echarts from "echarts/core";
import { BarChart as EBarChart, LineChart as ELineChart, RadarChart as ERadarChart } from "echarts/charts";
import { GridComponent, LegendComponent, RadarComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { colorWithAlpha, readToken } from "./chart-utils.js";

echarts.use([
  EBarChart,
  ELineChart,
  ERadarChart,
  GridComponent,
  LegendComponent,
  RadarComponent,
  TooltipComponent,
  CanvasRenderer,
]);

export type EChartsTelemetrySeries = {
  name: string;
  data: number[];
  color?: string;
  kind?: "line" | "bar";
  area?: boolean;
};

/**
 * Apache ECharts live telemetry wrapper in the EvilCharts aesthetic.
 * Kept in a separate module so dev-box builds do not bundle ECharts.
 */
export function EChartsTelemetry(props: {
  categories: string[];
  series: EChartsTelemetrySeries[];
  height?: number;
  unit?: string;
  yMax?: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const option = useMemo(() => {
    const text3 = readToken("--ds-text-3", "#7C8392");
    const line = "rgba(255,255,255,0.08)";
    const mono = readToken("--ds-font-mono", "monospace");
    const surface = readToken("--ds-bg-raise", "#0B0D12");
    const text = readToken("--ds-text", "#F2F4F8");
    const defaults = [
      readToken("--ds-chart-1", "var(--ds-accent, #FF1E3C)"),
      readToken("--ds-chart-2", "#E6E9EF"),
      readToken("--ds-chart-3", "#8A92A3"),
      readToken("--ds-chart-4", "#FF7A59"),
    ];
    return {
      animationDuration: 500,
      animationDurationUpdate: 600,
      grid: { left: 36, right: 12, top: 16, bottom: 24 },
      tooltip: {
        trigger: "axis",
        backgroundColor: surface,
        borderColor: "rgba(255,255,255,0.1)",
        borderWidth: 1,
        padding: [8, 10],
        textStyle: { color: text, fontFamily: mono, fontSize: 11 },
        axisPointer: { type: "line", lineStyle: { color: "rgba(255,255,255,0.18)", type: "dashed" } },
        valueFormatter: (value: unknown) => `${String(value)}${props.unit ?? ""}`,
      },
      xAxis: {
        type: "category",
        data: props.categories,
        boundaryGap: props.series.some((s) => s.kind === "bar"),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: text3, fontFamily: mono, fontSize: 10 },
      },
      yAxis: {
        type: "value",
        max: props.yMax,
        splitLine: { lineStyle: { color: line, type: "dashed" } },
        axisLabel: { color: text3, fontFamily: mono, fontSize: 10 },
      },
      series: props.series.map((series, index) => {
        const color = series.color ?? defaults[index % defaults.length] ?? "var(--ds-accent, #FF1E3C)";
        if (series.kind === "bar") {
          return {
            name: series.name,
            type: "bar",
            data: series.data,
            barMaxWidth: 14,
            itemStyle: {
              borderRadius: [2, 2, 0, 0],
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color },
                { offset: 1, color: colorWithAlpha(color, 0.32) },
              ]),
            },
          };
        }
        return {
          name: series.name,
          type: "line",
          data: series.data,
          smooth: 0.35,
          showSymbol: false,
          lineStyle: { width: 1.6, color, shadowBlur: 10, shadowColor: color },
          itemStyle: { color },
          areaStyle: series.area
            ? {
                color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                  { offset: 0, color: colorWithAlpha(color, 0.4) },
                  { offset: 1, color: colorWithAlpha(color, 0.04) },
                ]),
              }
            : undefined,
        };
      }),
    };
  }, [props.categories, props.series, props.unit, props.yMax]);

  useEffect(() => {
    if (!ref.current) return;
    const chart = echarts.init(ref.current, undefined, { renderer: "canvas" });
    chartRef.current = chart;
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(ref.current);
    return () => {
      observer.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    chartRef.current?.setOption(option, { notMerge: false, lazyUpdate: true });
  }, [option]);

  return <div ref={ref} className="ec-frame" style={{ height: props.height ?? 220, width: "100%" }} />;
}