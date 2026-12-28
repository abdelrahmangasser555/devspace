import type { BackdropSceneProps } from "../theme/types.js";

/**
 * Studio scene: serene architectural precision grid with slow-drifting
 * frosted light bands and a faint emerald horizon glow. Pure inline SVG + CSS.
 */
export function StudioAuroraGridScene({ uid }: BackdropSceneProps) {
  return (
    <svg className="ds-scene" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <pattern id={`${uid}-grid`} width="48" height="48" patternUnits="userSpaceOnUse">
          <path d="M48 0 H0 V48" fill="none" stroke="var(--ds-scene-grid)" strokeWidth="0.7" />
        </pattern>
        <pattern id={`${uid}-major`} width="240" height="240" patternUnits="userSpaceOnUse">
          <path d="M240 0 H0 V240" fill="none" stroke="var(--ds-scene-grid)" strokeWidth="1.1" />
          <path d="M -5 0 H 5 M 0 -5 V 5" stroke="var(--ds-scene-line)" strokeOpacity="0.25" strokeWidth="0.8" />
        </pattern>
        <linearGradient id={`${uid}-band`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#D6DEE8" stopOpacity="0" />
          <stop offset="50%" stopColor="#D6DEE8" stopOpacity="0.20" />
          <stop offset="100%" stopColor="#D6DEE8" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${uid}-band2`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="var(--ds-scene-line)" stopOpacity="0" />
          <stop offset="50%" stopColor="var(--ds-scene-line)" stopOpacity="0.16" />
          <stop offset="100%" stopColor="var(--ds-scene-line)" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`${uid}-glow`} cx="50%" cy="100%" r="70%">
          <stop offset="0%" stopColor="var(--ds-scene-line)" stopOpacity="0.12" />
          <stop offset="100%" stopColor="var(--ds-scene-line)" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-vig`} cx="50%" cy="45%" r="75%">
          <stop offset="0%" stopColor="var(--ds-scene-vignette)" stopOpacity="0" />
          <stop offset="100%" stopColor="var(--ds-scene-vignette)" stopOpacity="0.8" />
        </radialGradient>
        <filter id={`${uid}-soft`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="22" />
        </filter>
      </defs>
      <rect width="1600" height="1000" fill="var(--ds-scene-base)" />
      <rect width="1600" height="1000" fill={`url(#${uid}-grid)`} />
      <rect width="1600" height="1000" fill={`url(#${uid}-major)`} />

      <g className="ds-studio-bands" filter={`url(#${uid}-soft)`}>
        <g className="ds-studio-band">
          <path d="M -200 200 L 1800 60 L 1800 260 L -200 420 Z" fill={`url(#${uid}-band)`} />
        </g>
        <g className="ds-studio-band ds-studio-band-b">
          <path d="M -200 620 L 1800 420 L 1800 560 L -200 800 Z" fill={`url(#${uid}-band2)`} />
        </g>
        <g className="ds-studio-band ds-studio-band-c">
          <path d="M 300 -100 L 520 -100 L 900 1100 L 640 1100 Z" fill={`url(#${uid}-band)`} />
        </g>
      </g>

      {/* architectural construction lines */}
      <g stroke="#D6DEE8" strokeOpacity="0.16" strokeWidth="0.8" fill="none">
        <circle cx="800" cy="500" r="300" />
        <circle cx="800" cy="500" r="302" strokeDasharray="2 10" />
        <path d="M 800 140 V 860 M 440 500 H 1160" />
        <path d="M 560 260 L 1040 740 M 1040 260 L 560 740" strokeOpacity="0.05" />
      </g>
      <g fill="none" stroke="var(--ds-scene-line)" strokeOpacity="0.35" strokeWidth="1">
        <path d="M 792 200 H 808 M 800 192 V 208" />
        <path d="M 792 800 H 808 M 800 792 V 808" />
      </g>

      <rect width="1600" height="1000" fill={`url(#${uid}-glow)`} />
      <rect width="1600" height="1000" fill={`url(#${uid}-vig)`} />
    </svg>
  );
}
