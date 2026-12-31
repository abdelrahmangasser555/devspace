import { useId, type ReactNode } from "react";
import type { AppLogoProps } from "./index.js";

/**
 * Unified app-logo system (v5).
 *
 * Every built-in app logo — in Gaming, Sketchbook and Studio — is drawn on one
 * 48×48 grid:
 *   - tile occupies 3..45 (42×42) with the same corner language per theme,
 *   - glyph safe area is 12..36 (24×24), optically centred,
 *   - one glyph stroke weight per theme (Gaming 2.2, Sketchbook 1.9, Studio 1.6),
 *   - one shading / highlight system per theme.
 * OpenBot stays visually unique (companion mascot) but uses the same grid,
 * stroke craft and palette as the rest of its theme.
 */

export type LogoId =
  | "g3-code"
  | "openbot"
  | "explorer"
  | "connections"
  | "skills"
  | "brain"
  | "video"
  | "presentations"
  | "finance"
  | "documents"
  | "diagrams"
  | "data"
  | "images"
  | "audio"
  | "usage"
  | "settings"
  | "users"
  | "cluster"
  | "logs"
  | "releases";

type Mode = "gaming" | "sketchbook" | "studio";

function Svg(props: AppLogoProps & { children: ReactNode }) {
  const size = props.size ?? 48;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      className={props.className}
      data-logo-grid="48"
      role={props.title ? "img" : undefined}
      aria-hidden={props.title ? undefined : true}
      style={{ display: "block", overflow: "visible" }}
    >
      {props.title ? <title>{props.title}</title> : null}
      {props.children}
    </svg>
  );
}

const uidOf = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, "");

/* ------------------------------------------------------------------ */
/* Glyphs — drawn once on the 48 grid, coloured per theme.              */
/* ------------------------------------------------------------------ */

type Pen = {
  /** Primary glyph stroke. */
  ink: string;
  /** Secondary / muted stroke. */
  soft: string;
  /** Accent stroke or fill. */
  accent: string;
  /** Watercolour / tint fills (sketchbook uses several). */
  fillA: string;
  fillB: string;
  fillC: string;
  fillD: string;
  paper: string;
  w: number;
  mode: Mode;
};

const S = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const;

function gearPath(cx: number, cy: number, teeth: number, rOuter: number, rInner: number) {
  const pts: string[] = [];
  for (let i = 0; i < teeth; i++) {
    const step = (Math.PI * 2) / teeth;
    const a = i * step - Math.PI / 2;
    const seq: Array<[number, number]> = [
      [a + step * 0.0, rInner],
      [a + step * 0.12, rOuter],
      [a + step * 0.38, rOuter],
      [a + step * 0.5, rInner],
    ];
    for (const [ang, r] of seq) pts.push(`${(cx + Math.cos(ang) * r).toFixed(2)} ${(cy + Math.sin(ang) * r).toFixed(2)}`);
  }
  return `M ${pts.join(" L ")} Z`;
}

