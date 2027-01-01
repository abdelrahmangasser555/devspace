import type { ReactNode } from "react";

type VendorMeta = {
  bg: string;
  fg: string;
  glyph: (size: number) => ReactNode;
};

function letterGlyph(text: string) {
  return (size: number) => (
    <text
      x="16"
      y="20.5"
      textAnchor="middle"
      fill="currentColor"
      fontSize={text.length > 2 ? 9.5 : text.length === 2 ? 11.5 : 14}
      fontWeight="700"
      fontFamily="system-ui, -apple-system, sans-serif"
      style={{ letterSpacing: "-0.03em" }}
    >
      {text}
    </text>
  );
}

const VENDORS: Record<string, VendorMeta> = {
  canva: {
    bg: "#00C4CC",
    fg: "#071E22",
    glyph: () => (
      <path
        d="M21.8 19.6a6.4 6.4 0 1 1-.3-7.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.1"
        strokeLinecap="round"
      />
    ),
  },
  github: {
    bg: "#24292F",
    fg: "#FFFFFF",
    glyph: () => (
      <path
        d="M16 7.5a8.5 8.5 0 0 0-2.7 16.6c.4.1.6-.2.6-.4v-1.6c-2.4.5-2.9-1-2.9-1-.4-1-.9-1.2-.9-1.2-.8-.5.1-.5.1-.5.8.1 1.3.9 1.3.9.8 1.3 2 .9 2.5.7.1-.6.3-.9.5-1.1-1.9-.2-3.9-1-3.9-4.3 0-.9.3-1.7.9-2.3-.1-.2-.4-1.1.1-2.3 0 0 .7-.2 2.3.9a8 8 0 0 1 4.2 0c1.6-1.1 2.3-.9 2.3-.9.5 1.2.2 2.1.1 2.3.6.6.9 1.4.9 2.3 0 3.3-2 4.1-3.9 4.3.3.3.6.8.6 1.6v2.3c0 .2.2.5.6.4A8.5 8.5 0 0 0 16 7.5Z"
        fill="currentColor"
      />
    ),
  },
  gitlab: {
    bg: "#FC6D26",
    fg: "#1B120C",
    glyph: () => (
      <path d="M16 24.5 9.2 19.6l2-6.2 1.8 5.2h6l1.8-5.2 2 6.2L16 24.5Z" fill="currentColor" />
    ),
  },
  aws: {
    bg: "#FF9900",
    fg: "#161B22",
    glyph: () => (
      <>
        <path d="M9.5 18.5c3.8 2.6 9.2 2.6 13 0" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
        <path d="M20.5 17.6 23 18.4l-.9 2.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <text x="16" y="15.2" textAnchor="middle" fill="currentColor" fontSize="9.5" fontWeight="800" fontFamily="system-ui, sans-serif">AWS</text>
      </>
    ),
  },
  "google-drive": {
    bg: "#1A73E8",
    fg: "#FFFFFF",
    glyph: () => (
      <path d="M13 9h6l5.5 9.5L21.5 23h-11l-3-4.5L13 9Z" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
    ),
  },
  "google-docs": {
    bg: "#4285F4",
    fg: "#FFFFFF",
    glyph: () => (
      <>
        <rect x="10" y="8" width="12" height="16" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M13 13h6M13 16.5h6M13 20h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </>
    ),
  },
  "google-sheets": {
    bg: "#0F9D58",
    fg: "#FFFFFF",
    glyph: () => (
      <>
        <rect x="9.5" y="8.5" width="13" height="15" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M9.5 14h13M9.5 18.5h13M15.5 14v9.5" stroke="currentColor" strokeWidth="1.7" />
      </>
    ),
  },
  "google-calendar": {
    bg: "#1A73E8",
    fg: "#FFFFFF",
    glyph: () => (
      <>
        <rect x="9" y="10" width="14" height="13" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M12.5 8v3M19.5 8v3M9 14h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </>
    ),
  },
  gmail: {
    bg: "#EA4335",
    fg: "#FFFFFF",
    glyph: () => (
      <>
        <rect x="8.5" y="10.5" width="15" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="m9.5 12 6.5 4.8L22.5 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
  },
  slack: {
    bg: "#4A154B",
    fg: "#FFFFFF",
    glyph: () => (
      <path d="M13 9v14M19 9v14M9 13h14M9 19h14" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
    ),
  },
  notion: {
    bg: "#191919",
    fg: "#FFFFFF",
    glyph: letterGlyph("N"),
  },
  linear: {
    bg: "#5E6AD2",
    fg: "#FFFFFF",
    glyph: () => (
      <path d="M10 19.5 12.5 22M9 15.5 16.5 23M11 11.5 20.5 21M15 9.5 22.5 17" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
    ),
  },
  atlassian: {
    bg: "#0052CC",
    fg: "#FFFFFF",
    glyph: () => (
      <path d="M13.5 15.5c-.4-.6-1.2-.5-1.4.2L9 23h5.4c.5 0 .9-.3 1.1-.8 1-2.2.4-4.7-2-6.7Zm3-7c-1.5 2.4-1.6 5.5-.2 8.2L19.4 23H23l-5.1-14.3c-.3-.7-1.1-.8-1.4-.2Z" fill="currentColor" />
    ),
  },
  figma: {
    bg: "#1E1E1E",
    fg: "#A259FF",
    glyph: () => (
      <>
        <circle cx="13.5" cy="11" r="2.7" fill="#F24E1E" />
        <circle cx="18.5" cy="11" r="2.7" fill="#FF7262" />
        <circle cx="13.5" cy="16" r="2.7" fill="#A259FF" />
        <circle cx="18.5" cy="16" r="2.7" fill="#1ABCFE" />
        <circle cx="13.5" cy="21" r="2.7" fill="#0ACF83" />
      </>
    ),
  },
  stripe: { bg: "#635BFF", fg: "#FFFFFF", glyph: letterGlyph("S") },
  vercel: {
    bg: "#111111",
    fg: "#FFFFFF",
    glyph: () => <path d="M16 9.5 23 22H9l7-12.5Z" fill="currentColor" />,
  },
  supabase: {
    bg: "#3ECF8E",
    fg: "#0B2418",
    glyph: () => <path d="M17.5 8.5 10.5 17h5.5l-1.5 6.5L21.5 15H16l1.5-6.5Z" fill="currentColor" />,
  },
  neon: { bg: "#00E599", fg: "#062319", glyph: letterGlyph("Ne") },
  mongodb: { bg: "#00ED64", fg: "#062413", glyph: letterGlyph("M") },
  firebase: { bg: "#FFCA28", fg: "#2B1B00", glyph: letterGlyph("Fb") },
  sentry: { bg: "#362D59", fg: "#FFFFFF", glyph: letterGlyph("Se") },
  cloudflare: { bg: "#F38020", fg: "#1C1004", glyph: letterGlyph("CF") },
  airtable: { bg: "#18BFFF", fg: "#06212C", glyph: letterGlyph("At") },
  hubspot: { bg: "#FF7A59", fg: "#240D07", glyph: letterGlyph("Hs") },
  zapier: { bg: "#FF4F00", fg: "#FFFFFF", glyph: letterGlyph("Z") },
  postgres: { bg: "#336791", fg: "#FFFFFF", glyph: letterGlyph("PG") },
  filesystem: {
    bg: "#3B4252",
    fg: "#ECEFF4",
    glyph: () => (
      <path d="M9 11.5h5l1.6 2H23v9H9v-11Z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    ),
  },
  fetch: {
    bg: "#2563EB",
    fg: "#FFFFFF",
    glyph: () => (
      <>
        <circle cx="16" cy="16" r="7" fill="none" stroke="currentColor" strokeWidth="1.9" />
        <path d="M9 16h14M16 9c2.2 2 2.2 12 0 14M16 9c-2.2 2-2.2 12 0 14" fill="none" stroke="currentColor" strokeWidth="1.6" />
      </>
    ),
  },
  memory: { bg: "#7C3AED", fg: "#FFFFFF", glyph: letterGlyph("Me") },
  playwright: { bg: "#2EAD33", fg: "#072009", glyph: letterGlyph("PW") },
  brave: { bg: "#FB542B", fg: "#FFFFFF", glyph: letterGlyph("Br") },
  exa: { bg: "#1F2937", fg: "#60A5FA", glyph: letterGlyph("Ex") },
  context7: { bg: "#0EA5E9", fg: "#041F2D", glyph: letterGlyph("C7") },
  hostinger: { bg: "#673DE6", fg: "#FFFFFF", glyph: letterGlyph("H") },
};

const FALLBACK_PALETTES: Array<[string, string]> = [
  ["#2563EB", "#FFFFFF"],
  ["#0D9488", "#FFFFFF"],
  ["#7C3AED", "#FFFFFF"],
  ["#D97706", "#1F1302"],
  ["#E11D48", "#FFFFFF"],
  ["#059669", "#FFFFFF"],
];

function hashKey(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function VendorIcon({
  icon,
  name,
  size = 36,
}: {
  icon?: string | null;
  name: string;
  size?: number;
}) {
  const key = (icon ?? name).toLowerCase().trim();
  const known = VENDORS[key];
  const [fallbackBg, fallbackFg] = FALLBACK_PALETTES[hashKey(key) % FALLBACK_PALETTES.length]!;
  const bg = known?.bg ?? fallbackBg;
  const fg = known?.fg ?? fallbackFg;
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("") || "M";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      className="ds-mkt-vendor-icon"
      style={{ color: fg, flexShrink: 0 }}
    >
      <rect x="0" y="0" width="32" height="32" rx="8" fill={bg} />
      {known ? known.glyph(size) : letterGlyph(initials)(size)}
    </svg>
  );
}
