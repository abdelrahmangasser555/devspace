import { useId, type ReactNode } from "react";

export type AppLogoProps = {
  size?: number;
  className?: string;
  title?: string;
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
          <stop offset="0%" stopColor="#FF5A6E" />
          <stop offset="50%" stopColor="#FF1E3C" />
          <stop offset="100%" stopColor="#9C0E22" />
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
        <path d="M3 57 H61 V61 H3 Z" fill={props.tint ?? "#FF1E3C"} opacity="0.0" />
      </g>
      <path
        d="M14 3 H50 L61 14 V50 L50 61 H14 L3 50 V14 Z"
        fill="none"
        stroke={`url(#${uid}-edge)`}
        strokeWidth="1.2"
      />
      {/* crimson precision cut on the lower-left chamfer */}
      <path d="M3 50 L14 61" stroke="#FF1E3C" strokeWidth="1.6" strokeLinecap="round" opacity="0.9" />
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
export function G3CodeLogo(props: AppLogoProps) {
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
          <stop offset="100%" stopColor="#FF1E3C" stopOpacity="0.75" />
        </linearGradient>
        <linearGradient id={`${uid}-g`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="55%" stopColor="#D3D8E1" />
          <stop offset="100%" stopColor="#8B93A2" />
        </linearGradient>
        <linearGradient id={`${uid}-three`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FF6B7D" />
          <stop offset="50%" stopColor="#FF1E3C" />
          <stop offset="100%" stopColor="#A50F25" />
        </linearGradient>
        <radialGradient id={`${uid}-lit`} cx="70%" cy="75%" r="60%">
          <stop offset="0%" stopColor="#FF1E3C" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#FF1E3C" stopOpacity="0" />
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
        <path d="M4 46 L18 60" stroke="#FF1E3C" strokeWidth="2" opacity="0.95" />
        <path d="M46 4 L60 18" stroke="#FF1E3C" strokeWidth="1.2" opacity="0.55" />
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
      <path d="M27 55 L31 58 L27 61" fill="none" stroke="#FF1E3C" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" opacity="0" />
    </LogoSvg>
  );
}

/** OpenBot — fluffy creature mascot with a glowing visor. */
export function OpenBotLogo(props: AppLogoProps) {
  const uid = useUid();
  const fur =
    "M32 9 " +
    "C35 5 40 5 42 9 C47 6 52 9 52 14 " +
    "C57 15 59 20 56 24 " +
    "C60 28 59 34 55 36 " +
    "C57 41 54 46 50 47 " +
    "C49 52 44 55 40 53 " +
    "C37 57 27 57 24 53 " +
    "C20 55 15 52 14 47 " +
    "C10 46 7 41 9 36 " +
    "C5 34 4 28 8 24 " +
    "C5 20 7 15 12 14 " +
    "C12 9 17 6 22 9 " +
    "C24 5 29 5 32 9 Z";
  return (
    <LogoSvg {...props}>
      <defs>
        <radialGradient id={`${uid}-fur`} cx="40%" cy="30%" r="80%">
          <stop offset="0%" stopColor="#F6EFE6" />
          <stop offset="55%" stopColor="#D9CBBB" />
          <stop offset="100%" stopColor="#9C8B7B" />
        </radialGradient>
        <linearGradient id={`${uid}-ear`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#EFE5DA" />
          <stop offset="100%" stopColor="#B6A595" />
        </linearGradient>
        <linearGradient id={`${uid}-inner`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FF8A98" />
          <stop offset="100%" stopColor="#C9415A" />
        </linearGradient>
        <linearGradient id={`${uid}-visor`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#232833" />
          <stop offset="50%" stopColor="#0D0F14" />
          <stop offset="100%" stopColor="#050608" />
        </linearGradient>
        <linearGradient id={`${uid}-eye`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFD3D9" />
          <stop offset="40%" stopColor="#FF4D63" />
          <stop offset="100%" stopColor="#FF1E3C" />
        </linearGradient>
        <radialGradient id={`${uid}-muzzle`} cx="50%" cy="40%" r="70%">
          <stop offset="0%" stopColor="#FFF9F2" />
          <stop offset="100%" stopColor="#E3D5C6" />
        </radialGradient>
        <filter id={`${uid}-glow`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.6" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* ears */}
      <path d="M15 19 L11 4 L26 12 Z" fill={`url(#${uid}-ear)`} stroke="#8C7B6C" strokeWidth="0.8" strokeLinejoin="round" />
      <path d="M49 19 L53 4 L38 12 Z" fill={`url(#${uid}-ear)`} stroke="#8C7B6C" strokeWidth="0.8" strokeLinejoin="round" />
      <path d="M16.5 16 L14.5 8 L22.5 12.5 Z" fill={`url(#${uid}-inner)`} opacity="0.9" />
      <path d="M47.5 16 L49.5 8 L41.5 12.5 Z" fill={`url(#${uid}-inner)`} opacity="0.9" />

      {/* fur body */}
      <path d={fur} fill={`url(#${uid}-fur)`} stroke="#8A796A" strokeOpacity="0.55" strokeWidth="0.9" strokeLinejoin="round" />
      {/* fur tuft strokes */}
      <g fill="none" stroke="#FFFFFF" strokeOpacity="0.45" strokeWidth="0.9" strokeLinecap="round">
        <path d="M20 14 C22 12 25 12 26 14" />
        <path d="M38 14 C40 12 43 12 44 14" />
        <path d="M11 27 C12 25 14 24 16 25" />
        <path d="M48 25 C50 24 52 25 53 27" />
        <path d="M13 40 C15 41 16 43 16 45" />
        <path d="M51 40 C49 41 48 43 48 45" />
      </g>
      <g fill="none" stroke="#7A695B" strokeOpacity="0.35" strokeWidth="0.8" strokeLinecap="round">
        <path d="M27 10 L28 13" />
        <path d="M36 10 L35 13" />
        <path d="M9 31 L12 31" />
        <path d="M55 31 L52 31" />
        <path d="M24 53 L25 50" />
        <path d="M40 53 L39 50" />
      </g>

      {/* cheek fluff */}
      <path d="M12 34 C15 36 16 39 15 42" fill="none" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M52 34 C49 36 48 39 49 42" fill="none" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="1.2" strokeLinecap="round" />

      {/* visor */}
      <rect x="15" y="22" width="34" height="17" rx="8.5" fill={`url(#${uid}-visor)`} stroke="#3A4150" strokeWidth="1" />
      <path d="M18 26 C22 23.5 30 23 36 24" stroke="#FFFFFF" strokeOpacity="0.18" strokeWidth="1.2" strokeLinecap="round" fill="none" />
      {/* eyes */}
      <g filter={`url(#${uid}-glow)`}>
        <path d="M22 27.5 C24.5 26.5 27 27.5 27.5 30.5 C27.8 33 25.5 34.5 23.5 33.8 C21.3 33 20.6 29 22 27.5 Z" fill={`url(#${uid}-eye)`} />
        <path d="M42 27.5 C39.5 26.5 37 27.5 36.5 30.5 C36.2 33 38.5 34.5 40.5 33.8 C42.7 33 43.4 29 42 27.5 Z" fill={`url(#${uid}-eye)`} />
      </g>
      <circle cx="24" cy="29.3" r="1" fill="#FFFFFF" opacity="0.9" />
      <circle cx="40" cy="29.3" r="1" fill="#FFFFFF" opacity="0.9" />

      {/* muzzle */}
      <ellipse cx="32" cy="44" rx="9" ry="6.2" fill={`url(#${uid}-muzzle)`} />
      <path d="M29.4 41.6 H34.6 L32 44.2 Z" fill="#3A2E2A" />
      <path d="M32 44.2 V46 M32 46 C31 47.4 29.4 47.2 28.8 46.2 M32 46 C33 47.4 34.6 47.2 35.2 46.2" fill="none" stroke="#3A2E2A" strokeWidth="0.9" strokeLinecap="round" />

      {/* bot antenna nub */}
      <path d="M32 8 V4.5" stroke="#6B7280" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="32" cy="3.6" r="1.8" fill="#FF1E3C" />
    </LogoSvg>
  );
}

export function ExplorerLogo(props: AppLogoProps) {
  const uid = useUid();
  return (
    <LogoSvg {...props}>
      <Tile uid={uid}>
        {/* back folder plate */}
        <path d="M13 20 H26 L30 24 H51 V46 H13 Z" fill="#3A151C" stroke="#FF1E3C" strokeOpacity="0.55" strokeWidth="1" strokeLinejoin="round" />
        {/* front plate */}
        <path d="M11 28 H53 L49 47 H15 Z" fill={`url(#${uid}-metal)`} stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="0.8" strokeLinejoin="round" />
        <path d="M17 33 H40" stroke="#3A404C" strokeOpacity="0.55" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M17 38 H33" stroke="#3A404C" strokeOpacity="0.4" strokeWidth="1.4" strokeLinecap="round" />
        <circle cx="44" cy="38" r="2" fill="#FF1E3C" />
      </Tile>
    </LogoSvg>
  );
}

export function ConnectionsLogo(props: AppLogoProps) {
  const uid = useUid();
  return (
    <LogoSvg {...props}>
      <Tile uid={uid}>
        <g fill="none" stroke={`url(#${uid}-metal)`} strokeWidth="2.2" strokeLinecap="round">
          <path d="M22 24 L32 34 L42 24" />
          <path d="M32 34 V46" />
        </g>
        <path d="M22 24 L32 34 L42 24" fill="none" stroke="#FF1E3C" strokeOpacity="0.0" strokeWidth="2" />
        {/* plugs */}
        <g>
          <rect x="15" y="15" width="12" height="10" rx="2.5" fill={`url(#${uid}-metal)`} />
          <path d="M18 15 V11 M24 15 V11" stroke="#D5DAE3" strokeWidth="1.6" strokeLinecap="round" />
          <rect x="37" y="15" width="12" height="10" rx="2.5" fill={`url(#${uid}-metal)`} />
          <path d="M40 15 V11 M46 15 V11" stroke="#D5DAE3" strokeWidth="1.6" strokeLinecap="round" />
          <rect x="26" y="44" width="12" height="9" rx="2.5" fill={`url(#${uid}-red)`} />
        </g>
        <circle cx="32" cy="34" r="3.2" fill="#0B0C10" stroke="#FF1E3C" strokeWidth="1.6" />
      </Tile>
    </LogoSvg>
  );
}

export function UsageLogo(props: AppLogoProps) {
  const uid = useUid();
  return (
    <LogoSvg {...props}>
      <Tile uid={uid}>
        <path d="M16 46 A18 18 0 1 1 48 46" fill="none" stroke="#2A2F3A" strokeWidth="4" strokeLinecap="round" />
        <path d="M16 46 A18 18 0 0 1 40 20" fill="none" stroke={`url(#${uid}-red)`} strokeWidth="4" strokeLinecap="round" />
        <g>
          <rect x="23" y="36" width="4" height="9" rx="1" fill={`url(#${uid}-metal)`} />
          <rect x="30" y="31" width="4" height="14" rx="1" fill={`url(#${uid}-metal)`} />
          <rect x="37" y="27" width="4" height="18" rx="1" fill="#FF1E3C" />
        </g>
        <path d="M32 40 L41 29" stroke="#FFFFFF" strokeOpacity="0.85" strokeWidth="1.4" strokeLinecap="round" />
        <circle cx="32" cy="40" r="2" fill="#FFFFFF" />
      </Tile>
    </LogoSvg>
  );
}

export function SettingsLogo(props: AppLogoProps) {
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
          <circle r="8" fill="none" stroke="#FF1E3C" strokeWidth="1.6" strokeDasharray="30 20" transform="rotate(-40)" />
          <circle r="3.4" fill={`url(#${uid}-metal)`} />
        </g>
      </Tile>
    </LogoSvg>
  );
}

export function UsersLogo(props: AppLogoProps) {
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
        <path d="M13 48 H39" stroke="#FF1E3C" strokeWidth="2" strokeLinecap="round" />
      </Tile>
    </LogoSvg>
  );
}

export function ClusterLogo(props: AppLogoProps) {
  const uid = useUid();
  return (
    <LogoSvg {...props}>
      <Tile uid={uid}>
        {[16, 27, 38].map((y, i) => (
          <g key={y}>
            <rect x="14" y={y} width="36" height="9" rx="2" fill={i === 1 ? "#1B1F27" : "#20242D"} stroke={`url(#${uid}-metal)`} strokeOpacity="0.7" strokeWidth="0.9" />
            <path d={`M18 ${y + 4.5} H32`} stroke="#8A92A3" strokeOpacity="0.6" strokeWidth="1" />
            <circle cx="44" cy={y + 4.5} r="1.6" fill={i === 2 ? "#F5B942" : "#3DDC97"} />
            <circle cx="39" cy={y + 4.5} r="1.6" fill="#FF1E3C" opacity={i === 0 ? 1 : 0.55} />
          </g>
        ))}
      </Tile>
    </LogoSvg>
  );
}

export function LogsLogo(props: AppLogoProps) {
  const uid = useUid();
  return (
    <LogoSvg {...props}>
      <Tile uid={uid}>
        <rect x="13" y="15" width="38" height="34" rx="3" fill="#0A0B0F" stroke={`url(#${uid}-metal)`} strokeOpacity="0.6" strokeWidth="1" />
        <path d="M13 21 H51" stroke="#FFFFFF" strokeOpacity="0.12" strokeWidth="0.8" />
        <circle cx="17" cy="18" r="1.1" fill="#FF1E3C" />
        <circle cx="20.5" cy="18" r="1.1" fill="#5B6272" />
        <path d="M18 28 L22 31 L18 34" fill="none" stroke="#FF1E3C" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M25 34 H32" stroke="#FF1E3C" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M18 40 H42" stroke="#B9C0CC" strokeOpacity="0.7" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M18 44.5 H36" stroke="#B9C0CC" strokeOpacity="0.4" strokeWidth="1.6" strokeLinecap="round" />
      </Tile>
    </LogoSvg>
  );
}

export function ReleasesLogo(props: AppLogoProps) {
  const uid = useUid();
  return (
    <LogoSvg {...props}>
      <Tile uid={uid}>
        {/* isometric package */}
        <path d="M32 13 L49 21 L32 29 L15 21 Z" fill={`url(#${uid}-metal)`} />
        <path d="M15 21 L32 29 V50 L15 42 Z" fill="#6C7382" />
        <path d="M49 21 L32 29 V50 L49 42 Z" fill="#3E4450" />
        <path d="M23.5 17 L40.5 25" stroke="#FF1E3C" strokeWidth="2" />
        <path d="M32 29 V50" stroke="#FF1E3C" strokeOpacity="0.8" strokeWidth="1.2" />
        <path d="M40 44 L45 41.5" stroke="#FFFFFF" strokeOpacity="0.5" strokeWidth="1.2" />
      </Tile>
    </LogoSvg>
  );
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
