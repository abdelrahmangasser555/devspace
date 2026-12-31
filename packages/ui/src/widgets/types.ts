import type { ReactNode } from "react";
import type { DesktopSurface, DesktopWidgetInstance } from "../config/types.js";

/** Live data widgets can read. Supplied by each app from its real API calls. */
export type WidgetData = {
  userName?: string;
  region?: string;
  /** Provider allowance remaining, percent. */
  subscriptions?: Array<{ provider: string; label: string; remainingPercent: number }>;
  /** Activity series (oldest → newest), arbitrary units. */
  activity?: number[];
  activeMinutesToday?: number;
  focusStreakDays?: number;
  workspaces?: Array<{ id: string; name: string; branch?: string; status?: string }>;
  health?: { cpuPercent: number | null; memoryPercent: number | null; gatewayMs: number | null; status: string };
  fleet?: { online: number; total: number; peakTempC: number | null; watts: number | null; activePods: number | null };
  users?: { total: number; active: number; monthlyCostUsd: number | null };
  brain?: {
    folderName: string;
    projectCount: number;
    latestDigestDay: string | null;
    prs: number;
    workItems: number;
    moneyInMinor: number;
    moneyOutMinor: number;
    currency: string;
    nextItem: string | null;
  };
};

export type WidgetRenderContext = {
  data: WidgetData;
  instance: DesktopWidgetInstance;
  updateConfig: (patch: Record<string, unknown>) => void;
  openApp: (appId: string) => void;
  surface: DesktopSurface;
};

export type WidgetDefinition = {
  type: string;
  name: string;
  description: string;
  surfaces: DesktopSurface[];
  defaultSize: { w: number; h: number };
  minSize: { w: number; h: number };
  maxSize: { w: number; h: number };
  render: (ctx: WidgetRenderContext) => ReactNode;
};
