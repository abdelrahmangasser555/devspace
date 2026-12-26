import { useEffect, useState } from "react";
import { MicroSparkline, RadialMeterChart } from "../charts/index.js";
import { G3CodeLogo, OpenBotLogo } from "../icons/apps/index.js";
import type { DesktopWidgetInstance } from "../config/types.js";
import type { WidgetDefinition, WidgetRenderContext } from "./types.js";

function Head(props: { title: string; meta?: string }) {
  return (
    <div className="ds-widget-head">
      <span className="ds-widget-title">{props.title}</span>
      {props.meta ? <span className="ds-widget-meta">{props.meta}</span> : null}
    </div>
  );
}

function fmtMinutes(min: number) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
}

function WorkActivity({ data }: WidgetRenderContext) {
  const series = data.activity && data.activity.length > 1 ? data.activity : [2, 4, 3, 6, 5, 8, 7, 9, 6, 10, 8, 11];
  const minutes = data.activeMinutesToday ?? Math.round(series.reduce((a, b) => a + b, 0) * 3.2);
  const streak = data.focusStreakDays ?? 4;
  const repos = data.workspaces?.slice(0, 3) ?? [];
  return (
    <div className="ds-widget-body">
      <Head title="Work activity" meta="today" />
      <div className="ds-widget-hero">
        <strong>{fmtMinutes(minutes)}</strong>
        <span>active coding</span>
      </div>
      <div className="ds-widget-spark">
        <MicroSparkline values={series} width={220} />
      </div>
      <div className="ds-widget-rows">
        <div className="ds-kv"><span>Focus streak</span><strong>{streak} days</strong></div>
        {repos.length ? (
          repos.map((w) => (
            <div className="ds-kv" key={w.id}><span>{w.name}</span><strong>{w.branch ?? "main"}</strong></div>
          ))
        ) : (
          <div className="ds-kv"><span>Active branch</span><strong>main</strong></div>
        )}
      </div>
    </div>
  );
}

function AiConsumption({ data }: WidgetRenderContext) {
  const subs = data.subscriptions ?? [];
  const pooled = subs.length ? Math.round(subs.reduce((s, x) => s + x.remainingPercent, 0) / subs.length) : 0;
  return (
    <div className="ds-widget-body">
      <Head title="AI consumption" meta="remaining" />
      <div className="ds-widget-consumption">
        <RadialMeterChart
          size={104}
          items={subs.length ? subs.map((s) => ({ label: s.label, value: s.remainingPercent })) : [{ label: "none", value: 0 }]}
          centerValue={`${pooled}%`}
          centerLabel="pooled"
        />
        <div className="ds-widget-bars">
          {subs.map((s) => (
            <div className="ds-widget-bar" key={s.provider}>
              <div className="ds-widget-bar-label"><span>{s.label}</span><strong>{s.remainingPercent}%</strong></div>
              <span className="ds-widget-bar-track"><span style={{ width: `${Math.max(0, Math.min(100, s.remainingPercent))}%` }} /></span>
            </div>
          ))}
          {subs.length === 0 ? <div className="ds-muted">No allowance data yet</div> : null}
        </div>
      </div>
    </div>
  );
}

function QuickLaunch({ data, openApp }: WidgetRenderContext) {
  const recent = data.workspaces?.slice(0, 3) ?? [];
  return (
    <div className="ds-widget-body">
      <Head title="Quick launch" />
      <div className="ds-widget-launch">
        <button type="button" className="ds-widget-launch-btn" onClick={() => openApp("g3-code")} aria-label="Launch G3 Code">
          <G3CodeLogo size={34} />
          <span>G3 Code</span>
        </button>
        <button type="button" className="ds-widget-launch-btn" onClick={() => openApp("openbot")} aria-label="Launch OpenBot">
          <OpenBotLogo size={34} />
          <span>OpenBot</span>
        </button>
      </div>
      <div className="ds-widget-rows">
        {recent.length ? (
          recent.map((w) => (
            <button type="button" className="ds-widget-link" key={w.id} onClick={() => openApp("explorer")}>
              <span>{w.name}</span><strong>{w.branch ?? ""}</strong>
            </button>
          ))
        ) : (
          <button type="button" className="ds-widget-link" onClick={() => openApp("explorer")}>
            <span>Open Explorer</span><strong>→</strong>
          </button>
        )}
      </div>
    </div>
  );
}

