import { useId, type ReactNode } from "react";
import type { AppLogoProps } from "./index.js";

export type SketchLogoId =
  | "g3-code"
  | "openbot"
  | "explorer"
  | "connections"
  | "usage"
  | "settings"
  | "users"
  | "cluster"
  | "logs"
  | "releases";

const INK = "#2A2520";
const PAPER = "#FBF6EA";
const TERRACOTTA = "#D9603B";
const COBALT = "#3B6FB6";
const SAGE = "#7C9A6E";
const SUN = "#E0B04A";

function Svg(props: AppLogoProps & { children: ReactNode }) {
  const size = props.size ?? 48;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={props.className}
      role={props.title ? "img" : undefined}
      aria-hidden={props.title ? undefined : true}
      style={{ display: "block", overflow: "visible" }}
    >
      {props.title ? <title>{props.title}</title> : null}
      {props.children}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Sketchbook: hand-drawn ink + marker fills on a wobbly paper tile.    */
/* ------------------------------------------------------------------ */

/** Slightly imperfect hand-drawn rounded square. */
const SKETCH_TILE =
  "M 12 4.5 C 24 3.4, 40 4.8, 52.5 4 C 57.5 4.2, 60 7.5, 59.6 12.5 C 60.6 26, 59.4 40, 60 52 C 59.8 57.4, 56.5 60, 51.5 59.6 C 38 60.6, 24 59.4, 12 60 C 6.8 59.8, 4.2 56.6, 4.5 51.5 C 3.5 38, 4.7 25, 4 12.5 C 4.2 7.2, 7 4.6, 12 4.5 Z";

function SketchTile(props: { uid: string; wash: string; children: ReactNode }) {
  return (
    <>
      <defs>
        <pattern id={`${props.uid}-hatch`} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
          <path d="M0 0 V4" stroke={INK} strokeOpacity="0.10" strokeWidth="0.8" />
        </pattern>
      </defs>
      {/* pencil offset shadow */}
      <path d={SKETCH_TILE} transform="translate(1.6 2)" fill="none" stroke={INK} strokeOpacity="0.18" strokeWidth="1.4" />
      <path d={SKETCH_TILE} fill={PAPER} />
      <path d={SKETCH_TILE} fill={props.wash} fillOpacity="0.22" transform="translate(-0.8 -0.6) scale(1.01)" />
      <path d={SKETCH_TILE} fill={`url(#${props.uid}-hatch)`} />
      {props.children}
      <path d={SKETCH_TILE} fill="none" stroke={INK} strokeWidth="2.1" strokeLinejoin="round" strokeLinecap="round" />
      <path d={SKETCH_TILE} fill="none" stroke={INK} strokeOpacity="0.35" strokeWidth="0.9" transform="translate(0.9 0.5)" />
    </>
  );
}

const sketchGlyphs: Record<SketchLogoId, ReactNode> = {
  "g3-code": (
    <>
      {/* marker G */}
      <path d="M 29 20 C 22 17.5, 14.5 21, 14.5 31.5 C 14.5 42, 21 46.5, 29 44.5 L 29.5 34 L 23 34.5" fill="none" stroke={COBALT} strokeWidth="4.4" strokeLinecap="round" strokeLinejoin="round" />
      {/* marker 3 */}
      <path d="M 36 21 C 41 18.5, 49.5 19.5, 49 25.5 C 48.6 29.5, 44 31.5, 40.5 31.8 C 45 32, 50 33.5, 49.5 39 C 49 45.5, 41 46.5, 35.5 43.5" fill="none" stroke={TERRACOTTA} strokeWidth="4.4" strokeLinecap="round" />
      {/* pencil underline squiggle */}
      <path d="M 18 52 q 5 -3 10 0 t 10 0 t 10 0" fill="none" stroke={INK} strokeOpacity="0.45" strokeWidth="1.4" strokeLinecap="round" />
    </>
  ),
  openbot: (
    <>
      {/* furry fox head, hand inked */}
      <path
        d="M 32 17 C 38 16.5, 43 19, 45.5 22 L 52 9.5 C 53.5 16, 53 21.5, 51.5 25.5 C 54.5 30, 54 36, 51 40 C 53 42.5, 50.5 45.5, 47.5 46 C 44 52, 37.5 55, 32 55 C 26.5 55, 20 52, 16.5 46 C 13.5 45.5, 11 42.5, 13 40 C 10 36, 9.5 30, 12.5 25.5 C 11 21.5, 10.5 16, 12 9.5 L 18.5 22 C 21 19, 26 16.5, 32 17 Z"
        fill="#E9C9A3"
        stroke={INK}
        strokeWidth="2.1"
        strokeLinejoin="round"
      />
      {/* inner ears */}
      <path d="M 47 20 L 49.5 13.5 L 50.5 21 Z M 17 20 L 14.5 13.5 L 13.5 21 Z" fill={TERRACOTTA} fillOpacity="0.55" stroke={INK} strokeOpacity="0.6" strokeWidth="1" />
      {/* fur tufts */}
      <path d="M 12 31 l -3.5 2 l 3.5 1.5 M 52 31 l 3.5 2 l -3.5 1.5 M 20 50 l -1.5 3.5 M 44 50 l 1.5 3.5" stroke={INK} strokeWidth="1.5" strokeLinecap="round" fill="none" />
      {/* muzzle */}
      <path d="M 24 41 C 26 47, 38 47, 40 41 C 37 38.5, 27 38.5, 24 41 Z" fill={PAPER} stroke={INK} strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M 30 41.5 Q 32 43.5 34 41.5 Q 32 40.5 30 41.5 Z" fill={INK} />
      <path d="M 32 43 V 45.5" stroke={INK} strokeWidth="1.2" strokeLinecap="round" />
      {/* happy closed eyes */}
      <path d="M 20.5 32 Q 24 28.5 27.5 32 M 36.5 32 Q 40 28.5 43.5 32" fill="none" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
      {/* blush */}
      <path d="M 18 37 h 4 M 42 37 h 4" stroke={TERRACOTTA} strokeOpacity="0.6" strokeWidth="2.4" strokeLinecap="round" />
      {/* little pencil scarf */}
      <path d="M 22 54 Q 32 58 42 54" fill="none" stroke={COBALT} strokeWidth="2.6" strokeLinecap="round" />
    </>
  ),
  explorer: (
    <>
      <path d="M 13 22 C 13 19, 15 18, 18 18 L 26 18 L 30 22.5 L 47 22.5 C 50 22.5 51 24 51 27 L 51 30 L 13 30 Z" fill={SUN} fillOpacity="0.55" stroke={INK} strokeWidth="1.9" strokeLinejoin="round" />
      <path d="M 11.5 30.5 L 53 29.5 L 49.5 47 C 49 48.5 48 49 46.5 49 L 16 49.5 C 14.5 49.5 13.5 48.5 13.2 47 Z" fill={SUN} fillOpacity="0.3" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <path d="M 20 36 h 16 M 20 41 h 10" stroke={INK} strokeOpacity="0.45" strokeWidth="1.5" strokeLinecap="round" />
    </>
  ),
  connections: (
    <>
      <path d="M 22 24 C 27 30, 30 32, 33 33 M 41 22 C 38 27, 36 30, 34 32 M 32 42 C 32 39, 32.5 37, 33 35" stroke={INK} strokeWidth="1.8" strokeLinecap="round" fill="none" strokeDasharray="0.1 4" />
      <circle cx="20" cy="21" r="6.5" fill={COBALT} fillOpacity="0.45" stroke={INK} strokeWidth="1.9" />
      <circle cx="44" cy="19" r="5.5" fill={TERRACOTTA} fillOpacity="0.5" stroke={INK} strokeWidth="1.9" />
      <circle cx="33" cy="34" r="6" fill={SUN} fillOpacity="0.55" stroke={INK} strokeWidth="1.9" />
      <circle cx="31" cy="46" r="5" fill={SAGE} fillOpacity="0.55" stroke={INK} strokeWidth="1.9" />
      <path d="M 33 39 L 31.5 42" stroke={INK} strokeWidth="1.8" strokeLinecap="round" />
    </>
  ),
  usage: (
    <>
      <path d="M 14 48.5 H 51" stroke={INK} strokeWidth="2" strokeLinecap="round" />
      <path d="M 17 47 V 36 H 24 V 47 Z" fill={COBALT} fillOpacity="0.45" stroke={INK} strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M 28 47 V 27 H 35 V 47 Z" fill={TERRACOTTA} fillOpacity="0.5" stroke={INK} strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M 39 47 V 18.5 H 46 V 47 Z" fill={SAGE} fillOpacity="0.55" stroke={INK} strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M 16 30 L 26 22 L 33 25 L 47 13" fill="none" stroke={INK} strokeOpacity="0.55" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="3 3" />
    </>
  ),
  settings: (
    <>
      <path
        d="M 28 13 H 36 L 37 18.5 L 41.5 20.5 L 46 17.5 L 51.5 23 L 48.5 27.5 L 50.5 32 L 56 33 V 41 L 50.5 42 L 48.5 46.5 L 51.5 51 L 46 56.5 L 41.5 53.5 L 37 55.5 L 36 61 H 28 L 27 55.5 L 22.5 53.5 L 18 56.5 L 12.5 51 L 15.5 46.5 L 13.5 42 L 8 41 V 33 L 13.5 32 L 15.5 27.5 L 12.5 23 L 18 17.5 L 22.5 20.5 L 27 18.5 Z"
        transform="translate(0 -5) scale(1)"
        fill={SAGE} fillOpacity="0.35" stroke={INK} strokeWidth="1.9" strokeLinejoin="round"
      />
      <circle cx="32" cy="32" r="7" fill={PAPER} stroke={INK} strokeWidth="1.9" />
      <circle cx="32" cy="32" r="2.4" fill={TERRACOTTA} />
    </>
  ),
  users: (
    <>
      <circle cx="41" cy="25" r="6" fill={COBALT} fillOpacity="0.4" stroke={INK} strokeWidth="1.8" />
      <path d="M 32 46 C 32 38, 36 34.5, 41 34.5 C 46 34.5, 50 38, 50 46" fill={COBALT} fillOpacity="0.25" stroke={INK} strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="25" cy="24" r="7.5" fill={TERRACOTTA} fillOpacity="0.45" stroke={INK} strokeWidth="2" />
      <path d="M 13 48 C 13 38, 18 33.5, 25 33.5 C 32 33.5, 37 38, 37 48" fill={TERRACOTTA} fillOpacity="0.28" stroke={INK} strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  cluster: (
    <>
      {[16, 27.5, 39].map((y, i) => (
        <g key={y}>
          <path d={`M 14 ${y} H 50 V ${y + 8.5} H 14 Z`} fill={[COBALT, TERRACOTTA, SAGE][i]} fillOpacity="0.32" stroke={INK} strokeWidth="1.8" strokeLinejoin="round" />
          <path d={`M 18 ${y + 4.2} H 32`} stroke={INK} strokeOpacity="0.5" strokeWidth="1.4" strokeLinecap="round" />
          <circle cx="45" cy={y + 4.2} r="1.8" fill={i === 2 ? SUN : SAGE} stroke={INK} strokeWidth="0.8" />
        </g>
      ))}
    </>
  ),
  logs: (
    <>
      <path d="M 15 14.5 H 42 L 49 21.5 V 50 H 15 Z" fill={PAPER} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <path d="M 42 14.5 V 21.5 H 49" fill="none" stroke={INK} strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M 20 28 h 22 M 20 34 h 18 M 20 40 h 24 M 20 45 h 12" stroke={INK} strokeOpacity="0.55" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M 20 28 h 8" stroke={TERRACOTTA} strokeWidth="2.2" strokeLinecap="round" />
    </>
  ),
  releases: (
    <>
      <path d="M 32 13 L 50 21.5 L 32 30 L 14 21.5 Z" fill={SUN} fillOpacity="0.55" stroke={INK} strokeWidth="1.9" strokeLinejoin="round" />
      <path d="M 14 21.5 L 32 30 V 51 L 14 42.5 Z" fill={TERRACOTTA} fillOpacity="0.35" stroke={INK} strokeWidth="1.9" strokeLinejoin="round" />
      <path d="M 50 21.5 L 32 30 V 51 L 50 42.5 Z" fill={COBALT} fillOpacity="0.3" stroke={INK} strokeWidth="1.9" strokeLinejoin="round" />
      <path d="M 23 17.5 L 41 26" stroke={TERRACOTTA} strokeWidth="2.4" strokeLinecap="round" />
    </>
  ),
};

const sketchWash: Record<SketchLogoId, string> = {
  "g3-code": COBALT,
  openbot: SUN,
  explorer: SUN,
  connections: SAGE,
  usage: COBALT,
  settings: SAGE,
  users: TERRACOTTA,
  cluster: COBALT,
  logs: SUN,
  releases: TERRACOTTA,
};

export function SketchLogo(props: AppLogoProps & { id: SketchLogoId }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <Svg {...props}>
      <SketchTile uid={uid} wash={sketchWash[props.id]}>
        {sketchGlyphs[props.id]}
      </SketchTile>
    </Svg>
  );
}

/* ------------------------------------------------------------------ */
/* Studio: frosted monochrome precision tiles with one emerald accent.  */
/* ------------------------------------------------------------------ */

const ICE = "#D6DEE8";
const EMERALD = "var(--ds-accent, #7FD1B9)";

function StudioTile(props: { uid: string; children: ReactNode }) {
  const { uid } = props;
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-frost`} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stopColor="#2A323E" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#12161D" stopOpacity="0.95" />
        </linearGradient>
        <linearGradient id={`${uid}-sheen`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.18" />
          <stop offset="55%" stopColor="#FFFFFF" stopOpacity="0.02" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="3" y="3" width="58" height="58" rx="16" fill={`url(#${uid}-frost)`} />
      <rect x="3" y="3" width="58" height="58" rx="16" fill={`url(#${uid}-sheen)`} />
      <rect x="3.6" y="3.6" width="56.8" height="56.8" rx="15.4" fill="none" stroke={ICE} strokeOpacity="0.22" strokeWidth="1" />
      {props.children}
    </>
  );
}

const studioGlyphs: Record<SketchLogoId, ReactNode> = {
  "g3-code": (
    <>
      <path d="M 30 19 H 19 L 14 24 V 40 L 19 45 H 30 V 33 H 23.5" fill="none" stroke={ICE} strokeWidth="3.2" strokeLinejoin="miter" />
      <path d="M 36 19 H 47 L 50 22 V 28.5 L 47 32 L 50 35.5 V 42 L 47 45 H 36" fill="none" stroke={EMERALD} strokeWidth="3.2" strokeLinejoin="miter" />
      <path d="M 43 32 H 47" stroke={EMERALD} strokeWidth="3.2" />
    </>
  ),
  openbot: (
    <>
      <path d="M 32 15 C 38 15, 42 17, 44 19 L 51 9 C 52.5 15, 52 20, 51 23.5 C 54 28, 54 34, 51.5 38.5 C 53 41, 51 43.5 48.5 44 C 45.5 50, 38.5 53, 32 53 C 25.5 53, 18.5 50, 15.5 44 C 13 43.5, 11 41, 12.5 38.5 C 10 34, 10 28, 13 23.5 C 12 20, 11.5 15, 13 9 L 20 19 C 22 17, 26 15, 32 15 Z" fill="none" stroke={ICE} strokeWidth="2" strokeLinejoin="round" />
      <path d="M 19 31 H 45 L 42.5 36.5 H 21.5 Z" fill={EMERALD} fillOpacity="0.18" stroke={EMERALD} strokeWidth="1.4" strokeLinejoin="round" />
      <circle cx="26" cy="33.7" r="1.5" fill={EMERALD} />
      <circle cx="38" cy="33.7" r="1.5" fill={EMERALD} />
      <path d="M 29 44 Q 32 46 35 44" fill="none" stroke={ICE} strokeOpacity="0.7" strokeWidth="1.4" strokeLinecap="round" />
    </>
  ),
  explorer: (
    <>
      <path d="M 14 21 H 26 L 30 25 H 50 V 46 H 14 Z" fill="none" stroke={ICE} strokeWidth="2" strokeLinejoin="round" />
      <path d="M 14 30 H 50" stroke={ICE} strokeOpacity="0.45" strokeWidth="1.2" />
      <path d="M 20 38 H 34" stroke={EMERALD} strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  connections: (
    <>
      <path d="M 21 23 L 33 34 L 44 20 M 33 34 L 31 46" stroke={ICE} strokeOpacity="0.6" strokeWidth="1.4" />
      <circle cx="21" cy="23" r="5" fill="#161B23" stroke={ICE} strokeWidth="1.8" />
      <circle cx="44" cy="20" r="4.2" fill="#161B23" stroke={ICE} strokeWidth="1.8" />
      <circle cx="33" cy="34" r="5" fill="#161B23" stroke={EMERALD} strokeWidth="1.8" />
      <circle cx="31" cy="46" r="3.8" fill="#161B23" stroke={ICE} strokeWidth="1.8" />
    </>
  ),
  usage: (
    <>
      <path d="M 17 46 A 16 16 0 1 1 47 46" fill="none" stroke={ICE} strokeOpacity="0.35" strokeWidth="3" strokeLinecap="round" />
      <path d="M 17 46 A 16 16 0 0 1 40 24" fill="none" stroke={EMERALD} strokeWidth="3" strokeLinecap="round" />
      <path d="M 32 40 L 40 30" stroke={ICE} strokeWidth="2" strokeLinecap="round" />
      <circle cx="32" cy="40" r="2.2" fill={ICE} />
    </>
  ),
  settings: (
    <>
      <path d="M 16 24 H 48 M 16 32 H 48 M 16 40 H 48" stroke={ICE} strokeOpacity="0.7" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="26" cy="24" r="3.4" fill="#161B23" stroke={EMERALD} strokeWidth="1.8" />
      <circle cx="39" cy="32" r="3.4" fill="#161B23" stroke={ICE} strokeWidth="1.8" />
      <circle cx="23" cy="40" r="3.4" fill="#161B23" stroke={ICE} strokeWidth="1.8" />
    </>
  ),
  users: (
    <>
      <circle cx="41" cy="25" r="5.5" fill="none" stroke={ICE} strokeOpacity="0.55" strokeWidth="1.8" />
      <path d="M 33 45 C 33 38, 36.5 35, 41 35 C 45.5 35, 49 38, 49 45" fill="none" stroke={ICE} strokeOpacity="0.55" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="25" cy="24" r="7" fill="none" stroke={ICE} strokeWidth="2" />
      <path d="M 14 47 C 14 38.5, 18.5 34, 25 34 C 31.5 34, 36 38.5, 36 47" fill="none" stroke={ICE} strokeWidth="2" strokeLinecap="round" />
      <path d="M 14 47 H 36" stroke={EMERALD} strokeWidth="1.6" strokeLinecap="round" />
    </>
  ),
  cluster: (
    <>
      {[17, 28, 39].map((y, i) => (
        <g key={y}>
          <rect x="14" y={y} width="36" height="8" rx="2" fill="none" stroke={ICE} strokeOpacity={i === 1 ? 1 : 0.6} strokeWidth="1.6" />
          <path d={`M 18 ${y + 4} H 30`} stroke={ICE} strokeOpacity="0.45" strokeWidth="1.2" />
          <circle cx="45" cy={y + 4} r="1.5" fill={i === 1 ? EMERALD : ICE} fillOpacity={i === 1 ? 1 : 0.6} />
        </g>
      ))}
    </>
  ),
  logs: (
    <>
      <rect x="14" y="15" width="36" height="34" rx="4" fill="none" stroke={ICE} strokeWidth="1.8" />
      <path d="M 19 26 L 23 29 L 19 32" fill="none" stroke={EMERALD} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M 26 32 H 33" stroke={EMERALD} strokeWidth="1.8" strokeLinecap="round" />
      <path d="M 19 38 H 44 M 19 43 H 37" stroke={ICE} strokeOpacity="0.5" strokeWidth="1.6" strokeLinecap="round" />
    </>
  ),
  releases: (
    <>
      <path d="M 32 13 L 49 21 L 32 29 L 15 21 Z" fill="none" stroke={ICE} strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M 15 21 L 32 29 V 50 L 15 42 Z M 49 21 L 32 29 V 50 L 49 42 Z" fill="none" stroke={ICE} strokeOpacity="0.7" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M 23.5 17 L 40.5 25" stroke={EMERALD} strokeWidth="1.8" />
    </>
  ),
};

export function StudioLogo(props: AppLogoProps & { id: SketchLogoId }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <Svg {...props}>
      <StudioTile uid={uid}>{studioGlyphs[props.id]}</StudioTile>
    </Svg>
  );
}
