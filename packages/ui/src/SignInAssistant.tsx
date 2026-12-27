import { useEffect, useId, useRef, useState } from "react";

const VIEW = 200;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

type SignInAssistantProps = {
  accentColor: string;
  busy?: boolean;
  /** Small mark inside the login card header. */
  compact?: boolean;
};

/** Gaming-only sign-in companion — chamfered hex visor (no blobatar). */
export function SignInAssistant(props: SignInAssistantProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const uid = useId().replace(/:/g, "");
  const [hovered, setHovered] = useState(false);
  const [gaze, setGaze] = useState({ x: 0, y: 0 });

  const angry = hovered && !props.busy;
  const accent = props.accentColor;

  useEffect(() => {
    function onMove(event: PointerEvent) {
      const el = rootRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const nx = (event.clientX - cx) / (rect.width / 2);
      const ny = (event.clientY - cy) / (rect.height / 2);
      setGaze({
        x: clamp(nx, -1, 1) * 9,
        y: clamp(ny, -1, 1) * 6,
      });
    }
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  const eyeH = angry ? 4 : 11;
  const eyeW = angry ? 20 : 14;
  const eyeY = 92 + gaze.y * 0.35;
  const eyeLift = angry ? 2 : 0;

  return (
    <div
      ref={rootRef}
      className={`ds-signin-mark${props.compact ? " is-compact" : ""}${props.busy ? " is-busy" : ""}${angry ? " is-angry" : ""}`}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      role="img"
      aria-label="Devsist"
    >
      <svg viewBox={`0 0 ${VIEW} ${VIEW}`} className="ds-signin-mark-svg" aria-hidden="true">
        <defs>
          <linearGradient id={`${uid}-shell`} x1="0.15" y1="0" x2="0.85" y2="1">
            <stop offset="0%" stopColor={accent} stopOpacity="0.38" />
            <stop offset="42%" stopColor="#14161C" stopOpacity="0.72" />
            <stop offset="100%" stopColor="#06070A" stopOpacity="0.78" />
          </linearGradient>
          <linearGradient id={`${uid}-rim`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#E8ECF4" stopOpacity="0.55" />
            <stop offset="55%" stopColor={accent} stopOpacity="0.85" />
            <stop offset="100%" stopColor={accent} stopOpacity="0.35" />
          </linearGradient>
          <filter id={`${uid}-glow`} x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="6" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <clipPath id={`${uid}-clip`}>
            <path d="M 36 28 H 164 L 184 48 V 152 L 164 172 H 36 L 16 152 V 48 Z" />
          </clipPath>
        </defs>

        <g filter={angry ? `url(#${uid}-glow)` : undefined}>
          <path
            d="M 36 28 H 164 L 184 48 V 152 L 164 172 H 36 L 16 152 V 48 Z"
            fill={`url(#${uid}-shell)`}
            stroke={`url(#${uid}-rim)`}
            strokeWidth="2.2"
          />
          <path
            d="M 36 28 H 164 L 184 48 V 152 L 164 172 H 36 L 16 152 V 48 Z"
            fill="none"
            stroke={accent}
            strokeOpacity="0.22"
            strokeWidth="8"
          />
        </g>

        <path d="M 100 12 V 22" stroke="#8A92A3" strokeWidth="1.4" />
        <circle cx="100" cy="9" r="2.2" fill={accent} />

        <g clipPath={`url(#${uid}-clip)`}>
          <path d="M 16 78 H 184" stroke={accent} strokeOpacity="0.12" strokeWidth="1" />
          <path d="M 16 118 H 184" stroke={accent} strokeOpacity="0.08" strokeWidth="1" />
          {[-1, 1].map((side) => (
            <path
              key={side}
              d={`M ${100 + side * 52} 52 L ${100 + side * 68} 68 L ${100 + side * 52} 84`}
              fill="none"
              stroke={accent}
              strokeOpacity="0.25"
              strokeWidth="1.2"
            />
          ))}
        </g>

        <rect
          x={62 + gaze.x - (eyeW - 14) / 2}
          y={eyeY - eyeLift}
          width={eyeW}
          height={eyeH}
          rx={angry ? 0.5 : 1}
          fill={angry ? accent : "#050608"}
          stroke={accent}
          strokeWidth="1.2"
        />
        <rect
          x={124 + gaze.x - (eyeW - 14) / 2}
          y={eyeY - eyeLift}
          width={eyeW}
          height={eyeH}
          rx={angry ? 0.5 : 1}
          fill={angry ? accent : "#050608"}
          stroke={accent}
          strokeWidth="1.2"
        />

        {props.busy ? (
          <path
            d="M 78 138 H 122"
            stroke={accent}
            strokeWidth="2"
            strokeDasharray="4 5"
            className="ds-signin-mark-scan"
          />
        ) : (
          <path
            d="M 88 138 L 100 148 L 112 138"
            fill="none"
            stroke="#9AA2B1"
            strokeWidth="1.4"
            strokeOpacity="0.7"
          />
        )}
      </svg>
    </div>
  );
}