function DevBoxHealth({ data }: WidgetRenderContext) {
  const h = data.health;
  const cpu = h?.cpuPercent ?? null;
  const mem = h?.memoryPercent ?? null;
  const gw = h?.gatewayMs ?? null;
  return (
    <div className="ds-widget-body">
      <Head title="DevBox health" meta={h?.status ?? "online"} />
      <div className="ds-widget-gauges">
        {[
          { label: "CPU", value: cpu, unit: "%" },
          { label: "RAM", value: mem, unit: "%" },
        ].map((g) => (
          <div className="ds-widget-gauge" key={g.label}>
            <svg viewBox="0 0 44 44" aria-hidden="true">
              <circle cx="22" cy="22" r="18" fill="none" stroke="var(--ds-line-strong)" strokeWidth="3" />
              <circle
                cx="22" cy="22" r="18" fill="none" stroke="var(--ds-accent)" strokeWidth="3" strokeLinecap="round"
                strokeDasharray={`${((g.value ?? 0) / 100) * 113} 113`} transform="rotate(-90 22 22)"
              />
            </svg>
            <strong>{g.value === null ? "—" : `${Math.round(g.value)}${g.unit}`}</strong>
            <span>{g.label}</span>
          </div>
        ))}
        <div className="ds-widget-gauge">
          <strong className="ds-widget-gauge-big">{gw === null ? "—" : `${gw}`}</strong>
          <span>gateway ms</span>
        </div>
      </div>
    </div>
  );
}

type NoteConfig = { text?: string; items?: Array<{ text: string; done: boolean }> };

function FocusNote({ instance, updateConfig }: WidgetRenderContext) {
  const cfg = (instance.config ?? {}) as NoteConfig;
  const [text, setText] = useState(cfg.text ?? "");
  const [draft, setDraft] = useState("");
  const items = cfg.items ?? [];
  useEffect(() => setText(cfg.text ?? ""), [cfg.text]);
  return (
    <div className="ds-widget-body ds-widget-note">
      <Head title="Focus note" />
      <textarea
        className="ds-widget-note-text"
        aria-label="Focus note"
        placeholder="What matters today?"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => updateConfig({ text })}
        onPointerDown={(e) => e.stopPropagation()}
      />
      <ul className="ds-widget-checklist">
        {items.map((item, index) => (
          <li key={index}>
            <button
              type="button"
              className={`ds-widget-check ${item.done ? "is-done" : ""}`}
              aria-label={item.done ? "Mark not done" : "Mark done"}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => updateConfig({ items: items.map((it, i) => (i === index ? { ...it, done: !it.done } : it)) })}
            >
              {item.done ? "✓" : ""}
            </button>
            <span className={item.done ? "is-done" : ""}>{item.text}</span>
          </li>
        ))}
      </ul>
      <input
        className="ds-widget-note-add"
        aria-label="Add checklist item"
        placeholder="+ add item"
        value={draft}
        onPointerDown={(e) => e.stopPropagation()}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && draft.trim()) {
            updateConfig({ items: [...items, { text: draft.trim(), done: false }] });
            setDraft("");
          }
        }}
      />
    </div>
  );
}

function FleetPulse({ data, openApp }: WidgetRenderContext) {
  const f = data.fleet;
  return (
    <div className="ds-widget-body">
      <Head title="Fleet health pulse" meta={f ? `${f.online}/${f.total} online` : "—"} />
      <div className="ds-widget-stats">
        <div><span>Online PCs</span><strong>{f ? `${f.online}/` : ""}{f?.total ?? "—"}</strong></div>
        <div><span>Peak temp</span><strong>{f?.peakTempC ?? "—"}<em>°C</em></strong></div>
        <div><span>Power</span><strong>{f?.watts ?? "—"}<em>W</em></strong></div>
        <div><span>Active pods</span><strong>{f?.activePods ?? "—"}</strong></div>
      </div>
      <button type="button" className="ds-widget-link" onPointerDown={(e) => e.stopPropagation()} onClick={() => openApp("cluster")}>
        <span>Open Cluster</span><strong>→</strong>
      </button>
    </div>
  );
}

function ActiveUsersCost({ data, openApp }: WidgetRenderContext) {
  const u = data.users;
  return (
    <div className="ds-widget-body">
      <Head title="Active users & cost" />
      <div className="ds-widget-hero">
        <strong>{u ? u.active : "—"}</strong>
        <span>of {u?.total ?? "—"} users active</span>
      </div>
      <div className="ds-widget-rows">
        <div className="ds-kv"><span>Monthly burn</span><strong>{u?.monthlyCostUsd === null || u?.monthlyCostUsd === undefined ? "—" : `$${u.monthlyCostUsd.toFixed(2)}`}</strong></div>
      </div>
      <button type="button" className="ds-widget-link" onPointerDown={(e) => e.stopPropagation()} onClick={() => openApp("users")}>
        <span>Manage users</span><strong>→</strong>
      </button>
    </div>
  );
}

