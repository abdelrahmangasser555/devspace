import type { BackdropSceneProps } from "../theme/types.js";

function wave(y: number, amp: number, phase: number) {
  const pts: string[] = [];
  for (let x = 0; x <= 1600; x += 20) {
    const yy = y + Math.sin(x / 90 + phase) * amp + Math.sin(x / 37 + phase * 1.7) * (amp * 0.28);
    pts.push(`${x},${yy.toFixed(1)}`);
  }
  return "M" + pts.join(" L");
}

/** Stealth Horizon: perspective grid fading into matte black, slow telemetry waveforms, crosshair ticks. */
export function StealthHorizonScene({ uid }: BackdropSceneProps) {
  const horizon = 560;
  const verticals = Array.from({ length: 25 }, (_, i) => i - 12);
  const depths = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  return (
    <svg className="ds-scene" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${uid}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#030406" />
          <stop offset="52%" stopColor="#07090D" />
          <stop offset="100%" stopColor="#020305" />
        </linearGradient>
        <linearGradient id={`${uid}-fade`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#000" stopOpacity="0.85" />
          <stop offset="45%" stopColor="#000" stopOpacity="0" />
          <stop offset="100%" stopColor="#000" stopOpacity="0.15" />
        </linearGradient>
        <linearGradient id={`${uid}-wave`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="var(--ds-scene-line)" stopOpacity="0" />
          <stop offset="20%" stopColor="var(--ds-scene-line)" stopOpacity="0.8" />
          <stop offset="80%" stopColor="var(--ds-scene-line)" stopOpacity="0.8" />
          <stop offset="100%" stopColor="var(--ds-scene-line)" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`${uid}-horizon-glow`} cx="50%" cy="56%" r="40%">
          <stop offset="0%" stopColor="var(--ds-scene-line)" stopOpacity="0.16" />
          <stop offset="100%" stopColor="var(--ds-scene-line)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1600" height="1000" fill={`url(#${uid}-sky)`} />
      <rect width="1600" height="1000" fill={`url(#${uid}-horizon-glow)`} />

      <g stroke="var(--ds-scene-ring)" strokeOpacity="0.28" strokeWidth="1" fill="none">
        {verticals.map((i) => (
          <line key={i} x1={800 + i * 28} y1={horizon} x2={800 + i * 150} y2="1000" />
        ))}
        {depths.map((i) => {
          const t = i / 8;
          const y = horizon + Math.pow(t, 1.7) * 440;
          return <line key={i} x1="0" y1={y} x2="1600" y2={y} strokeOpacity={0.12 + t * 0.22} />;
        })}
      </g>
      <line x1="0" y1={horizon} x2="1600" y2={horizon} stroke="var(--ds-scene-line)" strokeOpacity="0.45" strokeWidth="1.2" />
      <rect width="1600" height="1000" fill={`url(#${uid}-fade)`} />

      <g className="ds-wave-flow">
        <path d={wave(430, 26, 0.2)} fill="none" stroke={`url(#${uid}-wave)`} strokeWidth="1.6" />
        <path d={wave(430, 26, 0.2)} fill="none" stroke={`url(#${uid}-wave)`} strokeWidth="1.6" transform="translate(1600 0)" />
      </g>
      <g className="ds-wave-flow ds-wave-flow-rev">
        <path d={wave(470, 16, 1.4)} fill="none" stroke="var(--ds-titanium)" strokeOpacity="0.38" strokeWidth="1.2" />
        <path d={wave(470, 16, 1.4)} fill="none" stroke="var(--ds-titanium)" strokeOpacity="0.38" strokeWidth="1.2" transform="translate(-1600 0)" />
      </g>

      <g stroke="var(--ds-titanium)" strokeOpacity="0.45" strokeWidth="1" fill="none">
        <path d="M800 500 V536 M800 584 V620 M742 560 H778 M822 560 H858" />
        <circle cx="800" cy="560" r="18" stroke="var(--ds-scene-line)" strokeOpacity="0.55" />
        <path d="M120 120 H168 M120 120 V168" />
        <path d="M1480 120 H1432 M1480 120 V168" />
        <path d="M120 880 H168 M120 880 V832" />
        <path d="M1480 880 H1432 M1480 880 V832" />
      </g>
      <g className="ds-core-pulse" fill="var(--ds-scene-line)">
        <circle cx="800" cy="560" r="2.4" />
      </g>
    </svg>
  );
}
