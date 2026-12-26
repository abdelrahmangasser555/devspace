import type { BackdropSceneProps } from "../theme/types.js";

/** Hand-drawn wobbly circle path (slightly imperfect radius). */
function sketchCircle(cx: number, cy: number, r: number, wobble = 1.6, n = 28): string {
  const pts: string[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = r + Math.sin(i * 2.3) * wobble + Math.cos(i * 1.1) * wobble * 0.6;
    pts.push(`${(cx + Math.cos(a) * rr).toFixed(1)} ${(cy + Math.sin(a) * rr).toFixed(1)}`);
  }
  return `M ${pts.join(" L ")}`;
}

function Gear(props: { x: number; y: number; r: number; teeth: number; cls: string; color: string }) {
  const { r, teeth } = props;
  const pts: string[] = [];
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * Math.PI * 2;
    const a1 = ((i + 0.45) / teeth) * Math.PI * 2;
    const a2 = ((i + 0.55) / teeth) * Math.PI * 2;
    const a3 = ((i + 1) / teeth) * Math.PI * 2;
    const ro = r * 1.18;
    pts.push(`${(Math.cos(a0) * r).toFixed(1)} ${(Math.sin(a0) * r).toFixed(1)}`);
    pts.push(`${(Math.cos(a0 + 0.08) * ro).toFixed(1)} ${(Math.sin(a0 + 0.08) * ro).toFixed(1)}`);
    pts.push(`${(Math.cos(a1) * ro).toFixed(1)} ${(Math.sin(a1) * ro).toFixed(1)}`);
    pts.push(`${(Math.cos(a2) * r).toFixed(1)} ${(Math.sin(a2) * r).toFixed(1)}`);
    pts.push(`${(Math.cos(a3) * r).toFixed(1)} ${(Math.sin(a3) * r).toFixed(1)}`);
  }
  return (
    <g transform={`translate(${props.x} ${props.y})`}>
      <g className={props.cls} fill="none" stroke={props.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" opacity="0.55">
        <path d={`M ${pts.join(" L ")} Z`} />
        <path d={sketchCircle(0, 0, r * 0.42, 1.2, 18)} />
        {[0, 60, 120, 180, 240, 300].map((d) => (
          <path key={d} d={`M 0 0 L ${(Math.cos((d * Math.PI) / 180) * r * 0.95).toFixed(1)} ${(Math.sin((d * Math.PI) / 180) * r * 0.95).toFixed(1)}`} strokeOpacity="0.5" />
        ))}
      </g>
    </g>
  );
}

function Cloud(props: { x: number; y: number; s: number; cls: string }) {
  return (
    <g transform={`translate(${props.x} ${props.y}) scale(${props.s})`}>
      <g className={props.cls}>
        <path
          d="M -60 10 C -70 -6, -52 -22, -36 -16 C -30 -34, -2 -38, 8 -22 C 22 -34, 48 -24, 46 -8 C 62 -6, 64 14, 48 18 L -46 18 C -58 18, -64 16, -60 10 Z"
          fill="#FFFFFF"
          fillOpacity="0.55"
          stroke="var(--ds-ink, #1E1B18)"
          strokeOpacity="0.45"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path d="M -30 4 q 6 -6 12 0 M 10 -6 q 6 -6 12 0" fill="none" stroke="var(--ds-ink-blue, #3B6FB6)" strokeOpacity="0.45" strokeWidth="1.6" strokeLinecap="round" />
      </g>
    </g>
  );
}

