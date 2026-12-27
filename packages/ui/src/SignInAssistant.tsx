import { useEffect, useMemo, useState } from "react";
import { Blobatar } from "@blobatar/react";
import { useGaze } from "@blobatar/react/gaze";
import type { BlobatarOptions } from "blobatar";
import { idle, mad, thinking } from "blobatar/expression";

const DEVSIST_SEED = "devsist@devspace";
const ANGRY_MS = 2200;
const CALM_MS = 5200;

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

function gamingTraits(angry: boolean): BlobatarOptions["traits"] {
  return angry
    ? { "eye.ratio": 0.06, "eye.gap": 0.18, shape: 0.88 }
    : { "eye.ratio": 0.42, "eye.gap": 0.48, shape: 0.88 };
}

export function SignInAssistant(props: { accentColor: string; busy?: boolean; size?: number }) {
  const [angry, setAngry] = useState(false);
  const hue = useMemo(() => hexToHue(props.accentColor) ?? 352, [props.accentColor]);
  const gaze = useGaze({ travel: 3.6, lookAt: "pointer" });

  useEffect(() => {
    if (props.busy) {
      setAngry(false);
      return;
    }
    let timeout: ReturnType<typeof setTimeout>;
    const schedule = (nextAngry: boolean, delay: number) => {
      timeout = setTimeout(() => {
        setAngry(nextAngry);
        schedule(!nextAngry, nextAngry ? CALM_MS : ANGRY_MS);
      }, delay);
    };
    schedule(true, CALM_MS);
    return () => clearTimeout(timeout);
  }, [props.busy]);

  const size = props.size ?? 220;
  const expression = props.busy ? thinking : angry ? mad : idle;
  const palette = useMemo(
    () => ({
      head: props.accentColor,
      bg: props.accentColor,
    }),
    [props.accentColor],
  );

  return (
    <div className="ds-signin-blob is-gaming">
      <Blobatar
        key={`${props.busy ? "busy" : angry ? "mad" : "idle"}`}
        ref={gaze.ref}
        name={DEVSIST_SEED}
        size={size}
        animate="always"
        expression={expression}
        traits={gamingTraits(angry)}
        hue={hue}
        tone={0.22}
        palette={palette}
        contrast={false}
        title="Devsist"
        className="ds-signin-blobatar"
        role="img"
        aria-label="Devsist assistant"
      />
    </div>
  );
}