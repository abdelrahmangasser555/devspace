import type { BackdropSceneProps } from "../theme/types.js";

/**
 * Studio scene: dark precision drafting grid with slowly drifting diagonal
 * aurora bands and an architectural construction reticle. Static SVG layers
 * rasterize once while the 3 aurora bands animate on isolated compositor layers.
 */
export function StudioAuroraGridScene({ uid }: BackdropSceneProps) {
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
          <pattern id={`${uid}-grid`} width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M 40 0 L 0 0 0 40" fill="none" stroke="var(--ds-scene-grid)" strokeWidth="1" />
          </pattern>
          <pattern id={`${uid}-major`} width="200" height="200" patternUnits="userSpaceOnUse">
            <path d="M 200 0 L 0 0 0 200" fill="none" stroke="var(--ds-scene-grid)" strokeOpacity="1.8" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="1600" height="1000" fill="var(--ds-scene-base)" />
        <rect width="1600" height="1000" fill={`url(#${uid}-grid)`} />
        <rect width="1600" height="1000" fill={`url(#${uid}-major)`} />
      </svg>

      {/* Compositor-only aurora bands (zero per-frame SVG re-rasterization) */}
      <div className="ds-studio-bands-layer" aria-hidden="true">
        <div className="ds-studio-band ds-studio-band-a" />
        <div className="ds-studio-band ds-studio-band-b" />
        <div className="ds-studio-band ds-studio-band-c" />
      </div>

      <svg
        className="ds-scene"
        viewBox="0 0 1600 1000"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <radialGradient id={`${uid}-glow`} cx="50%" cy="48%" r="48%">
            <stop offset="0%" stopColor="var(--ds-scene-line)" stopOpacity="0.14" />
            <stop offset="100%" stopColor="var(--ds-scene-line)" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${uid}-vig`} cx="50%" cy="45%" r="75%">
            <stop offset="0%" stopColor="var(--ds-scene-vignette)" stopOpacity="0" />
            <stop offset="100%" stopColor="var(--ds-scene-vignette)" stopOpacity="0.8" />
          </radialGradient>
        </defs>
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
    </>
  );
}
