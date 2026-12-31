import { useEffect, useState } from "react";
import { MicroSparkline, RadialMeterChart } from "../charts/micro.js";
import { BrainLogo, DevsistLogo, G3CodeLogo } from "../icons/apps/index.js";
import { useDesktopTheme } from "../theme/DesktopThemeProvider.js";
import type { DesktopWidgetInstance } from "../config/types.js";
import type { WidgetDefinition, WidgetRenderContext } from "./types.js";

type WidgetMode = "gaming" | "sketchbook" | "studio";

function useWidgetMode(): WidgetMode {
  const { theme } = useDesktopTheme();
  if (theme.id === "sketchbook" || theme.id === "studio") return theme.id;
  return "gaming";
}

function WidgetHead(props: { mode: WidgetMode; code: string; title: string; meta?: string; live?: boolean }) {
  if (props.mode === "gaming") {
    return (
      <div className="ds-widget-head ds-wg-hud-head">
        <div className="ds-wg-hud-left">
          {props.live ? <span className="ds-wg-pulse" aria-hidden="true" /> : null}
          <span className="ds-wg-code">{props.code}</span>
          <span className="ds-widget-title">{props.title}</span>
        </div>
        {props.meta ? <span className="ds-widget-meta">{props.meta}</span> : null}
      </div>
    );
  }
  if (props.mode === "sketchbook") {
    return (
      <div className="ds-widget-head ds-wg-sketch-head">
        <span className="ds-widget-title">{props.title}</span>
        {props.meta ? <span className="ds-widget-meta ds-wg-sketch-tag">{props.meta}</span> : null}
      </div>
    );
  }
  return (
    <div className="ds-widget-head ds-wg-studio-head">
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
  const mode = useWidgetMode();
  const series = data.activity && data.activity.length > 1 ? data.activity : [2, 4, 3, 6, 5, 8, 7, 9, 6, 10, 8, 11];
  const minutes = data.activeMinutesToday ?? Math.round(series.reduce((a, b) => a + b, 0) * 3.2);
  const streak = data.focusStreakDays ?? 4;
  const repos = data.workspaces?.slice(0, 3) ?? [];

  if (mode === "gaming") {
    return (
      <div className="ds-widget-body ds-wg-gaming">
        <WidgetHead mode={mode} code="SYS//01" title="Work activity" meta="LIVE" live />
        <div className="ds-wg-hud-hero">
          <div className="ds-widget-hero">
            <strong>{fmtMinutes(minutes)}</strong>
            <span>ACTIVE</span>
          </div>
          <span className="ds-wg-hud-chip">STRK {String(streak).padStart(2, "0")}D</span>
        </div>
        <div className="ds-widget-spark ds-wg-scope">
          <MicroSparkline values={series} width={220} height={28} />
        </div>
        <div className="ds-widget-rows ds-wg-hud-rows">
          {repos.length ? (
            repos.map((w) => (
              <div className="ds-kv ds-wg-hud-kv" key={w.id}>
                <span>&gt; {w.name}</span>
                <strong>[{w.branch ?? "main"}]</strong>
              </div>
            ))
          ) : (
            <div className="ds-kv ds-wg-hud-kv">
              <span>&gt; active branch</span>
              <strong>[main]</strong>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (mode === "sketchbook") {
    return (
      <div className="ds-widget-body ds-wg-sketch">
        <WidgetHead mode={mode} code="01" title="Work activity" meta="today" />
        <div className="ds-wg-sketch-hero">
          <strong className="ds-wg-sketch-num">{fmtMinutes(minutes)}</strong>
          <span className="ds-wg-sketch-note">{streak}-day streak!</span>
        </div>
        <div className="ds-widget-spark ds-wg-sketch-spark">
          <MicroSparkline values={series} width={220} height={24} />
        </div>
        <div className="ds-widget-rows ds-wg-sketch-rows">
          {repos.length ? (
            repos.map((w) => (
              <div className="ds-kv" key={w.id}>
                <span>• {w.name}</span>
                <strong>{w.branch ?? "main"}</strong>
              </div>
            ))
          ) : (
            <div className="ds-kv">
              <span>• Active branch</span>
              <strong>main</strong>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="ds-widget-body ds-wg-studio">
      <WidgetHead mode={mode} code="01" title="Work activity" meta="Today" />
      <div className="ds-widget-hero ds-wg-studio-hero">
        <strong>{fmtMinutes(minutes)}</strong>
        <span>active coding</span>
      </div>
      <div className="ds-widget-spark ds-wg-studio-spark">
        <MicroSparkline values={series} width={220} height={22} />
      </div>
      <div className="ds-widget-rows ds-wg-studio-rows">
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

function SegmentedHudBar({ percent }: { percent: number }) {
  const lit = Math.round((Math.max(0, Math.min(100, percent)) / 100) * 10);
  return (
    <span className="ds-wg-seg-track" aria-hidden="true">
      {Array.from({ length: 10 }, (_, i) => (
        <span key={i} className={`ds-wg-seg${i < lit ? " is-on" : ""}${i < lit && i >= 8 ? " is-peak" : ""}`} />
      ))}
    </span>
  );
}

function AiConsumption({ data }: WidgetRenderContext) {
  const mode = useWidgetMode();
  const subs = data.subscriptions ?? [];
  const pooled = subs.length ? Math.round(subs.reduce((s, x) => s + x.remainingPercent, 0) / subs.length) : 0;

  if (mode === "gaming") {
    return (
      <div className="ds-widget-body ds-wg-gaming">
        <WidgetHead mode={mode} code="AI//POOL" title="AI consumption" meta={`${pooled}% REM`} live />
        <div className="ds-widget-consumption">
          <RadialMeterChart
            size={96}
            items={subs.length ? subs.map((s) => ({ label: s.label, value: s.remainingPercent })) : [{ label: "none", value: 0 }]}
            centerValue={`${pooled}%`}
            centerLabel="POOL"
          />
          <div className="ds-widget-bars">
            {subs.map((s) => (
              <div className="ds-widget-bar" key={s.provider}>
                <div className="ds-widget-bar-label"><span>{s.label}</span><strong>{s.remainingPercent}%</strong></div>
                <SegmentedHudBar percent={s.remainingPercent} />
              </div>
            ))}
            {subs.length === 0 ? <div className="ds-muted">NO TELEMETRY</div> : null}
          </div>
        </div>
      </div>
    );
  }

  if (mode === "sketchbook") {
    return (
      <div className="ds-widget-body ds-wg-sketch">
        <WidgetHead mode={mode} code="02" title="AI consumption" meta={`${pooled}% left`} />
        <div className="ds-widget-consumption">
          <RadialMeterChart
            size={96}
            items={subs.length ? subs.map((s) => ({ label: s.label, value: s.remainingPercent })) : [{ label: "none", value: 0 }]}
            centerValue={`${pooled}%`}
            centerLabel="pooled"
          />
          <div className="ds-widget-bars">
            {subs.map((s) => (
              <div className="ds-widget-bar ds-wg-sketch-bar" key={s.provider}>
                <div className="ds-widget-bar-label"><span>{s.label}</span><strong>{s.remainingPercent}%</strong></div>
                <span className="ds-widget-bar-track ds-wg-sketch-track">
                  <span style={{ width: `${Math.max(0, Math.min(100, s.remainingPercent))}%` }} />
                </span>
              </div>
            ))}
            {subs.length === 0 ? <div className="ds-muted">No allowance notes yet</div> : null}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="ds-widget-body ds-wg-studio">
      <WidgetHead mode={mode} code="02" title="AI consumption" meta="Remaining" />
      <div className="ds-widget-consumption ds-wg-studio-consumption">
        <RadialMeterChart
          size={94}
          items={subs.length ? subs.map((s) => ({ label: s.label, value: s.remainingPercent })) : [{ label: "none", value: 0 }]}
          centerValue={`${pooled}%`}
          centerLabel="pooled"
        />
        <div className="ds-widget-bars ds-wg-studio-bars">
          {subs.map((s) => (
            <div className="ds-widget-bar" key={s.provider}>
              <div className="ds-widget-bar-label"><span>{s.label}</span><strong>{s.remainingPercent}%</strong></div>
              <span className="ds-widget-bar-track ds-wg-studio-track">
                <span style={{ width: `${Math.max(0, Math.min(100, s.remainingPercent))}%` }} />
              </span>
            </div>
          ))}
          {subs.length === 0 ? <div className="ds-muted">No allowance data yet</div> : null}
        </div>
      </div>
    </div>
  );
}

function QuickLaunch({ data, openApp }: WidgetRenderContext) {
  const mode = useWidgetMode();
  const recent = data.workspaces?.slice(0, 3) ?? [];

  if (mode === "gaming") {
    return (
      <div className="ds-widget-body ds-wg-gaming">
        <WidgetHead mode={mode} code="EXEC//02" title="Quick launch" meta="READY" />
        <div className="ds-widget-launch ds-wg-hud-launch">
          <button type="button" className="ds-widget-launch-btn ds-wg-hud-pad" onClick={() => openApp("g3-code")} aria-label="Launch G3 Code">
            <span className="ds-wg-pad-tag">APP//01</span>
            <G3CodeLogo size={32} />
            <span>G3 Code</span>
          </button>
          <button type="button" className="ds-widget-launch-btn ds-wg-hud-pad" onClick={() => openApp("openbot")} aria-label="Launch Devsist">
            <span className="ds-wg-pad-tag">BOT//02</span>
            <DevsistLogo size={32} />
            <span>Devsist</span>
          </button>
        </div>
        <div className="ds-widget-rows ds-wg-hud-rows">
          <button type="button" className="ds-widget-link" onClick={() => openApp("brain")}>
            <span>$ {data.brain?.folderName ?? "brain"}/ briefing</span>
            <strong>{data.brain?.latestDigestDay ?? "TODAY"}</strong>
          </button>
          {recent.length ? (
            recent.map((w) => (
              <button type="button" className="ds-widget-link" key={w.id} onClick={() => openApp("explorer")}>
                <span>$ {w.name}</span><strong>[{w.branch ?? "main"}]</strong>
              </button>
            ))
          ) : (
            <button type="button" className="ds-widget-link" onClick={() => openApp("explorer")}>
              <span>$ open explorer</span><strong>→</strong>
            </button>
          )}
        </div>
      </div>
    );
  }

  if (mode === "sketchbook") {
    return (
      <div className="ds-widget-body ds-wg-sketch">
        <WidgetHead mode={mode} code="03" title="Quick launch" meta="shortcuts" />
        <div className="ds-widget-launch ds-wg-sketch-launch">
          <button type="button" className="ds-widget-launch-btn ds-wg-stamp is-tilt-l" onClick={() => openApp("g3-code")} aria-label="Launch G3 Code">
            <G3CodeLogo size={34} />
            <span>G3 Code</span>
          </button>
          <button type="button" className="ds-widget-launch-btn ds-wg-stamp is-tilt-r" onClick={() => openApp("openbot")} aria-label="Launch Devsist">
            <DevsistLogo size={34} />
            <span>Devsist</span>
          </button>
        </div>
        <div className="ds-widget-rows ds-wg-sketch-rows">
          <button type="button" className="ds-widget-link" onClick={() => openApp("brain")}>
            <span>↳ {data.brain?.folderName ?? "brain"}/ briefing</span>
            <strong>{data.brain?.latestDigestDay ?? "today"}</strong>
          </button>
          {recent.length ? (
            recent.map((w) => (
              <button type="button" className="ds-widget-link" key={w.id} onClick={() => openApp("explorer")}>
                <span>↳ {w.name}</span><strong>{w.branch ?? ""}</strong>
              </button>
            ))
          ) : (
            <button type="button" className="ds-widget-link" onClick={() => openApp("explorer")}>
              <span>↳ Open Explorer</span><strong>↗</strong>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="ds-widget-body ds-wg-studio">
      <WidgetHead mode={mode} code="03" title="Quick launch" />
      <div className="ds-widget-launch ds-wg-studio-launch">
        <button type="button" className="ds-widget-launch-btn ds-wg-studio-tile" onClick={() => openApp("g3-code")} aria-label="Launch G3 Code">
          <G3CodeLogo size={26} />
          <span>G3 Code</span>
          <em aria-hidden="true">↗</em>
        </button>
        <button type="button" className="ds-widget-launch-btn ds-wg-studio-tile" onClick={() => openApp("openbot")} aria-label="Launch Devsist">
          <DevsistLogo size={26} />
          <span>Devsist</span>
          <em aria-hidden="true">↗</em>
        </button>
      </div>
      <div className="ds-widget-rows ds-wg-studio-rows">
        <button type="button" className="ds-widget-link" onClick={() => openApp("brain")}>
          <span>{data.brain?.folderName ?? "brain"}/ briefing</span>
          <strong>{data.brain?.latestDigestDay ?? "Today"}</strong>
        </button>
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
  const mode = useWidgetMode();
  const h = data.health;
  const cpu = h?.cpuPercent ?? null;
  const mem = h?.memoryPercent ?? null;
  const gw = h?.gatewayMs ?? null;
  const strokeWidth = mode === "studio" ? 2 : mode === "sketchbook" ? 2.6 : 3.2;

  return (
    <div className={`ds-widget-body ds-wg-${mode === "gaming" ? "gaming" : mode === "sketchbook" ? "sketch" : "studio"}`}>
      <WidgetHead mode={mode} code="HW//TELEM" title="DevBox health" meta={h?.status ?? "online"} live={mode === "gaming"} />
      <div className={`ds-widget-gauges ds-wg-gauges-${mode}`}>
        {[
          { label: "CPU", value: cpu, unit: "%" },
          { label: "RAM", value: mem, unit: "%" },
        ].map((g) => (
          <div className="ds-widget-gauge" key={g.label}>
            <svg viewBox="0 0 44 44" aria-hidden="true">
              <circle
                cx="22" cy="22" r="18" fill="none"
                stroke="var(--ds-line-strong)" strokeWidth={strokeWidth}
                strokeDasharray={mode === "gaming" ? "3 2" : mode === "sketchbook" ? "2 2" : undefined}
              />
              <circle
                cx="22" cy="22" r="18" fill="none" stroke="var(--ds-accent)" strokeWidth={strokeWidth}
                strokeLinecap={mode === "gaming" ? "butt" : "round"}
                strokeDasharray={`${((g.value ?? 0) / 100) * 113} 113`} transform="rotate(-90 22 22)"
              />
            </svg>
            <strong>{g.value === null ? "—" : `${Math.round(g.value)}${g.unit}`}</strong>
            <span>{g.label}</span>
          </div>
        ))}
        <div className="ds-widget-gauge ds-wg-gauge-lat">
          <strong className="ds-widget-gauge-big">{gw === null ? "—" : `${gw}`}</strong>
          <span>{mode === "gaming" ? "PING MS" : "gateway ms"}</span>
        </div>
      </div>
    </div>
  );
}

type NoteConfig = { text?: string; items?: Array<{ text: string; done: boolean }> };

function FocusNote({ instance, updateConfig }: WidgetRenderContext) {
  const mode = useWidgetMode();
  const cfg = (instance.config ?? {}) as NoteConfig;
  const [text, setText] = useState(cfg.text ?? "");
  const [draft, setDraft] = useState("");
  const items = cfg.items ?? [];
  useEffect(() => setText(cfg.text ?? ""), [cfg.text]);

  return (
    <div className={`ds-widget-body ds-widget-note ds-wg-${mode === "gaming" ? "gaming" : mode === "sketchbook" ? "sketch" : "studio"}`}>
      <WidgetHead
        mode={mode}
        code="LOG//OPS"
        title="Focus note"
        meta={items.length ? `${items.filter((i) => i.done).length}/${items.length}` : undefined}
      />
      <textarea
        className="ds-widget-note-text"
        aria-label="Focus note"
        placeholder={mode === "gaming" ? "// mission objectives..." : mode === "sketchbook" ? "Jot down what matters today..." : "What matters today?"}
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
        placeholder={mode === "gaming" ? "> add objective" : mode === "sketchbook" ? "+ jot another item..." : "+ Add item"}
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
  const mode = useWidgetMode();
  const f = data.fleet;
  return (
    <div className={`ds-widget-body ds-wg-${mode === "gaming" ? "gaming" : mode === "sketchbook" ? "sketch" : "studio"}`}>
      <WidgetHead mode={mode} code="FLT//NET" title="Fleet health pulse" meta={f ? `${f.online}/${f.total} online` : "—"} live={mode === "gaming"} />
      <div className={`ds-widget-stats ds-wg-stats-${mode}`}>
        <div><span>Online PCs</span><strong>{f ? `${f.online}/` : ""}{f?.total ?? "—"}</strong></div>
        <div><span>Peak temp</span><strong>{f?.peakTempC ?? "—"}<em>°C</em></strong></div>
        <div><span>Power</span><strong>{f?.watts ?? "—"}<em>W</em></strong></div>
        <div><span>Active pods</span><strong>{f?.activePods ?? "—"}</strong></div>
      </div>
      <button type="button" className="ds-widget-link ds-wg-footer-link" onPointerDown={(e) => e.stopPropagation()} onClick={() => openApp("cluster")}>
        <span>{mode === "gaming" ? "[OPEN CLUSTER]" : "Open Cluster"}</span><strong>{mode === "sketchbook" ? "↗" : "→"}</strong>
      </button>
    </div>
  );
}

function ActiveUsersCost({ data, openApp }: WidgetRenderContext) {
  const mode = useWidgetMode();
  const u = data.users;
  return (
    <div className={`ds-widget-body ds-wg-${mode === "gaming" ? "gaming" : mode === "sketchbook" ? "sketch" : "studio"}`}>
      <WidgetHead mode={mode} code="USR//COST" title="Active users & cost" meta={u ? `${u.total} TOTAL` : undefined} />
      <div className={`ds-widget-hero ${mode === "studio" ? "ds-wg-studio-hero" : mode === "sketchbook" ? "ds-wg-sketch-hero" : "ds-wg-hud-hero"}`}>
        <strong className={mode === "sketchbook" ? "ds-wg-sketch-num" : undefined}>{u ? u.active : "—"}</strong>
        <span>of {u?.total ?? "—"} users active</span>
      </div>
      <div className={`ds-widget-rows ${mode === "studio" ? "ds-wg-studio-rows" : mode === "sketchbook" ? "ds-wg-sketch-rows" : "ds-wg-hud-rows"}`}>
        <div className="ds-kv"><span>Monthly burn</span><strong>{u?.monthlyCostUsd === null || u?.monthlyCostUsd === undefined ? "—" : `$${u.monthlyCostUsd.toFixed(2)}`}</strong></div>
      </div>
      <button type="button" className="ds-widget-link ds-wg-footer-link" onPointerDown={(e) => e.stopPropagation()} onClick={() => openApp("users")}>
        <span>{mode === "gaming" ? "[MANAGE USERS]" : "Manage users"}</span><strong>{mode === "sketchbook" ? "↗" : "→"}</strong>
      </button>
    </div>
  );
}


function fmtMinorEnGb(minor: number, currency: string) {
  const value = minor / 100;
  try {
    return new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency: currency || "EGP",
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${currency || "EGP"} ${value.toLocaleString("en-GB", { maximumFractionDigits: 0 })}`;
  }
}

function BrainBriefing({ data, openApp }: WidgetRenderContext) {
  const mode = useWidgetMode();
  const b = data.brain;
  const folder = b?.folderName ?? "brain";
  const netMinor = (b?.moneyInMinor ?? 0) - (b?.moneyOutMinor ?? 0);
  const currency = b?.currency || "EGP";
  return (
    <div className={`ds-widget-body ds-wg-${mode === "gaming" ? "gaming" : mode === "sketchbook" ? "sketch" : "studio"}`}>
      <WidgetHead
        mode={mode}
        code="BRN//DAY"
        title={`${folder}/ briefing`}
        meta={b?.latestDigestDay ?? "TODAY"}
        live={mode === "gaming"}
      />
      <div className={`ds-widget-stats ds-wg-stats-${mode}`}>
        <div><span>Projects</span><strong>{b?.projectCount ?? 0}</strong></div>
        <div><span>Work items</span><strong>{b?.workItems ?? 0}</strong></div>
        <div><span>PRs</span><strong>{b?.prs ?? 0}</strong></div>
        <div><span>Net</span><strong>{fmtMinorEnGb(netMinor, currency)}</strong></div>
      </div>
      {b?.nextItem ? (
        <div className="ds-widget-meta" style={{ marginTop: 4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          Next: {b.nextItem}
        </div>
      ) : null}
      <button type="button" className="ds-widget-link ds-wg-footer-link" onPointerDown={(e) => e.stopPropagation()} onClick={() => openApp("brain")}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <BrainLogo size={16} />
          {mode === "gaming" ? `[OPEN ${folder.toUpperCase()}/]` : `Open ${folder}/`}
        </span>
        <strong>{mode === "sketchbook" ? "↗" : "→"}</strong>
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
    description: "Launch G3 Code or Devsist, jump to workspaces",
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
  "brain-briefing": {
    type: "brain-briefing",
    name: "Morning Briefing",
    description: "Daily personal brain digest, work items, PRs, and net cashflow",
    surfaces: ["dev-box"],
    defaultSize: { w: 320, h: 220 },
    minSize: { w: 260, h: 180 },
    maxSize: { w: 520, h: 360 },
    render: (ctx) => <BrainBriefing {...ctx} />,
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
