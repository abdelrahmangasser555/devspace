import { useId, type ReactNode } from "react";
import { useDesktopTheme } from "../../theme/DesktopThemeProvider.js";
import { SketchLogo, StudioLogo, type SketchLogoId } from "./theme-variants.js";

export type IconThemeMode = "gaming" | "sketchbook" | "studio";

export type AppLogoProps = {
  size?: number;
  className?: string;
  title?: string;
  /** Force a theme variant; defaults to the active desktop theme. */
  themeMode?: IconThemeMode;
};

function useUid() {
  return useId().replace(/[^a-zA-Z0-9_-]/g, "");
}

/** Shared machined-tile chassis for built-in OS app logos. */
function Tile(props: { uid: string; children: ReactNode; tint?: string }) {
  const { uid } = props;
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-tile`} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0%" stopColor="#2A2E38" />
          <stop offset="38%" stopColor="#171A21" />
          <stop offset="100%" stopColor="#0A0B0F" />
        </linearGradient>
        <linearGradient id={`${uid}-edge`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.28" />
          <stop offset="45%" stopColor="#FFFFFF" stopOpacity="0.05" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.6" />
        </linearGradient>
        <linearGradient id={`${uid}-metal`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#F4F6FA" />
          <stop offset="45%" stopColor="#B9C0CC" />
          <stop offset="100%" stopColor="#6C7382" />
        </linearGradient>
        <linearGradient id={`${uid}-red`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--ds-accent-hot, #FF5A6E)" />
          <stop offset="50%" stopColor="var(--ds-accent, #FF1E3C)" />
          <stop offset="100%" stopColor="var(--ds-accent-deep, #9C0E22)" />
        </linearGradient>
        <linearGradient id={`${uid}-glass`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.16" />
          <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.02" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <clipPath id={`${uid}-clip`}>
          <path d="M14 3 H50 L61 14 V50 L50 61 H14 L3 50 V14 Z" />
        </clipPath>
      </defs>
      <path d="M14 3 H50 L61 14 V50 L50 61 H14 L3 50 V14 Z" fill={`url(#${uid}-tile)`} />
      <g clipPath={`url(#${uid}-clip)`}>
        <path d="M0 0 H64 V30 C40 34 22 26 0 34 Z" fill={`url(#${uid}-glass)`} />
        {/* carbon weave hint */}
        <g opacity="0.35" stroke="#FFFFFF" strokeOpacity="0.05" strokeWidth="0.6">
          <path d="M-10 20 L20 -10 M-10 32 L32 -10 M-10 44 L44 -10 M-10 56 L56 -10 M2 68 L68 2 M14 68 L68 14 M26 68 L68 26 M38 68 L68 38" />
        </g>
        {props.children}
        <path d="M3 57 H61 V61 H3 Z" fill={props.tint ?? "var(--ds-accent, #FF1E3C)"} opacity="0.0" />
      </g>
      <path
        d="M14 3 H50 L61 14 V50 L50 61 H14 L3 50 V14 Z"
        fill="none"
        stroke={`url(#${uid}-edge)`}
        strokeWidth="1.2"
      />
      {/* crimson precision cut on the lower-left chamfer */}
      <path d="M3 50 L14 61" stroke="var(--ds-accent, #FF1E3C)" strokeWidth="1.6" strokeLinecap="round" opacity="0.9" />
    </>
  );
}

