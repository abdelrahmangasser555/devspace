import type { BackdropSceneProps } from "../theme/types.js";

function hexPoints(radius: number, rotate = -90) {
  return Array.from({ length: 6 }, (_, i) => {
    const a = ((rotate + i * 60) * Math.PI) / 180;
    return `${(Math.cos(a) * radius).toFixed(1)},${(Math.sin(a) * radius).toFixed(1)}`;
  }).join(" ");
}

/** Hex Core Reactor: counter-rotating segmented hex and turbine rings around a pulsing crimson core. */
export function HexCoreReactorScene({ uid }: BackdropSceneProps) {
  const ticks = Array.from({ length: 72 }, (_, i) => i * 5);
  const segments = Array.from({ length: 6 }, (_, i) => i * 60);
  const blades = Array.from({ length: 12 }, (_, i) => i * 30);
  return (
    <svg className="ds-scene" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <pattern id={`${uid}-grid`} width="48" height="48" patternUnits="userSpaceOnUse">
          <path d="M48 0 H0 V48" fill="none" stroke="var(--ds-scene-grid)" strokeWidth="0.6" />
        </pattern>
        <radialGradient id={`${uid}-core`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--ds-scene-line)" stopOpacity="0.55" />
          <stop offset="35%" stopColor="var(--ds-scene-line)" stopOpacity="0.16" />
          <stop offset="100%" stopColor="var(--ds-scene-line)" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-vignette`} cx="50%" cy="48%" r="72%">
          <stop offset="0%" stopColor="var(--ds-scene-vignette)" stopOpacity="0" />
          <stop offset="64%" stopColor="var(--ds-scene-vignette)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--ds-scene-vignette)" stopOpacity="0.88" />
        </radialGradient>
        <linearGradient id={`${uid}-laser`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="var(--ds-scene-line)" stopOpacity="0" />
          <stop offset="50%" stopColor="var(--ds-scene-line)" stopOpacity="0.85" />
          <stop offset="100%" stopColor="var(--ds-scene-line)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="1600" height="1000" fill="var(--ds-scene-base)" />
      <rect width="1600" height="1000" fill={`url(#${uid}-grid)`} />

      <g fill="none" stroke="var(--ds-scene-line)" strokeWidth="1">
        <path d="M0 180 H180 L230 230 H420" strokeOpacity="0.28" />
        <path d="M1600 820 H1420 L1370 770 H1180" strokeOpacity="0.28" />
        <path d="M0 840 H140 L190 790 H340" strokeOpacity="0.2" />
        <path d="M1600 160 H1460 L1410 210 H1260" strokeOpacity="0.2" />
      </g>

      <g transform="translate(800 500)">
        <circle r="430" fill={`url(#${uid}-core)`} className="ds-core-pulse" />

        <g className="ds-rotor ds-rotor-slow">
          {ticks.map((deg) => (
            <line
              key={deg}
              x1="0"
              y1={deg % 30 === 0 ? -392 : -378}
              x2="0"
              y2="-366"
              stroke={deg % 30 === 0 ? "var(--ds-scene-line)" : "var(--ds-scene-ring)"}
              strokeOpacity={deg % 30 === 0 ? 0.7 : 0.45}
              strokeWidth={deg % 30 === 0 ? 1.4 : 0.8}
              transform={`rotate(${deg})`}
            />
          ))}
          <circle r="404" fill="none" stroke="var(--ds-scene-ring)" strokeOpacity="0.28" strokeWidth="1" />
        </g>

        <g className="ds-rotor ds-rotor-rev">
          <polygon points={hexPoints(330)} fill="none" stroke="var(--ds-scene-ring)" strokeOpacity="0.55" strokeWidth="1.4" />
          <polygon points={hexPoints(308)} fill="none" stroke="var(--ds-scene-line)" strokeOpacity="0.22" strokeWidth="1" />
          {segments.map((deg) => (
            <path
              key={deg}
              d="M -46 -292 H 46 L 62 -268 H -62 Z"
              fill="rgba(255,255,255,0.025)"
              stroke="var(--ds-scene-blade-edge)"
              strokeOpacity="0.55"
              strokeWidth="1"
              transform={`rotate(${deg})`}
            />
          ))}
        </g>

        <g className="ds-rotor">
          <circle r="236" fill="none" stroke="var(--ds-scene-ring)" strokeOpacity="0.4" strokeWidth="10" />
          <circle r="236" fill="none" stroke="var(--ds-scene-line)" strokeOpacity="0.45" strokeWidth="1.2" strokeDasharray="26 18" />
          {blades.map((deg) => (
            <path
              key={deg}
              d="M -8 -150 C -18 -186, -10 -214, 8 -228 C 22 -206, 18 -176, 10 -150 Z"
              fill="var(--ds-scene-blade-a)"
              fillOpacity="0.72"
              stroke="var(--ds-scene-blade-edge)"
              strokeOpacity="0.5"
              strokeWidth="0.8"
              transform={`rotate(${deg})`}
            />
          ))}
        </g>

        <g className="ds-rotor ds-rotor-rev ds-rotor-fast">
          <polygon points={hexPoints(128, -60)} fill="rgba(8,9,13,0.72)" stroke="var(--ds-scene-line)" strokeOpacity="0.7" strokeWidth="1.6" />
          <polygon points={hexPoints(104, -60)} fill="none" stroke="var(--ds-titanium)" strokeOpacity="0.28" strokeWidth="1" />
        </g>

        <circle r="54" fill="#07080C" stroke="var(--ds-scene-line)" strokeOpacity="0.8" strokeWidth="1.4" className="ds-core-pulse" />
        <circle r="22" fill="var(--ds-scene-line)" fillOpacity="0.85" className="ds-core-pulse" />
        <circle r="8" fill="#FFE6EA" fillOpacity="0.9" />

        <g className="ds-laser">
          <rect x="-520" y="-1" width="240" height="2" fill={`url(#${uid}-laser)`} transform="rotate(-28)" />
        </g>
        <g className="ds-laser ds-laser-b">
          <rect x="280" y="-1" width="220" height="2" fill={`url(#${uid}-laser)`} transform="rotate(152)" />
        </g>
      </g>

      <rect width="1600" height="1000" fill={`url(#${uid}-vignette)`} />
    </svg>
  );
}
