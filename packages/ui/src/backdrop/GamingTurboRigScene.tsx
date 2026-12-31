import type { BackdropSceneProps } from "../theme/types.js";

/**
 * Rough-edged industrial turbine blade: chamfered, faceted leading edge,
 * stepped trailing edge and a machined vent slot. Drawn around the origin,
 * pointing up.
 */
const BLADE =
  "M -6 -22 L -12 -36 L -10 -44 L -17 -52 L -15 -60 L -24 -70 L -22 -78 L -31 -86 L -26 -93 L -14 -96 L -4 -92 L 4 -84 L 8 -72 L 7 -62 L 10 -52 L 7 -42 L 8 -32 L 5 -22 Z";
/** Facet lines that split the blade into machined planes. */
const BLADE_FACETS = [
  "M -12 -36 L -2 -40 L 8 -32",
  "M -17 -52 L -3 -56 L 10 -52",
  "M -24 -70 L -8 -74 L 8 -72",
  "M -31 -86 L -16 -88 L 4 -84",
];
const BLADE_EDGE = "M -26 -93 L -14 -96 L -4 -92 L 4 -84 L 8 -72";
const BLADES = Array.from({ length: 11 }, (_, i) => i * (360 / 11));

// Reduced from 8 to 3 perimeter tracks so the twin turbines remain the focal animation
const PULSE_TRACKS: Array<{ d: string; mod: string }> = [
  { d: "M0 214 H214 L262 262 H520", mod: "ds-pulse-a" },
  { d: "M1600 812 H1436 L1392 768 H1250", mod: "ds-pulse-b" },
  { d: "M1600 180 H1390 L1344 226 H1164", mod: "ds-pulse-c" },
];

function polar(r: number, deg: number): [number, number] {
  const a = ((deg - 90) * Math.PI) / 180;
  return [Math.round(Math.cos(a) * r * 100) / 100, Math.round(Math.sin(a) * r * 100) / 100];
}

/** Notched, stepped outer shroud: a gear-like industrial ring with chamfered teeth. */
function notchedRing(teeth: number, rOuter: number, rInner: number): string {
  const pts: string[] = [];
  const step = 360 / teeth;
  for (let i = 0; i < teeth; i++) {
    const base = i * step;
    const seq: Array<[number, number]> = [
      [rInner, base + step * 0.08],
      [rOuter, base + step * 0.2],
      [rOuter, base + step * 0.46],
      [rInner, base + step * 0.58],
      [rInner - 3, base + step * 0.72],
      [rInner, base + step * 0.86],
    ];
    for (const [r, deg] of seq) {
      const [x, y] = polar(r, deg);
      pts.push(`${x} ${y}`);
    }
  }
  return `M ${pts.join(" L ")} Z`;
}

const SHROUD = notchedRing(16, 132, 121);
const SHROUD_INNER = notchedRing(16, 124, 116);
const SHROUD_VENTS = Array.from({ length: 16 }, (_, i) => i * (360 / 16) + 360 / 32);

/** Static outer housing, shroud, intake well, bolts, and rear stators. */
function TurboFanHousing(props: { uid: string; cx: number; cy: number; scale: number }) {
  const { uid } = props;
  return (
    <g transform={`translate(${props.cx} ${props.cy}) scale(${props.scale})`}>
      {/* notched industrial shroud */}
      <path d={SHROUD} fill={`url(#${uid}-housing)`} stroke="var(--ds-scene-ring)" strokeOpacity="0.45" strokeWidth="1" strokeLinejoin="miter" />
      <path d={SHROUD_INNER} fill="none" stroke="var(--ds-scene-line)" strokeOpacity="0.35" strokeWidth="0.8" strokeLinejoin="miter" />
      {/* machined vent slots on the shroud */}
      {SHROUD_VENTS.map((deg) => (
        <g key={deg} transform={`rotate(${deg})`}>
          <path d="M -2.2 -128 H 2.2 L 1.4 -122 H -1.4 Z" fill="#000" fillOpacity="0.65" />
        </g>
      ))}
      <circle r="118" fill="none" stroke="#000" strokeOpacity="0.7" strokeWidth="5" />
      <circle r="112" fill="var(--ds-bg-deep)" />
      <circle r="112" fill={`url(#${uid}-intake)`} />
      {/* accent rim: dashed segments follow the accent color */}
      <circle r="115" fill="none" stroke="var(--ds-scene-line)" strokeOpacity="0.6" strokeWidth="1.2" strokeDasharray="26 18 4 18" />
      {/* housing bolts on chamfered plates */}
      {[45, 135, 225, 315].map((deg) => {
        const a = (deg * Math.PI) / 180;
        return (
          <g key={deg} transform={`translate(${Math.cos(a) * 118} ${Math.sin(a) * 118}) rotate(${deg})`}>
            <path d="M -4 -3 H 3 L 4 -2 V 3 L 3 4 H -3 L -4 3 Z" fill="var(--ds-scene-hub-a)" stroke="#000" strokeOpacity="0.6" strokeWidth="0.6" />
            <path d="M -1.8 0 H 1.8" stroke="#000" strokeOpacity="0.7" strokeWidth="0.7" />
          </g>
        );
      })}
      {/* stators behind the rotor: angular struts */}
      <g opacity="0.38">
        {[15, 75, 135, 195, 255, 315].map((deg) => (
          <path key={deg} d="M -2 -30 L 2 -30 L 4 -104 L 1 -108 L -4 -104 Z" fill="var(--ds-scene-blade-edge)" transform={`rotate(${deg})`} />
        ))}
      </g>
      {/* rim light */}
      <circle r="112" fill="none" stroke="var(--ds-scene-line)" strokeOpacity="0.12" strokeWidth="10" />
    </g>
  );
}