function LogoSvg(props: AppLogoProps & { children: ReactNode }) {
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

/** G3 Code — dark-titanium blade with a crimson-lit geometric G3 and terminal chevron. */
function G3CodeLogoGaming(props: AppLogoProps) {
  const uid = useUid();
  return (
    <LogoSvg {...props}>
      <defs>
        <linearGradient id={`${uid}-blade`} x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0%" stopColor="#3B414D" />
          <stop offset="30%" stopColor="#1E222A" />
          <stop offset="70%" stopColor="#101217" />
          <stop offset="100%" stopColor="#07080B" />
        </linearGradient>
        <linearGradient id={`${uid}-rim`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#C9D0DB" stopOpacity="0.7" />
          <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.08" />
          <stop offset="100%" stopColor="var(--ds-accent, #FF1E3C)" stopOpacity="0.75" />
        </linearGradient>
        <linearGradient id={`${uid}-g`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="55%" stopColor="#D3D8E1" />
          <stop offset="100%" stopColor="#8B93A2" />
        </linearGradient>
        <linearGradient id={`${uid}-three`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--ds-accent-hot, #FF5A6E)" />
          <stop offset="50%" stopColor="var(--ds-accent, #FF1E3C)" />
          <stop offset="100%" stopColor="var(--ds-accent-deep, #9C0E22)" />
        </linearGradient>
        <radialGradient id={`${uid}-lit`} cx="70%" cy="75%" r="60%">
          <stop offset="0%" stopColor="var(--ds-accent, #FF1E3C)" stopOpacity="0.45" />
          <stop offset="100%" stopColor="var(--ds-accent, #FF1E3C)" stopOpacity="0" />
        </radialGradient>
        <clipPath id={`${uid}-clip`}>
          <path d="M12 2 H44 L62 20 V52 L52 62 H20 L2 44 V12 Z" />
        </clipPath>
      </defs>
      <path d="M12 2 H44 L62 20 V52 L52 62 H20 L2 44 V12 Z" fill={`url(#${uid}-blade)`} />
      <g clipPath={`url(#${uid}-clip)`}>
        <rect width="64" height="64" fill={`url(#${uid}-lit)`} />
        {/* brushed lines */}
        <g stroke="#FFFFFF" strokeOpacity="0.045" strokeWidth="0.7">
          {Array.from({ length: 16 }, (_, i) => (
            <path key={i} d={`M${-20 + i * 6} 70 L${30 + i * 6} -6`} />
          ))}
        </g>
        {/* bevel highlight along the top edge */}
        <path d="M12 3.5 H43.5" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="1" />
        {/* crimson light seam */}
        <path d="M4 46 L18 60" stroke="var(--ds-accent, #FF1E3C)" strokeWidth="2" opacity="0.95" />
        <path d="M46 4 L60 18" stroke="var(--ds-accent, #FF1E3C)" strokeWidth="1.2" opacity="0.55" />
      </g>
      <path d="M12 2 H44 L62 20 V52 L52 62 H20 L2 44 V12 Z" fill="none" stroke={`url(#${uid}-rim)`} strokeWidth="1.3" />

      {/* geometric G */}
      <path
        d="M30 17 H17 L12 22 V42 L17 47 H30 V33 H23"
        fill="none"
        stroke={`url(#${uid}-g)`}
        strokeWidth="4.2"
        strokeLinejoin="miter"
        strokeLinecap="butt"
      />
      {/* geometric 3 */}
      <path
        d="M36 17 H49 L53 21 V28 L49 32 L53 36 V43 L49 47 H36"
        fill="none"
        stroke={`url(#${uid}-three)`}
        strokeWidth="4.2"
        strokeLinejoin="miter"
      />
      <path d="M44 32 H49" stroke={`url(#${uid}-three)`} strokeWidth="4.2" />
      {/* terminal chevron */}
      <path d="M27 55 L31 58 L27 61" fill="none" stroke="var(--ds-accent, #FF1E3C)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" opacity="0" />
    </LogoSvg>
  );
}

/** OpenBot — fluffy creature mascot with a glowing visor. */
function OpenBotLogoGaming(props: AppLogoProps) {
  const uid = useUid();
  // Outer silhouette: pointed fox ears, sculpted cheek tufts, tapered chin.
  const silhouette =
    "M32 12 " +
    "C36 12 39 13 42 15 L52 4 C54 10 54.5 16 53 21 " +
    "C57 25 58.5 30 57 35 L61 38 L56.5 40.5 " +
    "C58 44 56 47.5 52.5 48.5 L54 52 L49 51.5 " +
    "C46 56.5 39 60 32 60.5 " +
    "C25 60 18 56.5 15 51.5 L10 52 L11.5 48.5 " +
    "C8 47.5 6 44 7.5 40.5 L3 38 L7 35 " +
    "C5.5 30 7 25 11 21 C9.5 16 10 10 12 4 L22 15 " +
    "C25 13 28 12 32 12 Z";
  return (
    <LogoSvg {...props}>
      <defs>
        <linearGradient id={`${uid}-fur`} x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stopColor="#4A5160" />
          <stop offset="35%" stopColor="#2A2F3A" />
          <stop offset="75%" stopColor="#15181F" />
          <stop offset="100%" stopColor="#0A0B0F" />
        </linearGradient>
        <linearGradient id={`${uid}-ivory`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FBF7F1" />
          <stop offset="60%" stopColor="#E6DCCF" />
          <stop offset="100%" stopColor="#B9AC9D" />
        </linearGradient>
        <linearGradient id={`${uid}-ear`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--ds-accent-hot, #FF5A6E)" />
          <stop offset="100%" stopColor="#A3122A" />
        </linearGradient>
        <linearGradient id={`${uid}-visor`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#2B303B" />
          <stop offset="40%" stopColor="#11141A" />
          <stop offset="100%" stopColor="#040507" />
        </linearGradient>
        <linearGradient id={`${uid}-rim`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#8A92A3" stopOpacity="0.9" />
          <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.25" />
          <stop offset="100%" stopColor="var(--ds-accent, #FF1E3C)" stopOpacity="0.8" />
        </linearGradient>
        <linearGradient id={`${uid}-eye`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFE3E7" />
          <stop offset="35%" stopColor="#FF4D63" />
          <stop offset="100%" stopColor="var(--ds-accent, #FF1E3C)" />
        </linearGradient>
        <radialGradient id={`${uid}-eyeglow`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--ds-accent, #FF1E3C)" stopOpacity="0.55" />
          <stop offset="100%" stopColor="var(--ds-accent, #FF1E3C)" stopOpacity="0" />
        </radialGradient>
        <filter id={`${uid}-glow`} x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="1.4" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <clipPath id={`${uid}-clip`}>
          <path d={silhouette} />
        </clipPath>
      </defs>

      {/* ears (behind head) */}
      <path d="M13 20 L10.5 2.5 L25 13.5 Z" fill={`url(#${uid}-fur)`} stroke="#5A6272" strokeOpacity="0.7" strokeWidth="0.8" strokeLinejoin="round" />
      <path d="M51 20 L53.5 2.5 L39 13.5 Z" fill={`url(#${uid}-fur)`} stroke="#5A6272" strokeOpacity="0.7" strokeWidth="0.8" strokeLinejoin="round" />
      <path d="M14.6 17.2 L13.2 7 L21.8 13.6 Z" fill={`url(#${uid}-ear)`} opacity="0.9" />
      <path d="M49.4 17.2 L50.8 7 L42.2 13.6 Z" fill={`url(#${uid}-ear)`} opacity="0.9" />
      <path d="M11.6 5.6 L10.5 2.5 L14.2 5.2 Z" fill="#E9E2D8" opacity="0.85" />
      <path d="M52.4 5.6 L53.5 2.5 L49.8 5.2 Z" fill="#E9E2D8" opacity="0.85" />

      {/* head */}
      <path d={silhouette} fill={`url(#${uid}-fur)`} stroke="#626A7A" strokeOpacity="0.75" strokeWidth="0.9" strokeLinejoin="round" />
      <g clipPath={`url(#${uid}-clip)`}>
        {/* ivory brow blaze */}
        <path d="M32 12 C29 17 28.5 21 32 25 C35.5 21 35 17 32 12 Z" fill={`url(#${uid}-ivory)`} opacity="0.92" />
        {/* ivory cheek ruff */}
        <path d="M4 40 C10 44 13 49 15 55 C18 58 24 60.5 32 60.8 C40 60.5 46 58 49 55 C51 49 54 44 60 40 L60 62 L4 62 Z" fill={`url(#${uid}-ivory)`} opacity="0.95" />
        <path d="M15 55 L19 50 L20 56 L24 52 L25 58" fill="none" stroke="#9C8F80" strokeOpacity="0.55" strokeWidth="0.7" strokeLinejoin="round" />
        <path d="M49 55 L45 50 L44 56 L40 52 L39 58" fill="none" stroke="#9C8F80" strokeOpacity="0.55" strokeWidth="0.7" strokeLinejoin="round" />
        {/* rim light */}
        <path d="M12 22 C9 27 8 32 10 36" stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="1.2" fill="none" strokeLinecap="round" />
      </g>

      {/* sculpted cheek fur tufts */}
      <g fill="none" stroke="#C9D0DB" strokeOpacity="0.35" strokeWidth="0.8" strokeLinecap="round">
        <path d="M8 36 L12 37.5" />
        <path d="M56 36 L52 37.5" />
        <path d="M23 15.5 L25 18" />
        <path d="M41 15.5 L39 18" />
      </g>

      {/* smoked-glass visor mask */}
      <path
        d="M14 27.5 C14 23.5 18 21.5 23 21.5 H41 C46 21.5 50 23.5 50 27.5 V32 C50 37 45.5 40 40 40 H24 C18.5 40 14 37 14 32 Z"
        fill={`url(#${uid}-visor)`}
        stroke={`url(#${uid}-rim)`}
        strokeWidth="1"
      />
      <path d="M18 25 C22 23.2 28 23 33 23.4" stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="1.1" strokeLinecap="round" fill="none" />
      <ellipse cx="23.5" cy="31" rx="7" ry="5" fill={`url(#${uid}-eyeglow)`} />
      <ellipse cx="40.5" cy="31" rx="7" ry="5" fill={`url(#${uid}-eyeglow)`} />
      {/* expressive slanted eyes */}
      <g filter={`url(#${uid}-glow)`}>
        <path d="M19 29.2 L28 31.2 L27 34.2 L19.6 32.6 Z" fill={`url(#${uid}-eye)`} />
        <path d="M45 29.2 L36 31.2 L37 34.2 L44.4 32.6 Z" fill={`url(#${uid}-eye)`} />
      </g>
      <path d="M20.5 30.2 L23 30.8" stroke="#FFFFFF" strokeOpacity="0.9" strokeWidth="0.7" strokeLinecap="round" />
      <path d="M43.5 30.2 L41 30.8" stroke="#FFFFFF" strokeOpacity="0.9" strokeWidth="0.7" strokeLinecap="round" />

      {/* muzzle + nose */}
      <path d="M29.2 45.2 H34.8 L32 48 Z" fill="#0A0B0E" stroke="#D9CFC3" strokeOpacity="0.5" strokeWidth="0.5" strokeLinejoin="round" />
      <path d="M32 48 V50 M32 50 C31 51.4 29.4 51.2 28.6 50.2 M32 50 C33 51.4 34.6 51.2 35.4 50.2" fill="none" stroke="#3A2E2A" strokeWidth="0.8" strokeLinecap="round" />

      {/* precision collar */}
      <path d="M22 58.5 C26 60.4 38 60.4 42 58.5" fill="none" stroke="#8A92A3" strokeWidth="1.6" strokeLinecap="round" />
      <rect x="30" y="58.2" width="4" height="3" rx="0.8" fill="var(--ds-accent, #FF1E3C)" />

      {/* antenna */}
      <path d="M32 12 V7.5" stroke="#8A92A3" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="32" cy="6.2" r="1.7" fill="var(--ds-accent, #FF1E3C)" />
      <circle cx="32" cy="6.2" r="3" fill="none" stroke="var(--ds-accent, #FF1E3C)" strokeOpacity="0.35" strokeWidth="0.6" />
    </LogoSvg>
  );
}
function ExplorerLogoGaming(props: AppLogoProps) {
  const uid = useUid();
  return (
    <LogoSvg {...props}>
      <Tile uid={uid}>
        {/* back folder plate */}
        <path d="M13 20 H26 L30 24 H51 V46 H13 Z" fill="#3A151C" stroke="var(--ds-accent, #FF1E3C)" strokeOpacity="0.55" strokeWidth="1" strokeLinejoin="round" />
        {/* front plate */}
        <path d="M11 28 H53 L49 47 H15 Z" fill={`url(#${uid}-metal)`} stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="0.8" strokeLinejoin="round" />
        <path d="M17 33 H40" stroke="#3A404C" strokeOpacity="0.55" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M17 38 H33" stroke="#3A404C" strokeOpacity="0.4" strokeWidth="1.4" strokeLinecap="round" />
        <circle cx="44" cy="38" r="2" fill="var(--ds-accent, #FF1E3C)" />
      </Tile>
    </LogoSvg>
  );
}

function ConnectionsLogoGaming(props: AppLogoProps) {
  const uid = useUid();
  return (
    <LogoSvg {...props}>
      <Tile uid={uid}>
        <g fill="none" stroke={`url(#${uid}-metal)`} strokeWidth="2.2" strokeLinecap="round">
          <path d="M22 24 L32 34 L42 24" />
          <path d="M32 34 V46" />
        </g>
        <path d="M22 24 L32 34 L42 24" fill="none" stroke="var(--ds-accent, #FF1E3C)" strokeOpacity="0.0" strokeWidth="2" />
        {/* plugs */}
        <g>
          <rect x="15" y="15" width="12" height="10" rx="2.5" fill={`url(#${uid}-metal)`} />
          <path d="M18 15 V11 M24 15 V11" stroke="#D5DAE3" strokeWidth="1.6" strokeLinecap="round" />
          <rect x="37" y="15" width="12" height="10" rx="2.5" fill={`url(#${uid}-metal)`} />
          <path d="M40 15 V11 M46 15 V11" stroke="#D5DAE3" strokeWidth="1.6" strokeLinecap="round" />
          <rect x="26" y="44" width="12" height="9" rx="2.5" fill={`url(#${uid}-red)`} />
        </g>
        <circle cx="32" cy="34" r="3.2" fill="#0B0C10" stroke="var(--ds-accent, #FF1E3C)" strokeWidth="1.6" />
      </Tile>
    </LogoSvg>
  );
}

function UsageLogoGaming(props: AppLogoProps) {
  const uid = useUid();
  return (
    <LogoSvg {...props}>
      <Tile uid={uid}>
        <path d="M16 46 A18 18 0 1 1 48 46" fill="none" stroke="#2A2F3A" strokeWidth="4" strokeLinecap="round" />
        <path d="M16 46 A18 18 0 0 1 40 20" fill="none" stroke={`url(#${uid}-red)`} strokeWidth="4" strokeLinecap="round" />
        <g>
          <rect x="23" y="36" width="4" height="9" rx="1" fill={`url(#${uid}-metal)`} />
          <rect x="30" y="31" width="4" height="14" rx="1" fill={`url(#${uid}-metal)`} />
          <rect x="37" y="27" width="4" height="18" rx="1" fill="var(--ds-accent, #FF1E3C)" />
        </g>
        <path d="M32 40 L41 29" stroke="#FFFFFF" strokeOpacity="0.85" strokeWidth="1.4" strokeLinecap="round" />
        <circle cx="32" cy="40" r="2" fill="#FFFFFF" />
      </Tile>
    </LogoSvg>
  );
}

function SettingsLogoGaming(props: AppLogoProps) {
  const uid = useUid();
  const teeth = Array.from({ length: 10 }, (_, i) => i * 36);
  return (
    <LogoSvg {...props}>
      <Tile uid={uid}>
        <g transform="translate(32 32)">
          {teeth.map((deg) => (
            <rect key={deg} x="-3.2" y="-22" width="6.4" height="8" rx="1.2" fill={`url(#${uid}-metal)`} transform={`rotate(${deg})`} />
          ))}
          <circle r="16" fill={`url(#${uid}-metal)`} />
          <circle r="12.5" fill="#14171D" stroke="#000" strokeOpacity="0.5" strokeWidth="0.8" />
          <circle r="8" fill="none" stroke="var(--ds-accent, #FF1E3C)" strokeWidth="1.6" strokeDasharray="30 20" transform="rotate(-40)" />
          <circle r="3.4" fill={`url(#${uid}-metal)`} />
        </g>
      </Tile>
    </LogoSvg>
  );
}

function UsersLogoGaming(props: AppLogoProps) {
  const uid = useUid();
  return (
    <LogoSvg {...props}>
      <Tile uid={uid}>
        {/* rear person */}
        <circle cx="41" cy="24" r="6" fill="#5B6272" />
        <path d="M31 46 C31 37 35 33 41 33 C47 33 51 37 51 46 Z" fill="#4A5160" />
        {/* front person */}
        <circle cx="26" cy="23" r="7.5" fill={`url(#${uid}-metal)`} />
        <path d="M13 48 C13 37 18 32 26 32 C34 32 39 37 39 48 Z" fill={`url(#${uid}-metal)`} />
        <path d="M13 48 H39" stroke="var(--ds-accent, #FF1E3C)" strokeWidth="2" strokeLinecap="round" />
      </Tile>
    </LogoSvg>
  );
}

function ClusterLogoGaming(props: AppLogoProps) {
  const uid = useUid();
  return (
    <LogoSvg {...props}>
      <Tile uid={uid}>
        {[16, 27, 38].map((y, i) => (
          <g key={y}>
            <rect x="14" y={y} width="36" height="9" rx="2" fill={i === 1 ? "#1B1F27" : "#20242D"} stroke={`url(#${uid}-metal)`} strokeOpacity="0.7" strokeWidth="0.9" />
            <path d={`M18 ${y + 4.5} H32`} stroke="#8A92A3" strokeOpacity="0.6" strokeWidth="1" />
            <circle cx="44" cy={y + 4.5} r="1.6" fill={i === 2 ? "#F5B942" : "#3DDC97"} />
            <circle cx="39" cy={y + 4.5} r="1.6" fill="var(--ds-accent, #FF1E3C)" opacity={i === 0 ? 1 : 0.55} />
          </g>
        ))}
      </Tile>
    </LogoSvg>
  );
}

function LogsLogoGaming(props: AppLogoProps) {
  const uid = useUid();
  return (
    <LogoSvg {...props}>
      <Tile uid={uid}>
        <rect x="13" y="15" width="38" height="34" rx="3" fill="#0A0B0F" stroke={`url(#${uid}-metal)`} strokeOpacity="0.6" strokeWidth="1" />
        <path d="M13 21 H51" stroke="#FFFFFF" strokeOpacity="0.12" strokeWidth="0.8" />
        <circle cx="17" cy="18" r="1.1" fill="var(--ds-accent, #FF1E3C)" />
        <circle cx="20.5" cy="18" r="1.1" fill="#5B6272" />
        <path d="M18 28 L22 31 L18 34" fill="none" stroke="var(--ds-accent, #FF1E3C)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M25 34 H32" stroke="var(--ds-accent, #FF1E3C)" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M18 40 H42" stroke="#B9C0CC" strokeOpacity="0.7" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M18 44.5 H36" stroke="#B9C0CC" strokeOpacity="0.4" strokeWidth="1.6" strokeLinecap="round" />
      </Tile>
    </LogoSvg>
  );
}

function ReleasesLogoGaming(props: AppLogoProps) {
  const uid = useUid();
  return (
    <LogoSvg {...props}>
      <Tile uid={uid}>
        {/* isometric package */}
        <path d="M32 13 L49 21 L32 29 L15 21 Z" fill={`url(#${uid}-metal)`} />
        <path d="M15 21 L32 29 V50 L15 42 Z" fill="#6C7382" />
        <path d="M49 21 L32 29 V50 L49 42 Z" fill="#3E4450" />
        <path d="M23.5 17 L40.5 25" stroke="var(--ds-accent, #FF1E3C)" strokeWidth="2" />
        <path d="M32 29 V50" stroke="var(--ds-accent, #FF1E3C)" strokeOpacity="0.8" strokeWidth="1.2" />
        <path d="M40 44 L45 41.5" stroke="#FFFFFF" strokeOpacity="0.5" strokeWidth="1.2" />
      </Tile>
    </LogoSvg>
  );
}

export function G3CodeLogo(props: AppLogoProps) {
  return <ThemedLogo id="g3-code" props={props} gaming={G3CodeLogoGaming} />;
}
export function OpenBotLogo(props: AppLogoProps) {
  return <ThemedLogo id="openbot" props={props} gaming={OpenBotLogoGaming} />;
}
export function ExplorerLogo(props: AppLogoProps) {
  return <ThemedLogo id="explorer" props={props} gaming={ExplorerLogoGaming} />;
}
export function ConnectionsLogo(props: AppLogoProps) {
  return <ThemedLogo id="connections" props={props} gaming={ConnectionsLogoGaming} />;
}
export function UsageLogo(props: AppLogoProps) {
  return <ThemedLogo id="usage" props={props} gaming={UsageLogoGaming} />;
}
export function SettingsLogo(props: AppLogoProps) {
  return <ThemedLogo id="settings" props={props} gaming={SettingsLogoGaming} />;
}
export function UsersLogo(props: AppLogoProps) {
  return <ThemedLogo id="users" props={props} gaming={UsersLogoGaming} />;
}
export function ClusterLogo(props: AppLogoProps) {
  return <ThemedLogo id="cluster" props={props} gaming={ClusterLogoGaming} />;
}
export function LogsLogo(props: AppLogoProps) {
  return <ThemedLogo id="logs" props={props} gaming={LogsLogoGaming} />;
}
export function ReleasesLogo(props: AppLogoProps) {
  return <ThemedLogo id="releases" props={props} gaming={ReleasesLogoGaming} />;
}

function ThemedLogo(props: {
  id: SketchLogoId;
  props: AppLogoProps;
  gaming: (p: AppLogoProps) => ReactNode;
}) {
  const { iconMode } = useDesktopTheme();
  const mode = props.props.themeMode ?? iconMode;
  if (mode === "sketchbook") return <SketchLogo id={props.id} {...props.props} />;
  if (mode === "studio") return <StudioLogo id={props.id} {...props.props} />;
  const Gaming = props.gaming;
  return <Gaming {...props.props} />;
}

export const APP_LOGOS = {
  "g3-code": G3CodeLogo,
  openbot: OpenBotLogo,
  explorer: ExplorerLogo,
  connections: ConnectionsLogo,
  usage: UsageLogo,
  settings: SettingsLogo,
  users: UsersLogo,
  cluster: ClusterLogo,
  logs: LogsLogo,
  releases: ReleasesLogo,
} as const;

export type AppLogoId = keyof typeof APP_LOGOS;
