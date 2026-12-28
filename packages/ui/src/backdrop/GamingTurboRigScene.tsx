import type { BackdropSceneProps } from "../theme/types.js";
import { GamingFanRotorPlate } from "./GamingFanRotorPlate.js";
import { SHROUD, SHROUD_INNER } from "./gamingFanGeometry.js";

function TurboFanShell(props: { uid: string; cx: number; cy: number; scale: number }) {
  const { uid } = props;
  return (
    <g transform={`translate(${props.cx} ${props.cy}) scale(${props.scale})`}>
      <path d={SHROUD} fill={`url(#${uid}-housing)`} stroke="var(--ds-scene-ring)" strokeOpacity="0.45" strokeWidth="1" strokeLinejoin="miter" />
      <path d={SHROUD_INNER} fill="none" stroke="var(--ds-scene-line)" strokeOpacity="0.35" strokeWidth="0.8" strokeLinejoin="miter" />
      {Array.from({ length: 16 }, (_, i) => i * (360 / 16) + 360 / 32).map((deg) => (
        <g key={deg} transform={`rotate(${deg})`}>
          <path d="M -2.2 -128 H 2.2 L 1.4 -122 H -1.4 Z" fill="#000" fillOpacity="0.65" />
        </g>
      ))}
      <circle r="118" fill="none" stroke="#000" strokeOpacity="0.7" strokeWidth="5" />
      <circle r="112" fill="var(--ds-bg-deep)" />
      <circle r="112" fill={`url(#${uid}-intake)`} />
      <circle r="115" fill="none" stroke="var(--ds-scene-line)" strokeOpacity="0.6" strokeWidth="1.2" strokeDasharray="26 18 4 18" />
      {[45, 135, 225, 315].map((deg) => {
        const a = (deg * Math.PI) / 180;
        return (
          <g key={deg} transform={`translate(${Math.cos(a) * 118} ${Math.sin(a) * 118}) rotate(${deg})`}>
            <path d="M -4 -3 H 3 L 4 -2 V 3 L 3 4 H -3 L -4 3 Z" fill="var(--ds-scene-hub-a)" stroke="#000" strokeOpacity="0.6" strokeWidth="0.6" />
            <path d="M -1.8 0 H 1.8" stroke="#000" strokeOpacity="0.7" strokeWidth="0.7" />
          </g>
        );
      })}
      <g opacity="0.38">
        {[15, 75, 135, 195, 255, 315].map((deg) => (
          <path key={deg} d="M -2 -30 L 2 -30 L 4 -104 L 1 -108 L -4 -104 Z" fill="var(--ds-scene-blade-edge)" transform={`rotate(${deg})`} />
        ))}
      </g>
    </g>
  );
}

/**
 * Flagship Gaming scene: matte obsidian base, carbon micro-grid, stray accent
 * circuit lines with traveling pulses, and two rough-edged industrial turbo
 * fans spinning in the center. Rotors are rasterized + CSS-rotated for perf.
 */
