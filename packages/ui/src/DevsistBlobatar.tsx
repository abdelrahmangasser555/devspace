import { useMemo, useState, type CSSProperties } from "react";
import { Blobatar } from "@blobatar/react";
import { useGaze } from "@blobatar/react/gaze";
import type { Animate } from "blobatar";
import type { BlobatarOptions } from "blobatar";
import { idle, mad, thinking } from "blobatar/expression";

export const DEVSIST_BLOBATAR_SEED = "devsist@devspace";

/** Hex / triangle band only — sharp silhouettes for the gaming shell. */
const DEVSIST_SHAPE_TRAITS: BlobatarOptions["traits"] = {
  shape: [0.952, 0.968, 0.982],
};

function hexToHue(hex: string): number | undefined {
  const raw = hex.trim();
  const m = raw.match(/^#?([0-9a-f]{6})$/i);
  if (!m) return undefined;
  const n = m[1]!;
  const r = parseInt(n.slice(0, 2), 16) / 255;
  const g = parseInt(n.slice(2, 4), 16) / 255;
  const b = parseInt(n.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === min) return 0;
  const d = max - min;
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return Math.round(h);
}

function eyeTraits(angry: boolean): BlobatarOptions["traits"] {
  return angry
    ? { ...DEVSIST_SHAPE_TRAITS, "eye.ratio": 0.06, "eye.gap": 0.18 }
    : { ...DEVSIST_SHAPE_TRAITS, "eye.ratio": 0.4, "eye.gap": 0.46 };
}

export type DevsistBlobatarProps = {
  size?: number;
  accentColor: string;
  busy?: boolean;
  /** Pointer gaze (sign-in hero). */
  gaze?: boolean;
  /** Switch to mad expression while hovered. */
  hoverAngry?: boolean;
  animate?: Animate;
  className?: string;
  style?: CSSProperties;
  title?: string;
  /** Lower fill opacity so backdrop art shows through (sign-in hero). */
  translucent?: boolean;
};

export function DevsistBlobatar(props: DevsistBlobatarProps) {
  const [hovered, setHovered] = useState(false);
  const angry = Boolean(props.hoverAngry && hovered && !props.busy);
  const hue = useMemo(() => hexToHue(props.accentColor) ?? 352, [props.accentColor]);
  const gaze = useGaze(props.gaze ? { travel: 3.6, lookAt: "pointer" } : { travel: 0, lookAt: "rest" });

  const size = props.size ?? 48;
  const expression = props.busy ? thinking : angry ? mad : idle;
  // Desktop icons stay still at idle and animate on hover or when busy, avoiding 16 continuous idle SVG animations
  const isIdleIcon = !props.animate && !props.busy && !hovered && size <= 48;
  const animate: Animate = props.animate ?? (isIdleIcon ? "hover" : "always");

  const palette = useMemo(
    () => ({
      head: props.accentColor,
      bg: "transparent",
    }),
    [props.accentColor],
  );

  const label = props.title ?? "Devsist";

  const wrapClass = [
    "ds-devsist-blob-wrap",
    props.translucent ? "is-translucent" : "",
    props.className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <span
      className={wrapClass}
      data-idle={isIdleIcon ? "true" : "false"}
      style={props.style}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      <Blobatar
        ref={gaze.ref}
        name={DEVSIST_BLOBATAR_SEED}
        size={size}
        animate={animate}
        expression={expression}
        traits={eyeTraits(angry)}
        hue={hue}
        tone={0.22}
        palette={palette}
        contrast={false}
        title={label}
        className="ds-devsist-blobatar"
        role="img"
        aria-label={label}
      />
    </span>
  );
}