function Pinwheel(props: { uid: string; x: number; y: number }) {
  const blade = "M 0 0 C 10 -30, 40 -60, 70 -52 C 78 -30, 50 -10, 0 0 Z";
  const colors = ["var(--ds-accent)", "var(--ds-ink-blue, #3B6FB6)", "var(--ds-ink-sun, #E0B04A)", "var(--ds-ink-sage, #7C9A6E)"];
  return (
    <g transform={`translate(${props.x} ${props.y})`}>
      {/* stick */}
      <path d="M 2 6 C 6 70, -4 130, 4 210" fill="none" stroke="var(--ds-ink, #1E1B18)" strokeOpacity="0.55" strokeWidth="3" strokeLinecap="round" />
      <g className="ds-sketch-pinwheel">
        {[0, 90, 180, 270].map((deg, i) => (
          <g key={deg} transform={`rotate(${deg})`}>
            <path d={blade} fill={colors[i]} fillOpacity="0.28" stroke="var(--ds-ink, #1E1B18)" strokeOpacity="0.7" strokeWidth="2.2" strokeLinejoin="round" />
            <path d="M 14 -22 L 40 -40 M 22 -14 L 52 -30" stroke="var(--ds-ink, #1E1B18)" strokeOpacity="0.25" strokeWidth="1.2" strokeLinecap="round" />
          </g>
        ))}
        <circle r="7" fill="#FFFDF6" stroke="var(--ds-ink, #1E1B18)" strokeOpacity="0.75" strokeWidth="2.2" />
        <circle r="2.2" fill="var(--ds-accent)" />
      </g>
    </g>
  );
}

function Compass(props: { x: number; y: number }) {
  return (
    <g transform={`translate(${props.x} ${props.y})`} className="ds-sketch-compass">
      <circle r="6" fill="#FFFDF6" stroke="var(--ds-ink, #1E1B18)" strokeOpacity="0.7" strokeWidth="2" />
      <path d="M -3 5 L -34 120 M 3 5 L 40 118" stroke="var(--ds-ink, #1E1B18)" strokeOpacity="0.7" strokeWidth="3" strokeLinecap="round" />
      <path d="M -34 120 L -37 132 L -30 124 Z M 40 118 L 44 130 L 36 122 Z" fill="var(--ds-ink, #1E1B18)" fillOpacity="0.7" />
      <path d="M -20 70 Q 3 80 24 69" fill="none" stroke="var(--ds-ink-blue, #3B6FB6)" strokeOpacity="0.6" strokeWidth="2" />
      <path d={sketchCircle(3, 124, 118, 1.4, 40)} fill="none" stroke="var(--ds-ink-blue, #3B6FB6)" strokeOpacity="0.22" strokeWidth="1.6" strokeDasharray="6 7" transform="translate(0 -4)" />
    </g>
  );
}

function Coffee(props: { x: number; y: number }) {
  return (
    <g transform={`translate(${props.x} ${props.y})`}>
      <path d="M -34 -26 L -28 26 Q 0 36 28 26 L 34 -26 Z" fill="#FFFDF6" stroke="var(--ds-ink, #1E1B18)" strokeOpacity="0.7" strokeWidth="2.4" strokeLinejoin="round" />
      <path d="M 33 -16 C 56 -18, 56 14, 30 12" fill="none" stroke="var(--ds-ink, #1E1B18)" strokeOpacity="0.7" strokeWidth="2.4" />
      <path d="M -30 -18 Q 0 -10 30 -18" fill="none" stroke="var(--ds-accent)" strokeOpacity="0.55" strokeWidth="6" strokeLinecap="round" />
      <path d="M -14 0 q 6 8 0 16 M 4 -2 q 6 8 0 16" stroke="var(--ds-ink, #1E1B18)" strokeOpacity="0.18" strokeWidth="1.4" fill="none" />
      {[0, 1, 2].map((i) => (
        <path
          key={i}
          className={`ds-sketch-steam ds-sketch-steam-${i}`}
          d={`M ${-16 + i * 16} -36 C ${-24 + i * 16} -52, ${-8 + i * 16} -62, ${-16 + i * 16} -80 C ${-22 + i * 16} -94, ${-10 + i * 16} -104, ${-16 + i * 16} -116`}
          fill="none"
          stroke="var(--ds-ink, #1E1B18)"
          strokeOpacity="0.4"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      ))}
    </g>
  );
}