export function GamingTurboRigScene({ uid }: BackdropSceneProps) {
  return (
    <div className="ds-gaming-scene-stack">
      <svg
        className="ds-scene"
        viewBox="0 0 1600 1000"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <pattern id={`${uid}-carbon`} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(0)">
            <path d="M0 0 H4 V4 H0 Z M4 4 H8 V8 H4 Z" fill="var(--ds-scene-grid)" />
            <path d="M4 0 H8 V4 H4 Z M0 4 H4 V8 H0 Z" fill="rgba(255,255,255,0.012)" />
          </pattern>
          <pattern id={`${uid}-fine`} width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M40 0 H0 V40" fill="none" stroke="var(--ds-scene-grid)" strokeWidth="0.6" />
          </pattern>
          <radialGradient id={`${uid}-vignette`} cx="50%" cy="48%" r="72%">
            <stop offset="0%" stopColor="var(--ds-scene-vignette)" stopOpacity="0" />
            <stop offset="62%" stopColor="var(--ds-scene-vignette)" stopOpacity="0.25" />
            <stop offset="100%" stopColor="var(--ds-scene-vignette)" stopOpacity="0.85" />
          </radialGradient>
          <radialGradient id={`${uid}-center-glow`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--ds-scene-line)" stopOpacity="0.10" />
            <stop offset="55%" stopColor="var(--ds-scene-line)" stopOpacity="0.025" />
            <stop offset="100%" stopColor="var(--ds-scene-line)" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${uid}-housing`} cx="38%" cy="30%" r="80%">
            <stop offset="0%" stopColor="var(--ds-scene-hub-a)" />
            <stop offset="45%" stopColor="#15181F" />
            <stop offset="100%" stopColor="#050608" />
          </radialGradient>
          <radialGradient id={`${uid}-intake`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#0A0B0F" />
            <stop offset="80%" stopColor="#05060A" />
            <stop offset="100%" stopColor="#000000" />
          </radialGradient>
          <linearGradient id={`${uid}-blade`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--ds-scene-blade-a)" />
            <stop offset="55%" stopColor="#1A1D25" />
            <stop offset="100%" stopColor="var(--ds-scene-blade-b)" />
          </linearGradient>
          <radialGradient id={`${uid}-hub`} cx="36%" cy="30%" r="75%">
            <stop offset="0%" stopColor="var(--ds-scene-hub-a)" />
            <stop offset="60%" stopColor="#1B1E26" />
            <stop offset="100%" stopColor="var(--ds-scene-hub-b)" />
          </radialGradient>
          <linearGradient id={`${uid}-plate`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.025" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
        </defs>

        <rect width="1600" height="1000" fill="var(--ds-scene-base)" />
        <rect width="1600" height="1000" fill={`url(#${uid}-carbon)`} />
        <rect width="1600" height="1000" fill={`url(#${uid}-fine)`} />

        <g opacity="0.9">
          <path d="M0 0 H520 L470 60 H0 Z" fill={`url(#${uid}-plate)`} />
          <path d="M1600 1000 H1080 L1130 940 H1600 Z" fill={`url(#${uid}-plate)`} />
        </g>

        <rect width="1600" height="1000" fill={`url(#${uid}-vignette)`} />

        <g className="ds-scene-traces" fill="none" strokeLinecap="square" strokeLinejoin="miter">
          <path d="M0 214 H214 L262 262 H470" stroke="var(--ds-scene-line-soft)" strokeWidth="1" />
          <path d="M0 760 H150 L196 714 H330 L360 744" stroke="var(--ds-scene-line-soft)" strokeWidth="1" />
          <path d="M1600 180 H1390 L1344 226 H1210" stroke="var(--ds-scene-line-soft)" strokeWidth="1" />
          <path d="M1600 812 H1436 L1392 768 H1250" stroke="var(--ds-scene-line-soft)" strokeWidth="1" />
          <path d="M612 0 V72 L652 112" stroke="var(--ds-scene-line-soft)" strokeWidth="1" />
          <path d="M1010 1000 V930 L968 888" stroke="var(--ds-scene-line-soft)" strokeWidth="1" />
          <path d="M96 0 V48" stroke="var(--ds-scene-line)" strokeOpacity="0.35" strokeWidth="1" />
          <path d="M1504 952 V1000" stroke="var(--ds-scene-line)" strokeOpacity="0.35" strokeWidth="1" />
          <path d="M470 262 H520" stroke="var(--ds-scene-line)" strokeOpacity="0.8" strokeWidth="1.4" />
          <path d="M1210 226 H1164" stroke="var(--ds-scene-line)" strokeOpacity="0.8" strokeWidth="1.4" />

          <g stroke="var(--ds-scene-line)" strokeOpacity="0.48" strokeWidth="1">
            <path d="M0 150 H150 L190 190 H330 L360 160 H440" />
            <path d="M0 168 H142 L182 208 H318" />
            <path d="M250 0 V60 L290 100 V140" />
            <path d="M268 0 V54 L308 94 V126" />
          </g>
          <g stroke="var(--ds-scene-line)" strokeOpacity="0.36" strokeWidth="1">
            <path d="M0 420 H70 L110 380 H180" />
            <path d="M0 440 H62 L102 400 H150 L170 420" />
            <path d="M0 560 H90 L120 590 H210" />
          </g>
          <g stroke="var(--ds-scene-line)" strokeOpacity="0.48" strokeWidth="1">
            <path d="M0 840 H120 L170 890 H300 L330 860" />
            <path d="M0 858 H112 L162 908 H280" />
            <path d="M420 1000 V950 L460 910 H540 L570 880" />
            <path d="M440 1000 V958 L476 922 H540" />
          </g>
          <g stroke="var(--ds-scene-line)" strokeOpacity="0.48" strokeWidth="1">
            <path d="M1600 110 H1470 L1430 70 H1320" />
            <path d="M1600 128 H1478 L1438 88 H1340 L1310 118" />
            <path d="M1240 0 V50 L1200 90 H1120" />
            <path d="M1260 0 V42 L1224 78 H1150" />
            <path d="M900 0 V40 L870 70" />
          </g>
          <g stroke="var(--ds-scene-line)" strokeOpacity="0.40" strokeWidth="1">
            <path d="M1600 440 H1520 L1480 480 H1420" />
            <path d="M1600 460 H1528 L1488 500 H1440" />
            <path d="M1600 600 H1500 L1470 570 H1400" />
          </g>
          <g stroke="var(--ds-scene-line)" strokeOpacity="0.48" strokeWidth="1">
            <path d="M1600 880 H1480 L1430 930 H1300 L1270 900" />
            <path d="M1600 898 H1488 L1438 948 H1320" />
            <path d="M1180 1000 V960 L1140 920 H1060" />
            <path d="M760 1000 V970 L790 940" />
          </g>
          <g stroke="var(--ds-scene-line)" strokeOpacity="0.7" strokeWidth="1.3">
            <path d="M440 160 H470" />
            <path d="M330 860 H356" />
            <path d="M1120 90 H1096" />
            <path d="M1270 900 H1246" />
          </g>
        </g>
        <g fill="var(--ds-scene-base)" stroke="var(--ds-scene-line)" strokeOpacity="0.7" strokeWidth="1">
          <circle cx="470" cy="262" r="3" />
          <circle cx="360" cy="744" r="3" />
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

        <g className="ds-scene-pulses" fill="none" strokeLinecap="round">
          <g
            className="ds-pulse-halo"
            stroke="var(--ds-scene-line)"
            strokeWidth="4.5"
            strokeOpacity="0.28"
          >
            <path className="ds-pulse" d="M0 214 H214 L262 262 H520" pathLength={100} />
            <path className="ds-pulse ds-pulse-b" d="M1600 812 H1436 L1392 768 H1250" pathLength={100} />
            <path className="ds-pulse ds-pulse-c" d="M1600 180 H1390 L1344 226 H1164" pathLength={100} />
            <path className="ds-pulse ds-pulse-d" d="M0 760 H150 L196 714 H330 L360 744" pathLength={100} />
            <path className="ds-pulse ds-pulse-e" d="M0 150 H150 L190 190 H330 L360 160 H470" pathLength={100} />
            <path className="ds-pulse ds-pulse-f" d="M1600 880 H1480 L1430 930 H1300 L1270 900" pathLength={100} />
            <path className="ds-pulse ds-pulse-g" d="M1240 0 V50 L1200 90 H1096" pathLength={100} />
            <path className="ds-pulse ds-pulse-h" d="M420 1000 V950 L460 910 H540 L570 880" pathLength={100} />
          </g>
          <g stroke="var(--ds-scene-line)" strokeWidth="1.6">
            <path className="ds-pulse" d="M0 214 H214 L262 262 H520" pathLength={100} />
            <path className="ds-pulse ds-pulse-b" d="M1600 812 H1436 L1392 768 H1250" pathLength={100} />
            <path className="ds-pulse ds-pulse-c" d="M1600 180 H1390 L1344 226 H1164" pathLength={100} />
            <path className="ds-pulse ds-pulse-d" d="M0 760 H150 L196 714 H330 L360 744" pathLength={100} />
            <path className="ds-pulse ds-pulse-e" d="M0 150 H150 L190 190 H330 L360 160 H470" pathLength={100} />
            <path className="ds-pulse ds-pulse-f" d="M1600 880 H1480 L1430 930 H1300 L1270 900" pathLength={100} />
            <path className="ds-pulse ds-pulse-g" d="M1240 0 V50 L1200 90 H1096" pathLength={100} />
            <path className="ds-pulse ds-pulse-h" d="M420 1000 V950 L460 910 H540 L570 880" pathLength={100} />
          </g>
        </g>

        <ellipse cx="800" cy="500" rx="680" ry="420" fill={`url(#${uid}-center-glow)`} />

        <g className="ds-fan-unit ds-fan-left">
          <TurboFanShell uid={uid} cx={520} cy={500} scale={1.8} />
        </g>
        <g className="ds-fan-unit ds-fan-right">
          <TurboFanShell uid={uid} cx={1080} cy={500} scale={1.8} />
        </g>
      </svg>
      <GamingFanRotorPlate uid={uid} cx={520} cy={500} scale={1.8} side="left" />
      <GamingFanRotorPlate uid={uid} cx={1080} cy={500} scale={1.8} side="right" reverse delay="-1.3s" />
    </div>
  );
}