function Glyph({ id, p }: { id: LogoId; p: Pen }) {
  const sketch = p.mode === "sketchbook";
  const fill = (c: string, o = sketch ? 0.42 : 0.0) => (sketch ? { fill: c, fillOpacity: o } : { fill: "none" });
  switch (id) {
    case "g3-code":
      return (
        <g {...S}>
          {sketch ? <path d="M 13 33.5 q 4 -2.4 8 0 t 8 0 t 6 0" stroke={p.soft} strokeWidth="1.2" opacity="0.55" /> : null}
          <path d="M 23 15.5 H 16.5 L 13 19 V 29 L 16.5 32.5 H 23 V 25 H 19" stroke={sketch ? p.fillB : p.ink} strokeWidth={p.w + 0.5} strokeLinejoin="miter" strokeLinecap={sketch ? "round" : "butt"} />
          <path d="M 26.5 15.5 H 32 L 35 18.5 V 21.5 L 32.5 24 L 35 26.5 V 29.5 L 32 32.5 H 26.5" stroke={p.accent} strokeWidth={p.w + 0.5} strokeLinejoin="miter" strokeLinecap={sketch ? "round" : "butt"} />
          <path d="M 30.5 24 H 33" stroke={p.accent} strokeWidth={p.w + 0.5} />
        </g>
      );
    case "explorer":
      return (
        <g {...S}>
          <path d="M 12 16.5 H 19.5 L 22 19.5 H 36 V 24 H 12 Z" stroke={p.ink} strokeWidth={p.w} {...fill(p.fillC, 0.5)} />
          <path d="M 12 22.5 H 36.5 L 34 33.5 H 14 Z" stroke={p.ink} strokeWidth={p.w} {...fill(p.fillC, 0.28)} />
          <path d="M 18 27.5 H 27" stroke={p.accent} strokeWidth={p.w} />
        </g>
      );
    case "skills":
      return (
        <g {...S}>
          <path d="M 16.5 13 H 33.5 V 29.5" stroke={p.soft} strokeWidth={p.w - 0.25} {...fill(p.fillB, 0.28)} />
          <rect x="12.5" y="16.5" width="18" height="19" rx={sketch ? 1.2 : 2.2} stroke={p.ink} strokeWidth={p.w} {...fill(p.fillA, 0.34)} />
          <path d="M 21.5 21 L 23.1 24.4 L 26.5 26 L 23.1 27.6 L 21.5 31 L 19.9 27.6 L 16.5 26 L 19.9 24.4 Z" stroke={p.accent} strokeWidth={p.w - 0.2} fill={sketch ? p.fillC : p.accent} fillOpacity={sketch ? 0.55 : 0.22} />
        </g>
      );
    case "brain":
      return (
        <g {...S}>
          <path d="M 12.5 16 H 20 L 22.2 18.6 H 35.5 V 33.5 H 12.5 Z" stroke={p.ink} strokeWidth={p.w} {...fill(p.fillA, 0.34)} />
          <path d="M 18.5 27.5 L 24 22.5 L 29.5 27.5 M 18.5 27.5 H 29.5" stroke={p.accent} strokeWidth={p.w - 0.3} />
          <circle cx="24" cy="22.5" r="2.2" stroke={p.accent} strokeWidth={p.w - 0.3} fill={sketch ? p.fillC : p.accent} fillOpacity={sketch ? 0.65 : 0.35} />
          <circle cx="18.5" cy="27.5" r="2" stroke={p.ink} strokeWidth={p.w - 0.3} {...fill(p.fillB, 0.6)} />
          <circle cx="29.5" cy="27.5" r="2" stroke={p.ink} strokeWidth={p.w - 0.3} {...fill(p.fillC, 0.6)} />
        </g>
      );
    case "video":
      return (
        <g {...S}>
          <rect x="12" y="15.5" width="24" height="17" rx={sketch ? 1.4 : 2.4} stroke={p.ink} strokeWidth={p.w} {...fill(p.fillA, 0.34)} />
          <path d="M 16 15.5 V 32.5 M 32 15.5 V 32.5" stroke={p.soft} strokeWidth={p.w - 0.5} />
          <path d="M 21.5 20.5 L 28.5 24 L 21.5 27.5 Z" stroke={p.accent} strokeWidth={p.w - 0.2} fill={sketch ? p.fillC : p.accent} fillOpacity={sketch ? 0.62 : 0.28} />
        </g>
      );
    case "presentations":
      return (
        <g {...S}>
          <rect x="12" y="14.5" width="24" height="15.5" rx={sketch ? 1.2 : 2.2} stroke={p.ink} strokeWidth={p.w} {...fill(p.fillB, 0.34)} />
          <path d="M 24 30 V 35.5 M 18.5 35.5 L 24 32.5 L 29.5 35.5" stroke={p.soft} strokeWidth={p.w - 0.2} />
          <path d="M 16.5 20 H 25.5 M 16.5 24.5 H 22" stroke={p.accent} strokeWidth={p.w} />
          <circle cx="30" cy="22.5" r="2.6" stroke={p.accent} strokeWidth={p.w - 0.3} fill={sketch ? p.fillC : p.accent} fillOpacity={sketch ? 0.55 : 0.24} />
        </g>
      );
    case "finance":
      return (
        <g {...S}>
          <path d="M 13 33.5 H 35" stroke={p.soft} strokeWidth={p.w - 0.3} />
          <path d="M 15.5 33.5 V 26.5 M 21.5 33.5 V 22.5 M 27.5 33.5 V 25 M 33 33.5 V 17" stroke={p.ink} strokeWidth={p.w + 0.8} strokeLinecap={sketch ? "round" : "butt"} />
          <path d="M 14.5 22.5 L 21 17.5 L 27 20 L 34 13.5" stroke={p.accent} strokeWidth={p.w} />
          <path d="M 30.2 13.5 H 34 V 17.3" stroke={p.accent} strokeWidth={p.w - 0.2} />
        </g>
      );
    case "documents":
      return (
        <g {...S}>
          <path d="M 15 13.5 H 27.5 L 33 19 V 34.5 H 15 Z" stroke={p.ink} strokeWidth={p.w} {...fill(p.fillA, 0.34)} />
          <path d="M 27.5 13.5 V 19 H 33" stroke={p.accent} strokeWidth={p.w - 0.2} />
          <path d="M 18.5 23 H 29.5 M 18.5 27 H 29.5 M 18.5 31 H 24.5" stroke={p.soft} strokeWidth={p.w - 0.3} />
        </g>
      );
    case "diagrams":
      return (
        <g {...S}>
          <rect x="13" y="13.5" width="9" height="6.5" rx={sketch ? 0.9 : 1.6} stroke={p.ink} strokeWidth={p.w} {...fill(p.fillB, 0.36)} />
          <rect x="26" y="13.5" width="9" height="6.5" rx={sketch ? 0.9 : 1.6} stroke={p.ink} strokeWidth={p.w} {...fill(p.fillA, 0.36)} />
          <rect x="19.5" y="28" width="9" height="6.5" rx={sketch ? 0.9 : 1.6} stroke={p.accent} strokeWidth={p.w} {...fill(p.fillC, 0.42)} />
          <path d="M 17.5 20 V 24 H 30.5 V 20 M 24 24 V 28" stroke={p.soft} strokeWidth={p.w - 0.2} />
        </g>
      );
    case "data":
      return (
        <g {...S}>
          <rect x="13" y="14" width="22" height="20" rx={sketch ? 1.1 : 2} stroke={p.ink} strokeWidth={p.w} {...fill(p.fillA, 0.3)} />
          <path d="M 13 20 H 35 M 13 27 H 35 M 21 20 V 34" stroke={p.soft} strokeWidth={p.w - 0.3} />
          <path d="M 16 17 H 25" stroke={p.accent} strokeWidth={p.w} />
          <circle cx="31" cy="17" r="1.4" fill={p.accent} stroke="none" />
        </g>
      );
    case "images":
      return (
        <g {...S}>
          <rect x="13" y="14.5" width="22" height="19" rx={sketch ? 1.2 : 2.2} stroke={p.ink} strokeWidth={p.w} {...fill(p.fillB, 0.32)} />
          <circle cx="19.5" cy="20.5" r="2.2" stroke={p.accent} strokeWidth={p.w - 0.3} fill={sketch ? p.fillC : p.accent} fillOpacity={0.45} />
          <path d="M 14 31.5 L 21.5 24.5 L 26.5 29 L 30 25.5 L 34 31.5" stroke={p.ink} strokeWidth={p.w - 0.2} />
        </g>
      );
    case "audio":
      return (
        <g {...S}>
          <path d="M 14.5 21 V 27" stroke={p.soft} strokeWidth={p.w + 0.4} />
          <path d="M 19.2 17 V 31" stroke={p.ink} strokeWidth={p.w + 0.4} />
          <path d="M 24 13.5 V 34.5" stroke={p.accent} strokeWidth={p.w + 0.6} />
          <path d="M 28.8 18 V 30" stroke={p.ink} strokeWidth={p.w + 0.4} />
          <path d="M 33.5 21 V 27" stroke={p.soft} strokeWidth={p.w + 0.4} />
        </g>
      );
    case "connections":
      return (
        <g {...S}>
          <path d="M 17.5 18.5 L 24 25.5 L 30.5 18 M 24 25.5 V 31" stroke={p.soft} strokeWidth={p.w - 0.2} />
          <circle cx="17" cy="17" r="3.6" stroke={p.ink} strokeWidth={p.w} {...fill(p.fillB, 0.45)} />
          <circle cx="31" cy="16.5" r="3.2" stroke={p.ink} strokeWidth={p.w} {...fill(p.fillA, 0.45)} />
          <circle cx="24" cy="33" r="3.4" stroke={p.accent} strokeWidth={p.w} {...fill(p.fillC, 0.5)} />
        </g>
      );
    case "usage":
      return (
        <g {...S}>
          <path d="M 12.5 34.5 H 35.5" stroke={p.ink} strokeWidth={p.w} />
          <path d="M 16 34.5 V 27.5" stroke={p.ink} strokeWidth={p.w + 1.6} strokeLinecap={sketch ? "round" : "butt"} />
          <path d="M 22.5 34.5 V 21.5" stroke={p.ink} strokeWidth={p.w + 1.6} strokeLinecap={sketch ? "round" : "butt"} />
          <path d="M 29 34.5 V 16" stroke={p.accent} strokeWidth={p.w + 1.6} strokeLinecap={sketch ? "round" : "butt"} />
          {sketch ? <path d="M 15 24 L 21 20 L 25.5 21.5 L 33 13.5" stroke={p.fillB} strokeWidth="1.3" strokeDasharray="2.4 2.2" /> : null}
        </g>
      );
    case "settings":
      return (
        <g {...S}>
          <path d={gearPath(24, 24, 8, 11.5, 8.8)} stroke={p.ink} strokeWidth={p.w} {...fill(p.fillD, 0.35)} />
          <circle cx="24" cy="24" r="3.6" stroke={p.accent} strokeWidth={p.w} fill={sketch ? p.paper : "none"} />
        </g>
      );
    case "users":
      return (
        <g {...S}>
          <circle cx="29.5" cy="19.5" r="3.6" stroke={p.soft} strokeWidth={p.w - 0.2} {...fill(p.fillB, 0.4)} />
          <path d="M 25 33 C 25 28.5 27 26.5 29.5 26.5 C 32.5 26.5 35 28.5 35 33" stroke={p.soft} strokeWidth={p.w - 0.2} {...fill(p.fillB, 0.25)} />
          <circle cx="20" cy="19" r="4.4" stroke={p.ink} strokeWidth={p.w} {...fill(p.fillA, 0.45)} />
          <path d="M 12.5 33.5 C 12.5 27.5 15.8 25 20 25 C 24.2 25 27.5 27.5 27.5 33.5" stroke={p.ink} strokeWidth={p.w} {...fill(p.fillA, 0.28)} />
          <path d="M 12.5 33.5 H 27.5" stroke={p.accent} strokeWidth={p.w} />
        </g>
      );
    case "cluster":
      return (
        <g {...S}>
          {[14, 21.5, 29].map((y, i) => (
            <g key={y}>
              <rect x="12.5" y={y} width="23" height="5.6" rx={sketch ? 0.8 : 1.4} stroke={i === 1 ? p.ink : p.soft} strokeWidth={p.w - 0.1} {...fill([p.fillB, p.fillA, p.fillD][i]!, 0.32)} />
              <path d={`M 15.5 ${y + 2.8} H 23`} stroke={p.soft} strokeWidth="1.2" />
              <circle cx="32" cy={y + 2.8} r="1.2" fill={i === 1 ? p.accent : p.ink} stroke="none" />
            </g>
          ))}
        </g>
      );
    case "logs":
      return (
        <g {...S}>
          <rect x="12.5" y="13.5" width="23" height="21" rx={sketch ? 1 : 2.4} stroke={p.ink} strokeWidth={p.w} {...fill(p.paper, 0.9)} />
          <path d="M 12.5 18 H 35.5" stroke={p.soft} strokeWidth="1.1" />
          <path d="M 16 22.5 L 18.8 24.8 L 16 27" stroke={p.accent} strokeWidth={p.w} />
          <path d="M 21 27 H 25.5" stroke={p.accent} strokeWidth={p.w} />
          <path d="M 16 30.5 H 31.5" stroke={p.soft} strokeWidth="1.3" />
        </g>
      );
    case "releases":
      return (
        <g {...S}>
          <path d="M 24 12.5 L 35 17.5 L 24 22.5 L 13 17.5 Z" stroke={p.ink} strokeWidth={p.w} {...fill(p.fillC, 0.5)} />
          <path d="M 13 17.5 L 24 22.5 V 35.5 L 13 30.5 Z" stroke={p.ink} strokeWidth={p.w} {...fill(p.fillA, 0.32)} />
          <path d="M 35 17.5 L 24 22.5 V 35.5 L 35 30.5 Z" stroke={p.ink} strokeWidth={p.w} {...fill(p.fillB, 0.3)} />
          <path d="M 18.5 15 L 29.5 20" stroke={p.accent} strokeWidth={p.w} />
        </g>
      );
    case "openbot":
      return null;
  }
}