/**
 * Standalone compositor-promoted rotor SVG. Because the rotating element is an
 * isolated HTML-level <svg>, Chromium rasterizes the 11 chamfered faceted blades
 * once into a cached layer and rotates that texture on the compositor thread.
 */
function TurboFanRotorLayer(props: {
  uid: string;
  side: "left" | "right";
  cx: number;
  cy: number;
  scale: number;
  reverse?: boolean;
  delay?: string;
}) {
  const { uid, side, cx, cy, scale } = props;
  const r = 112;
  const diameter = r * 2 * scale;
  const widthPct = (diameter / 1600) * 100;
  const heightPct = (diameter / 1000) * 100;
  const leftPct = (cx / 1600) * 100 - widthPct / 2;
  const topPct = (cy / 1000) * 100 - heightPct / 2;
  const bladeGradId = `${uid}-rblade-${side}`;
  const hubGradId = `${uid}-rhub-${side}`;

  return (
    <div
      className={`ds-fan-unit ds-fan-${side} ds-fan-rotor-slot`}
      style={{
        left: `${leftPct}%`,
        top: `${topPct}%`,
        width: `${widthPct}%`,
        height: `${heightPct}%`,
      }}
    >
      <svg
        className={props.reverse ? "ds-fan-rotor ds-fan-rotor-rev ds-fan-rotor-svg" : "ds-fan-rotor ds-fan-rotor-svg"}
        style={props.delay ? { animationDelay: props.delay } : undefined}
        viewBox={`${-r} ${-r} ${r * 2} ${r * 2}`}
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <linearGradient id={bladeGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="var(--ds-scene-blade-a)" />
            <stop offset="100%" stopColor="var(--ds-scene-blade-b)" />
          </linearGradient>
          <radialGradient id={hubGradId} cx="35%" cy="30%" r="70%">
            <stop offset="0%" stopColor="var(--ds-scene-hub-a)" />
            <stop offset="100%" stopColor="var(--ds-scene-hub-b)" />
          </radialGradient>
        </defs>
        {BLADES.map((deg) => (
          <g key={deg} transform={`rotate(${deg})`}>
            <path d={BLADE} fill={`url(#${bladeGradId})`} stroke="var(--ds-scene-blade-edge)" strokeOpacity="0.7" strokeWidth="0.9" strokeLinejoin="miter" />
            <g stroke="#FFFFFF" strokeOpacity="0.12" strokeWidth="0.6">
              {BLADE_FACETS.map((d) => (
                <path key={d} d={d} />
              ))}
            </g>
            {/* machined vent slot */}
            <path d="M -8 -64 L -3 -66 L -2 -58 L -7 -56 Z" fill="#000" fillOpacity="0.55" stroke="var(--ds-scene-blade-edge)" strokeOpacity="0.5" strokeWidth="0.5" />
            <path d={BLADE_EDGE} fill="none" stroke="#FFFFFF" strokeOpacity="0.42" strokeWidth="1.1" strokeLinejoin="miter" />
            <path d="M 7 -62 L 10 -52 L 7 -42" fill="none" stroke="var(--ds-scene-line)" strokeOpacity="0.45" strokeWidth="0.9" />
          </g>
        ))}
        {/* motion smear */}
        <circle r="92" fill="none" stroke="#FFFFFF" strokeOpacity="0.025" strokeWidth="40" />
        {/* hub: chamfered octagon */}
        <path d="M -11 -27 H 11 L 27 -11 V 11 L 11 27 H -11 L -27 11 V -11 Z" fill={`url(#${hubGradId})`} stroke="var(--ds-scene-ring)" strokeOpacity="0.55" strokeWidth="0.8" />
        <path d="M -8 -21 H 8 L 21 -8 V 8 L 8 21 H -8 L -21 8 V -8 Z" fill="none" stroke="#FFFFFF" strokeOpacity="0.08" strokeWidth="0.8" />
        <circle r="15" fill="none" stroke="var(--ds-scene-line)" strokeOpacity="0.75" strokeWidth="1.2" strokeDasharray="14 6" />
        <path d="M -3 -6 H 3 L 6 -3 V 3 L 3 6 H -3 L -6 3 V -3 Z" fill="var(--ds-scene-hub-b)" stroke="var(--ds-scene-ring)" strokeOpacity="0.6" strokeWidth="0.8" />
        <path d="M 0 -27 L 0 -22" stroke="var(--ds-scene-line)" strokeWidth="2" strokeLinecap="butt" />
      </svg>
    </div>
  );
}

/**
 * Flagship Gaming scene: matte obsidian base, carbon micro-grid, stray accent
 * circuit lines with traveling pulses, and two rough-edged industrial turbo
 * fans spinning in the center. Static artwork sits in one cached SVG; the twin
 * rotors and 3 pulse beads animate on isolated compositor layers.
 */
export function GamingTurboRigScene({ uid }: BackdropSceneProps) {
  return (
    <>
      <svg
        className="ds-scene"
        viewBox="0 0 1600 1000"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <pattern id={`${uid}-carbon`} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(0)">
            <path d="M 8 0 L 0 0 0 8" fill="none" stroke="var(--ds-scene-grid)" strokeWidth="0.8" />
          </pattern>
          <pattern id={`${uid}-macro`} width="80" height="80" patternUnits="userSpaceOnUse">
            <path d="M 80 0 L 0 0 0 80" fill="none" stroke="var(--ds-scene-grid)" strokeOpacity="1.6" strokeWidth="1" />
          </pattern>
          <radialGradient id={`${uid}-vig`} cx="50%" cy="50%" r="72%">
            <stop offset="45%" stopColor="var(--ds-scene-vignette)" stopOpacity="0" />
            <stop offset="100%" stopColor="var(--ds-scene-vignette)" stopOpacity="0.85" />
          </radialGradient>
          <radialGradient id={`${uid}-center-glow`} cx="50%" cy="50%" r="55%">
            <stop offset="0%" stopColor="var(--ds-scene-line)" stopOpacity="0.16" />
            <stop offset="55%" stopColor="var(--ds-scene-line)" stopOpacity="0.04" />
            <stop offset="100%" stopColor="var(--ds-scene-line)" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`${uid}-housing`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="var(--ds-scene-hub-a)" />
            <stop offset="50%" stopColor="var(--ds-scene-blade-b)" />
            <stop offset="100%" stopColor="var(--ds-scene-hub-b)" />
          </linearGradient>
          <radialGradient id={`${uid}-intake`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#000000" stopOpacity="0.9" />
            <stop offset="78%" stopColor="#000000" stopOpacity="0.4" />
            <stop offset="100%" stopColor="var(--ds-scene-line)" stopOpacity="0.22" />
          </radialGradient>
        </defs>

        <rect width="1600" height="1000" fill="var(--ds-scene-base)" />
        <rect width="1600" height="1000" fill={`url(#${uid}-carbon)`} />
        <rect width="1600" height="1000" fill={`url(#${uid}-macro)`} />
        <rect width="1600" height="1000" fill={`url(#${uid}-vig)`} />

        {/* PCB circuit traces (static) */}
        <g stroke="var(--ds-scene-line-soft)" strokeWidth="1" fill="none">
          <path d="M0 180 H180 L230 230 H440" />
          <path d="M0 214 H214 L262 262 H520" />
          <path d="M0 820 H240 L300 760 H420" />
          <path d="M1600 180 H1390 L1344 226 H1164" />
          <path d="M1600 812 H1436 L1392 768 H1250" />
          <path d="M460 0 V70 L502 112 H652" />
          <path d="M1140 1000 V930 L1098 888 H968" />
        </g>

        {/* stray secondary circuit threads */}
        <g stroke="var(--ds-scene-line-soft)" strokeOpacity="0.55" strokeWidth="0.9" fill="none">
          <path d="M0 150 H150 L190 190 H330 L360 160 H470" />
          <path d="M180 180 L208 208 H318" />
          <path d="M260 160 L290 140 H390" />
          <path d="M0 320 H90 L124 354 V420" />
          <path d="M90 320 L130 380 H180" />
          <path d="M0 640 H110 L146 604 V530" />
          <path d="M110 640 L160 590 H210" />
          <path d="M0 760 H150 L196 714 H330 L360 744" />
          <path d="M0 910 H210 L260 860 H330" />
          <path d="M240 820 L280 908 H410" />
          <path d="M420 1000 V950 L460 910 H540 L570 880" />
          <path d="M1600 120 H1440 L1390 70 H1320" />
          <path d="M1390 180 L1350 118 H1310" />
          <path d="M1240 0 V50 L1200 90 H1096" />
          <path d="M1140 0 V30 L1080 70 H870" />
          <path d="M1600 410 H1500 L1460 450 V520" />
          <path d="M1500 410 L1460 480 H1420" />
          <path d="M1600 620 H1490 L1440 570 H1400" />
          <path d="M1600 880 H1480 L1430 930 H1300 L1270 900" />
          <path d="M1436 812 L1380 948 H1320" />
          <path d="M1220 1000 V960 L1180 920 H1060" />
          <path d="M720 1000 V960 L750 940 H790" />
        </g>

        {/* circuit solder pads */}
        <g fill="var(--ds-scene-base)" stroke="var(--ds-scene-line)" strokeWidth="1.2">
          <circle cx="440" cy="230" r="3" />
          <circle cx="420" cy="760" r="3" />
          <circle cx="1210" cy="226" r="3" />
          <circle cx="1250" cy="768" r="3" />
          <circle cx="652" cy="112" r="2.5" />
          <circle cx="968" cy="888" r="2.5" />
        </g>
        <g fill="var(--ds-scene-base)" stroke="var(--ds-scene-line)" strokeOpacity="0.5" strokeWidth="1">
          <circle cx="440" cy="160" r="2.6" />
          <circle cx="318" cy="208" r="2.2" />
          <circle cx="290" cy="140" r="2.2" />
          <circle cx="180" cy="380" r="2.2" />
          <circle cx="210" cy="590" r="2.2" />
          <circle cx="330" cy="860" r="2.6" />
          <circle cx="280" cy="908" r="2.2" />
          <circle cx="570" cy="880" r="2.4" />
          <circle cx="1320" cy="70" r="2.4" />
          <circle cx="1310" cy="118" r="2.2" />
          <circle cx="1120" cy="90" r="2.6" />
          <circle cx="870" cy="70" r="2.2" />
          <circle cx="1420" cy="480" r="2.2" />
          <circle cx="1400" cy="570" r="2.2" />
          <circle cx="1270" cy="900" r="2.6" />
          <circle cx="1320" cy="948" r="2.2" />
          <circle cx="1060" cy="920" r="2.2" />
          <circle cx="790" cy="940" r="2.2" />
        </g>

        {/* static pulse track lines */}
        <g className="ds-scene-pulses" fill="none" strokeLinecap="round">
          {PULSE_TRACKS.map((track) => (
            <path key={track.d} className="ds-pulse-track" d={track.d} />
          ))}
        </g>

        {/* center glow */}
        <ellipse cx="800" cy="500" rx="680" ry="420" fill={`url(#${uid}-center-glow)`} />

        {/* static outer fan shrouds & stators */}
        <g className="ds-fan-unit ds-fan-left">
          <TurboFanHousing uid={uid} cx={520} cy={500} scale={1.8} />
        </g>
        <g className="ds-fan-unit ds-fan-right">
          <TurboFanHousing uid={uid} cx={1080} cy={500} scale={1.8} />
        </g>
      </svg>

      {/* Compositor-promoted dynamic layers aligned 1:1 with the 1600x1000 slice stage */}
      <div className="ds-scene-stage" aria-hidden="true">
        <span className="ds-pulse-bead ds-pulse-a" />
        <span className="ds-pulse-bead ds-pulse-b" />
        <span className="ds-pulse-bead ds-pulse-c" />
        <TurboFanRotorLayer uid={uid} side="left" cx={520} cy={500} scale={1.8} />
        <TurboFanRotorLayer uid={uid} side="right" cx={1080} cy={500} scale={1.8} reverse delay="-1.3s" />
      </div>
    </>
  );
}