export const WIDGET_REGISTRY: Record<string, WidgetDefinition> = {
  "work-activity": {
    type: "work-activity",
    name: "Work Activity",
    description: "Active coding time, branches, focus streak",
    surfaces: ["dev-box"],
    defaultSize: { w: 300, h: 250 },
    minSize: { w: 240, h: 200 },
    maxSize: { w: 520, h: 420 },
    render: (ctx) => <WorkActivity {...ctx} />,
  },
  "ai-consumption": {
    type: "ai-consumption",
    name: "AI Consumption",
    description: "Pooled allowance ring and provider bars",
    surfaces: ["dev-box", "admin"],
    defaultSize: { w: 340, h: 210 },
    minSize: { w: 280, h: 180 },
    maxSize: { w: 560, h: 360 },
    render: (ctx) => <AiConsumption {...ctx} />,
  },
  "quick-launch": {
    type: "quick-launch",
    name: "Quick Launch",
    description: "Launch G3 Code or OpenBot, jump to workspaces",
    surfaces: ["dev-box"],
    defaultSize: { w: 280, h: 230 },
    minSize: { w: 220, h: 190 },
    maxSize: { w: 460, h: 400 },
    render: (ctx) => <QuickLaunch {...ctx} />,
  },
  "devbox-health": {
    type: "devbox-health",
    name: "DevBox Health",
    description: "CPU, RAM and gateway latency",
    surfaces: ["dev-box"],
    defaultSize: { w: 300, h: 180 },
    minSize: { w: 240, h: 160 },
    maxSize: { w: 480, h: 320 },
    render: (ctx) => <DevBoxHealth {...ctx} />,
  },
  "focus-note": {
    type: "focus-note",
    name: "Focus Note",
    description: "Personal scratchpad and checklist",
    surfaces: ["dev-box", "admin"],
    defaultSize: { w: 280, h: 250 },
    minSize: { w: 220, h: 190 },
    maxSize: { w: 520, h: 460 },
    render: (ctx) => <FocusNote {...ctx} />,
  },
  "fleet-pulse": {
    type: "fleet-pulse",
    name: "Fleet Health Pulse",
    description: "Online PCs, peak temp, power, pods",
    surfaces: ["admin"],
    defaultSize: { w: 340, h: 210 },
    minSize: { w: 280, h: 180 },
    maxSize: { w: 560, h: 360 },
    render: (ctx) => <FleetPulse {...ctx} />,
  },
  "active-users-cost": {
    type: "active-users-cost",
    name: "Active Users & Cost",
    description: "Active users and monthly burn",
    surfaces: ["admin"],
    defaultSize: { w: 300, h: 210 },
    minSize: { w: 240, h: 180 },
    maxSize: { w: 500, h: 360 },
    render: (ctx) => <ActiveUsersCost {...ctx} />,
  },
};

export function listWidgets(surface: "dev-box" | "admin"): WidgetDefinition[] {
  return Object.values(WIDGET_REGISTRY).filter((w) => w.surfaces.includes(surface));
}

/** Starter layout placed on first launch (until the user customizes). */
export function defaultWidgetLayout(surface: "dev-box" | "admin", viewportWidth = 1280): DesktopWidgetInstance[] {
  const right = Math.max(24, viewportWidth - 24);
  if (surface === "admin") {
    return [
      { id: "w-fleet", type: "fleet-pulse", x: 28, y: 24, w: 340, h: 210 },
      { id: "w-users", type: "active-users-cost", x: right - 300, y: 24, w: 300, h: 210 },
      { id: "w-note", type: "focus-note", x: right - 280, y: 258, w: 280, h: 240 },
    ];
  }
  return [
    { id: "w-activity", type: "work-activity", x: 28, y: 24, w: 300, h: 250 },
    { id: "w-ai", type: "ai-consumption", x: right - 340, y: 24, w: 340, h: 210 },
    { id: "w-launch", type: "quick-launch", x: 28, y: 298, w: 280, h: 256 },
    { id: "w-note", type: "focus-note", x: right - 280, y: 258, w: 280, h: 240 },
  ];
}

/** Find a free-ish spot for a newly added widget. */
export function placeWidget(type: string, existing: DesktopWidgetInstance[], canvas: { w: number; h: number }): DesktopWidgetInstance {
  const def = WIDGET_REGISTRY[type];
  const size = def?.defaultSize ?? { w: 280, h: 200 };
  const step = 32;
  for (let y = 24; y + size.h <= canvas.h - 8; y += step) {
    for (let x = 24; x + size.w <= canvas.w - 8; x += step) {
      const overlaps = existing.some((w) => x < w.x + w.w + 8 && x + size.w + 8 > w.x && y < w.y + w.h + 8 && y + size.h + 8 > w.y);
      if (!overlaps) return { id: `w-${type}-${Date.now().toString(36)}`, type, x, y, w: size.w, h: size.h };
    }
  }
  const offset = (existing.length % 6) * 24;
  return { id: `w-${type}-${Date.now().toString(36)}`, type, x: 48 + offset, y: 48 + offset, w: size.w, h: size.h };
}

export function clampWidget(widget: DesktopWidgetInstance, canvas: { w: number; h: number }): DesktopWidgetInstance {
  const def = WIDGET_REGISTRY[widget.type];
  const min = def?.minSize ?? { w: 200, h: 150 };
  const max = def?.maxSize ?? { w: 600, h: 500 };
  const w = Math.max(min.w, Math.min(max.w, widget.w, canvas.w - 16));
  const h = Math.max(min.h, Math.min(max.h, widget.h, canvas.h - 16));
  const x = Math.max(8, Math.min(widget.x, canvas.w - w - 8));
  const y = Math.max(8, Math.min(widget.y, canvas.h - h - 8));
  return { ...widget, x, y, w, h };
}