/* OpenBot companion mascot: same fox silhouette in every theme, drawn with
   the theme's own stroke craft. Sits on a round companion badge, not the
   app tile, so it reads as the separated pod. */
const FOX =
  "M 24 12.5 C 28 12.5 31 14 32.8 16 L 37.5 8.5 C 38.4 12.8 38 16.5 37 19 C 39.2 22 39 26.5 36.8 29.5 C 38 31.2 36.4 33.4 34.4 33.8 C 32 37.6 28 39.5 24 39.5 C 20 39.5 16 37.6 13.6 33.8 C 11.6 33.4 10 31.2 11.2 29.5 C 9 26.5 8.8 22 11 19 C 10 16.5 9.6 12.8 10.5 8.5 L 15.2 16 C 17 14 20 12.5 24 12.5 Z";

function OpenBotMascot({ p, uid }: { p: Pen; uid: string }) {
  if (p.mode === "gaming") {
    return (
      <g {...S}>
        <defs>
          <linearGradient id={`${uid}-fur`} x1="0.2" y1="0" x2="0.8" y2="1">
            <stop offset="0%" stopColor="#4A5160" />
            <stop offset="45%" stopColor="#23272F" />
            <stop offset="100%" stopColor="#0A0B0F" />
          </linearGradient>
          <linearGradient id={`${uid}-ivory`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FBF7F1" />
            <stop offset="100%" stopColor="#B9AC9D" />
          </linearGradient>
          <clipPath id={`${uid}-fox`}>
            <path d={FOX} />
          </clipPath>
        </defs>
        <path d="M 24 12 V 8.5" stroke="#8A92A3" strokeWidth="1.2" />
        <circle cx="24" cy="7.2" r="1.5" fill="var(--ds-accent, #FF1E3C)" />
        <path d={FOX} fill={`url(#${uid}-fur)`} stroke="#7C8494" strokeOpacity="0.8" strokeWidth="1" />
        <g clipPath={`url(#${uid}-fox)`}>
          <path d="M 24 12.5 C 22.4 15.5 22.2 18 24 20.5 C 25.8 18 25.6 15.5 24 12.5 Z" fill={`url(#${uid}-ivory)`} opacity="0.9" />
          <path d="M 8 30 C 13 32.5 15 36 16 39.5 C 19 40.5 29 40.5 32 39.5 C 33 36 35 32.5 40 30 V 42 H 8 Z" fill={`url(#${uid}-ivory)`} opacity="0.95" />
        </g>
        <path d="M 13.4 15.5 L 12.2 10.8 L 16.4 14.4 Z M 34.6 15.5 L 35.8 10.8 L 31.6 14.4 Z" fill="var(--ds-accent, #FF1E3C)" opacity="0.85" />
        <path d="M 12.5 21.5 C 12.5 19.4 14.8 18.4 17.5 18.4 H 30.5 C 33.2 18.4 35.5 19.4 35.5 21.5 V 24 C 35.5 26.8 33 28.4 30 28.4 H 18 C 15 28.4 12.5 26.8 12.5 24 Z" fill="#07080B" stroke="#9AA2B1" strokeOpacity="0.7" strokeWidth="0.9" />
        <path d="M 15.5 22 L 21 23.2 L 20.4 25 L 15.9 24 Z" fill="var(--ds-accent-hot, #FF5A6E)" />
        <path d="M 32.5 22 L 27 23.2 L 27.6 25 L 32.1 24 Z" fill="var(--ds-accent-hot, #FF5A6E)" />
        <path d="M 22.4 32.2 H 25.6 L 24 33.8 Z" fill="#0A0B0E" />
        <path d="M 24 33.8 V 35 M 24 35 Q 22.8 36 21.8 35 M 24 35 Q 25.2 36 26.2 35" stroke="#3A2E2A" strokeWidth="0.8" />
      </g>
    );
  }
  if (p.mode === "sketchbook") {
    return (
      <g {...S}>
        <path d={FOX} fill="#E9C9A3" stroke={p.ink} strokeWidth="1.9" />
        <path d="M 13.6 15.6 L 12.2 10.8 L 16.4 14.6 Z M 34.4 15.6 L 35.8 10.8 L 31.6 14.6 Z" fill={p.fillA} fillOpacity="0.55" stroke={p.ink} strokeOpacity="0.6" strokeWidth="1" />
        <path d="M 19 31.5 C 20.5 35.5 27.5 35.5 29 31.5 C 27 30 21 30 19 31.5 Z" fill={p.paper} stroke={p.ink} strokeWidth="1.3" />
        <path d="M 22.8 32 Q 24 33.2 25.2 32" stroke={p.ink} strokeWidth="1.4" />
        <path d="M 16.5 24.5 Q 19 22 21.5 24.5 M 26.5 24.5 Q 29 22 31.5 24.5" stroke={p.ink} strokeWidth="1.9" />
        <path d="M 14.5 28 h 2.6 M 31 28 h 2.6" stroke={p.fillA} strokeOpacity="0.7" strokeWidth="2" />
        <path d="M 18 38.8 Q 24 41.4 30 38.8" stroke={p.fillB} strokeWidth="2.1" />
      </g>
    );
  }
  return (
    <g {...S}>
      <path d={FOX} stroke={p.ink} strokeWidth="1.6" />
      <path d="M 15.5 23.5 H 32.5 L 31 27 H 17 Z" fill={p.accent} fillOpacity="0.18" stroke={p.accent} strokeWidth="1.3" />
      <circle cx="20.5" cy="25.2" r="1.1" fill={p.accent} />
      <circle cx="27.5" cy="25.2" r="1.1" fill={p.accent} />
      <path d="M 22 33.5 Q 24 35 26 33.5" stroke={p.ink} strokeOpacity="0.7" strokeWidth="1.3" />
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Tiles                                                               */
/* ------------------------------------------------------------------ */

const GAMING_TILE = "M 10.5 3 H 37.5 L 45 10.5 V 37.5 L 37.5 45 H 10.5 L 3 37.5 V 10.5 Z";
const SKETCH_TILE =
  "M 9.5 3.6 C 18 2.8, 30 3.9, 38.8 3.2 C 42.6 3.4, 44.6 5.8, 44.3 9.6 C 45 19.5, 44.1 29.8, 44.6 38.6 C 44.4 42.6, 41.9 44.6, 38.2 44.3 C 28.5 45, 18.5 44.1, 9.6 44.6 C 5.6 44.4, 3.6 42, 3.8 38.2 C 3.1 28.5, 4 19, 3.4 9.6 C 3.6 5.6, 5.6 3.7, 9.5 3.6 Z";

function GamingTile({ uid, companion }: { uid: string; companion?: boolean }) {
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-tile`} x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0%" stopColor="#343A46" />
          <stop offset="35%" stopColor="#1B1E26" />
          <stop offset="100%" stopColor="#08090C" />
        </linearGradient>
        <linearGradient id={`${uid}-rim`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#D5DBE5" stopOpacity="0.65" />
          <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.08" />
          <stop offset="100%" stopColor="var(--ds-accent, #FF1E3C)" stopOpacity="0.7" />
        </linearGradient>
        <linearGradient id={`${uid}-bevel`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`${uid}-core`} cx="50%" cy="55%" r="55%">
          <stop offset="0%" stopColor="var(--ds-accent, #FF1E3C)" stopOpacity="0.22" />
          <stop offset="100%" stopColor="var(--ds-accent, #FF1E3C)" stopOpacity="0" />
        </radialGradient>
        <clipPath id={`${uid}-clip`}>{companion ? <circle cx="24" cy="24" r="21" /> : <path d={GAMING_TILE} />}</clipPath>
      </defs>
      {companion ? (
        <circle cx="24" cy="24" r="21" fill={`url(#${uid}-tile)`} />
      ) : (
        <path d={GAMING_TILE} fill={`url(#${uid}-tile)`} />
      )}
      <g clipPath={`url(#${uid}-clip)`}>
        <rect width="48" height="48" fill={`url(#${uid}-core)`} />
        <path d="M 0 0 H 48 V 17 C 32 21 16 15 0 20 Z" fill={`url(#${uid}-bevel)`} />
        <g stroke="#FFFFFF" strokeOpacity="0.04" strokeWidth="0.6">
          {[-10, -2, 6, 14, 22, 30, 38].map((x) => (
            <path key={x} d={`M ${x} 52 L ${x + 30} -4`} />
          ))}
        </g>
        {/* metallic bevel: light top edge, dark bottom edge */}
        <path d={companion ? "M 8 12 A 21 21 0 0 1 40 12" : "M 11 4.4 H 37"} stroke="#FFFFFF" strokeOpacity="0.32" strokeWidth="0.9" fill="none" />
        <path d={companion ? "M 8 36 A 21 21 0 0 0 40 36" : "M 11 43.6 H 37"} stroke="#000000" strokeOpacity="0.55" strokeWidth="1" fill="none" />
        {/* accent neon seam on the lower-left chamfer */}
        <path d={companion ? "M 6.5 34 A 21 21 0 0 0 14 41.5" : "M 3 37.5 L 10.5 45"} stroke="var(--ds-accent, #FF1E3C)" strokeWidth="1.6" strokeLinecap="round" />
      </g>
      {companion ? (
        <circle cx="24" cy="24" r="21" fill="none" stroke={`url(#${uid}-rim)`} strokeWidth="1.2" />
      ) : (
        <path d={GAMING_TILE} fill="none" stroke={`url(#${uid}-rim)`} strokeWidth="1.2" />
      )}
    </>
  );
}

function SketchTile({ uid, companion }: { uid: string; companion?: boolean }) {
  const shape = companion ? (
    <circle cx="24" cy="24.2" r="20.6" />
  ) : (
    <path d={SKETCH_TILE} />
  );
  return (
    <>
      <defs>
        <pattern id={`${uid}-hatch`} width="3.4" height="3.4" patternUnits="userSpaceOnUse" patternTransform="rotate(38)">
          <path d="M 0 0 V 3.4" stroke="#1E1B18" strokeOpacity="0.07" strokeWidth="0.7" />
        </pattern>
      </defs>
      {/* unified offset ink drop-shadow */}
      <g transform="translate(1.3 1.7)" opacity="0.2" fill="#1E1B18">{shape}</g>
      <g fill="#FBF6EA">{shape}</g>
      <g fill={`url(#${uid}-hatch)`}>{shape}</g>
      {/* double-ink outline */}
      <g fill="none" stroke="#1E1B18" strokeWidth="1.9" strokeLinejoin="round">{shape}</g>
      <g fill="none" stroke="#1E1B18" strokeOpacity="0.32" strokeWidth="0.8" transform="translate(0.7 0.45)">{shape}</g>
    </>
  );
}

function StudioTile({ uid, companion }: { uid: string; companion?: boolean }) {
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-frost`} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stopColor="#2A323E" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#12161D" stopOpacity="0.95" />
        </linearGradient>
        <linearGradient id={`${uid}-sheen`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.16" />
          <stop offset="60%" stopColor="#FFFFFF" stopOpacity="0.02" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      {companion ? (
        <>
          <circle cx="24" cy="24" r="21" fill={`url(#${uid}-frost)`} />
          <circle cx="24" cy="24" r="21" fill={`url(#${uid}-sheen)`} />
          <circle cx="24" cy="24" r="20.5" fill="none" stroke="#D6DEE8" strokeOpacity="0.24" strokeWidth="1" />
        </>
      ) : (
        <>
          <rect x="3" y="3" width="42" height="42" rx="11" fill={`url(#${uid}-frost)`} />
          <rect x="3" y="3" width="42" height="42" rx="11" fill={`url(#${uid}-sheen)`} />
          <rect x="3.5" y="3.5" width="41" height="41" rx="10.5" fill="none" stroke="#D6DEE8" strokeOpacity="0.22" strokeWidth="1" />
        </>
      )}
    </>
  );
}

