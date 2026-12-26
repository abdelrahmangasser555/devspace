import type { BackdropSceneProps } from "../theme/types.js";

const BUSES = [
  "M800 500 H980 L1040 440 H1280 L1330 390 H1600",
  "M800 500 H980 L1040 560 H1260 L1320 620 H1600",
  "M800 500 H620 L560 440 H340 L290 390 H0",
  "M800 500 H620 L560 560 H320 L260 620 H0",
  "M800 500 V340 L860 280 V120 L910 70 V0",
  "M800 500 V340 L740 280 V140 L690 90 V0",
  "M800 500 V660 L860 720 V860 L910 910 V1000",
  "M800 500 V660 L740 720 V880 L690 930 V1000",
  "M800 500 H1040 L1100 440 V250 L1160 190 H1400",
  "M800 500 H560 L500 560 V760 L440 820 H220",
];

/** Silicon Bus Matrix: central die with symmetric 45° bus lanes and traveling data packets. */
export function SiliconBusMatrixScene({ uid }: BackdropSceneProps) {
  const pins = Array.from({ length: 14 }, (_, i) => i);
  return (
    <svg className="ds-scene" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <pattern id={`${uid}-grid`} width="32" height="32" patternUnits="userSpaceOnUse">
          <path d="M32 0 H0 V32" fill="none" stroke="var(--ds-scene-grid)" strokeWidth="0.5" />
        </pattern>
        <radialGradient id={`${uid}-dieglow`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--ds-scene-line)" stopOpacity="0.22" />
          <stop offset="100%" stopColor="var(--ds-scene-line)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${uid}-die`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#1C212B" />
          <stop offset="55%" stopColor="#0C0E13" />
          <stop offset="100%" stopColor="#050608" />
        </linearGradient>
        <radialGradient id={`${uid}-vignette`} cx="50%" cy="48%" r="74%">
          <stop offset="0%" stopColor="var(--ds-scene-vignette)" stopOpacity="0" />
          <stop offset="66%" stopColor="var(--ds-scene-vignette)" stopOpacity="0.22" />
          <stop offset="100%" stopColor="var(--ds-scene-vignette)" stopOpacity="0.86" />
        </radialGradient>
      </defs>
      <rect width="1600" height="1000" fill="var(--ds-scene-base)" />
      <rect width="1600" height="1000" fill={`url(#${uid}-grid)`} />
      <ellipse cx="800" cy="500" rx="520" ry="360" fill={`url(#${uid}-dieglow)`} />

      <g fill="none" strokeLinecap="square" strokeLinejoin="miter">
        {BUSES.map((d, i) => (
          <path key={d} d={d} stroke={i % 3 === 0 ? "var(--ds-scene-ring)" : "var(--ds-scene-line)"} strokeOpacity={i % 3 === 0 ? 0.38 : 0.42} strokeWidth={i % 2 === 0 ? 1.4 : 1} />
        ))}
        <path d="M800 500 H1000 L1060 440" stroke="var(--ds-titanium)" strokeOpacity="0.18" strokeWidth="1" />
        <path d="M800 500 H600 L540 560" stroke="var(--ds-titanium)" strokeOpacity="0.18" strokeWidth="1" />
      </g>

      {BUSES.map((d, i) => (
        <circle
          key={d}
          r={i % 2 === 0 ? 3.2 : 2.4}
          fill={i % 3 === 0 ? "var(--ds-titanium)" : "var(--ds-scene-line)"}
          className={`ds-packet ds-packet-${i % 4}`}
          style={{ offsetPath: `path("${d}")` }}
        />
      ))}

      <g transform="translate(800 500)">
        <rect x="-168" y="-168" width="336" height="336" fill="none" stroke="var(--ds-scene-ring)" strokeOpacity="0.45" strokeWidth="1.2" />
        <rect x="-148" y="-148" width="296" height="296" fill={`url(#${uid}-die)`} stroke="var(--ds-scene-line)" strokeOpacity="0.55" strokeWidth="1.4" />
        {pins.map((i) => {
          const o = -130 + i * 20;
          return (
            <g key={i} fill="var(--ds-scene-ring)" fillOpacity="0.7">
              <rect x={o} y="-176" width="8" height="14" />
              <rect x={o} y="162" width="8" height="14" />
              <rect x="-176" y={o} width="14" height="8" />
              <rect x="162" y={o} width="14" height="8" />
            </g>
          );
        })}
        <rect x="-92" y="-92" width="184" height="184" fill="none" stroke="var(--ds-titanium)" strokeOpacity="0.22" strokeWidth="1" />
        <path d="M-70 -70 H-30 M70 -70 H30 M-70 70 H-30 M70 70 H30" stroke="var(--ds-scene-line)" strokeOpacity="0.8" strokeWidth="1.6" />
        <path d="M-70 -70 V-30 M70 -70 V-30 M-70 70 V30 M70 70 V30" stroke="var(--ds-scene-line)" strokeOpacity="0.8" strokeWidth="1.6" />
        <rect x="-46" y="-46" width="92" height="92" fill="#08090D" stroke="var(--ds-scene-line)" strokeOpacity="0.65" strokeWidth="1.2" className="ds-core-pulse" />
        <path d="M-18 0 H18 M0 -18 V18" stroke="var(--ds-titanium)" strokeOpacity="0.55" strokeWidth="1" />
        <circle r="6" fill="var(--ds-scene-line)" className="ds-core-pulse" />
      </g>

      <rect width="1600" height="1000" fill={`url(#${uid}-vignette)`} />
    </svg>
  );
}