function PaperPlane(props: { x: number; y: number }) {
  return (
    <g transform={`translate(${props.x} ${props.y}) rotate(-12)`} className="ds-sketch-drift ds-sketch-drift-b">
      <path d="M 0 0 L 64 -14 L 40 22 L 30 10 Z" fill="#FFFDF6" stroke="var(--ds-ink, #1E1B18)" strokeOpacity="0.6" strokeWidth="2" strokeLinejoin="round" />
      <path d="M 64 -14 L 30 10 L 34 26 L 40 22" fill="#F1E9D6" stroke="var(--ds-ink, #1E1B18)" strokeOpacity="0.6" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M 0 0 L 30 10" stroke="var(--ds-ink-blue, #2D5A7B)" strokeOpacity="0.5" strokeWidth="1.4" />
      <path d="M -8 16 q -30 18 -70 10 q -30 -6 -52 8" fill="none" stroke="var(--ds-ink, #1E1B18)" strokeOpacity="0.28" strokeWidth="1.6" strokeDasharray="5 6" strokeLinecap="round" />
    </g>
  );
}

function Ruler(props: { x: number; y: number }) {
  return (
    <g transform={`translate(${props.x} ${props.y}) rotate(-28)`} opacity="0.7">
      <path d="M 0 0 H 230 V 26 H 0 Z" fill="#FFFDF6" fillOpacity="0.7" stroke="var(--ds-ink, #1E1B18)" strokeOpacity="0.55" strokeWidth="1.8" strokeLinejoin="round" />
      {Array.from({ length: 23 }, (_, i) => (
        <path key={i} d={`M ${6 + i * 10} 0 V ${i % 5 === 0 ? 13 : 7}`} stroke="var(--ds-ink, #1E1B18)" strokeOpacity="0.5" strokeWidth="1.2" />
      ))}
      <path d="M 4 20 H 120" stroke="var(--ds-ink-blue, #2D5A7B)" strokeOpacity="0.35" strokeWidth="1.2" />
    </g>
  );
}

function Pencil(props: { x: number; y: number }) {
  return (
    <g transform={`translate(${props.x} ${props.y}) rotate(38)`} opacity="0.8">
      <path d="M 0 0 H 120 V 11 H 0 Z" fill="var(--ds-ink-sun, #E0B04A)" fillOpacity="0.55" stroke="var(--ds-ink, #1E1B18)" strokeOpacity="0.6" strokeWidth="1.6" />
      <path d="M 120 0 L 138 5.5 L 120 11 Z" fill="#F1E1C0" stroke="var(--ds-ink, #1E1B18)" strokeOpacity="0.6" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M 134 4.3 L 138 5.5 L 134 6.7 Z" fill="var(--ds-ink, #1E1B18)" />
      <path d="M 0 0 H 12 V 11 H 0 Z" fill="var(--ds-accent)" fillOpacity="0.45" stroke="var(--ds-ink, #1E1B18)" strokeOpacity="0.6" strokeWidth="1.6" />
      <path d="M 12 0 V 11" stroke="#9AA2B1" strokeWidth="2" />
    </g>
  );
}

/**
 * Sketchbook scene: warm drafting paper with a pencil dot grid and a red
 * margin line, plus friendly hand-drawn doodles that drift gently — a paper
 * pinwheel, a drafting compass, pencil gears, clouds, coffee steam and
 * squiggly margin notes. Pure inline SVG + CSS.
 */
export function SketchbookStudioScene({ uid }: BackdropSceneProps) {
  return (
    <svg className="ds-scene" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <pattern id={`${uid}-dots`} width="28" height="28" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.3" fill="var(--ds-scene-grid)" />
        </pattern>
        <pattern id={`${uid}-fiber`} width="120" height="120" patternUnits="userSpaceOnUse">
          <path d="M10 20 q 20 -6 40 2 M70 80 q 18 8 36 -2 M30 100 q 10 -10 26 -4" stroke="rgba(120,100,70,0.05)" strokeWidth="1.2" fill="none" />
        </pattern>
        <radialGradient id={`${uid}-paper`} cx="50%" cy="45%" r="75%">
          <stop offset="0%" stopColor="#FBF8F0" />
          <stop offset="70%" stopColor="var(--ds-scene-base)" />
          <stop offset="100%" stopColor="var(--ds-scene-vignette)" />
        </radialGradient>
        <filter id={`${uid}-rough`}>
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="1.2" />
        </filter>
      </defs>

      <rect width="1600" height="1000" fill={`url(#${uid}-paper)`} />
      <rect width="1600" height="1000" fill={`url(#${uid}-fiber)`} />
      <rect width="1600" height="1000" fill={`url(#${uid}-dots)`} />
      {/* faint notebook ruling */}
      <g stroke="var(--ds-ink-blue, #2D5A7B)" strokeOpacity="0.07" strokeWidth="1">
        {Array.from({ length: 34 }, (_, i) => (
          <path key={`rule-${i}`} d={`M 0 ${30 + i * 29} H 1600`} />
        ))}
      </g>

      {/* notebook margin lines */}
      <path d="M118 0 V1000" stroke="var(--ds-accent)" strokeOpacity="0.35" strokeWidth="2" />
      <path d="M124 0 V1000" stroke="var(--ds-accent)" strokeOpacity="0.18" strokeWidth="1" />
      <g stroke="var(--ds-ink-blue, #3B6FB6)" strokeOpacity="0.12" strokeWidth="1.2">
        {Array.from({ length: 12 }, (_, i) => (
          <path key={i} d={`M140 ${140 + i * 70} H1560`} />
        ))}
      </g>

      {/* doodles */}
      <Cloud x={330} y={170} s={1.1} cls="ds-sketch-drift" />
      <Cloud x={1230} y={140} s={0.85} cls="ds-sketch-drift ds-sketch-drift-b" />
      <Cloud x={980} y={820} s={0.7} cls="ds-sketch-drift ds-sketch-drift-c" />

      <Gear x={250} y={760} r={70} teeth={10} cls="ds-sketch-gear" color="var(--ds-ink, #1E1B18)" />
      <Gear x={372} y={838} r={44} teeth={8} cls="ds-sketch-gear ds-sketch-gear-rev" color="var(--ds-ink-blue, #3B6FB6)" />
      <Gear x={1390} y={300} r={56} teeth={9} cls="ds-sketch-gear ds-sketch-gear-slow" color="var(--ds-ink, #1E1B18)" />

      <Compass x={1290} y={640} />
      <Pinwheel uid={uid} x={520} y={470} />
      <Coffee x={1060} y={560} />

      {/* squiggly margin notes */}
      <g fill="none" strokeLinecap="round" className="ds-sketch-notes">
        <path d="M180 250 q 20 -14 40 0 t 40 0 t 40 0" stroke="var(--ds-ink, #1E1B18)" strokeOpacity="0.35" strokeWidth="2.2" />
        <path d="M180 280 q 16 -10 32 0 t 32 0 t 32 0 t 32 0" stroke="var(--ds-ink-blue, #3B6FB6)" strokeOpacity="0.4" strokeWidth="2.2" />
        <path d="M180 900 q 18 -12 36 0 t 36 0" stroke="var(--ds-accent)" strokeOpacity="0.5" strokeWidth="2.4" />
        <path d="M1360 900 l 14 14 l 28 -34" stroke="var(--ds-ink-sage, #7C9A6E)" strokeOpacity="0.7" strokeWidth="3" />
        <path d="M760 120 l 8 -18 l 8 18 l 18 4 l -14 12 l 4 18 l -16 -10 l -16 10 l 4 -18 l -14 -12 Z" stroke="var(--ds-ink-sun, #E0B04A)" strokeOpacity="0.75" strokeWidth="2.2" strokeLinejoin="round" />
        <path d="M860 880 q 30 -30 60 0 q 30 30 60 0" stroke="var(--ds-ink, #1E1B18)" strokeOpacity="0.25" strokeWidth="2" />
      </g>
      {/* highlighter swipes */}
      <g opacity="0.35">
        <path d="M180 316 H330" stroke="var(--ds-ink-sun, #E0B04A)" strokeWidth="14" strokeLinecap="round" />
        <path d="M1420 470 H1520" stroke="var(--ds-ink-sage, #7C9A6E)" strokeWidth="12" strokeLinecap="round" />
      </g>
      <PaperPlane x={1180} y={210} />
      <Ruler x={560} y={905} />
      <Pencil x={640} y={150} />
      {/* paperclip */}
      <path d="M1480 820 v -60 a 14 14 0 0 1 28 0 v 70 a 22 22 0 0 1 -44 0 v -56" fill="none" stroke="var(--ds-ink, #1E1B18)" strokeOpacity="0.4" strokeWidth="2.4" strokeLinecap="round" transform="rotate(18 1494 800)" />
    </svg>
  );
}