const PENS: Record<Mode, Pen> = {
  gaming: {
    ink: "#D5DAE3",
    soft: "#8E96A6",
    accent: "var(--ds-accent, #FF1E3C)",
    fillA: "#D5DAE3",
    fillB: "#D5DAE3",
    fillC: "#D5DAE3",
    fillD: "#D5DAE3",
    paper: "#0B0C10",
    w: 2.2,
    mode: "gaming",
  },
  sketchbook: {
    ink: "#1E1B18",
    soft: "rgba(30, 27, 24, 0.62)",
    accent: "#C84B31",
    fillA: "#C84B31",
    fillB: "#2D5A7B",
    fillC: "#D97706",
    fillD: "#3F6A4B",
    paper: "#FBF6EA",
    w: 1.9,
    mode: "sketchbook",
  },
  studio: {
    ink: "#D6DEE8",
    soft: "rgba(214, 222, 232, 0.6)",
    accent: "var(--ds-accent, #7FD1B9)",
    fillA: "#D6DEE8",
    fillB: "#D6DEE8",
    fillC: "#D6DEE8",
    fillD: "#D6DEE8",
    paper: "#12161D",
    w: 1.6,
    mode: "studio",
  },
};

export function UnifiedLogo(props: AppLogoProps & { id: LogoId; mode: Mode }) {
  const uid = uidOf(useId());
  const p = PENS[props.mode];
  const companion = props.id === "openbot";
  return (
    <Svg {...props}>
      <g data-logo={props.id} data-logo-mode={props.mode}>
        {props.mode === "gaming" ? <GamingTile uid={uid} companion={companion} /> : null}
        {props.mode === "sketchbook" ? <SketchTile uid={uid} companion={companion} /> : null}
        {props.mode === "studio" ? <StudioTile uid={uid} companion={companion} /> : null}
        {companion ? <OpenBotMascot p={p} uid={uid} /> : <Glyph id={props.id} p={p} />}
      </g>
    </Svg>
  );
}
