import { useMemo } from "react";
import { Blobatar } from "@blobatar/react";
import { useGaze } from "@blobatar/react/gaze";
import type { BlobatarOptions } from "blobatar";
import { mad, shy, smug, thinking } from "blobatar/expression";

const DEVSIST_SEED = "devsist@devspace";

type AssistantPreset = {
  expression: NonNullable<BlobatarOptions["expression"]>;
  traits?: BlobatarOptions["traits"];
  hue?: number;
  tone?: number;
  pointerGaze: boolean;
  travel: number;
};

function presetForTheme(themeId: string): AssistantPreset {
  switch (themeId) {
    case "sketchbook":
      return {
        expression: shy,
        traits: { "eye.ratio": 0.52, "eye.gap": 0.55 },
        hue: 22,
        tone: 0.42,
        pointerGaze: true,
        travel: 2.4,
      };
    case "studio":
      return {
        expression: smug,
        traits: { "eye.ratio": 0.38, "eye.gap": 0.48 },
        hue: 248,
        tone: 0.55,
        pointerGaze: true,
        travel: 2.8,
      };
    case "gaming":
    default:
      return {
        expression: mad,
        traits: { "eye.ratio": 0.08, "eye.gap": 0.22, shape: 0.88 },
        hue: 352,
        tone: 0.18,
        pointerGaze: true,
        travel: 3.6,
      };
  }
}

export function SignInAssistant(props: { themeId: string; busy?: boolean; size?: number }) {
  const preset = useMemo(() => presetForTheme(props.themeId), [props.themeId]);
  const gaze = useGaze(
    preset.pointerGaze
      ? { travel: preset.travel, lookAt: "pointer" }
      : { travel: 0, lookAt: "rest" },
  );

  const size = props.size ?? (props.themeId === "gaming" ? 220 : 200);
  const expression = props.busy ? thinking : preset.expression;

  return (
    <div className={`ds-signin-blob ${props.themeId === "gaming" ? "is-gaming" : ""}`}>
      <Blobatar
        key={`${props.themeId}-${props.busy ? "busy" : "idle"}`}
        ref={gaze.ref}
        name={DEVSIST_SEED}
        size={size}
        animate="always"
        expression={expression}
        traits={preset.traits}
        hue={preset.hue}
        tone={preset.tone}
        title="Devsist"
        className="ds-signin-blobatar"
        role="img"
        aria-label="Devsist assistant"
      />
    </div>
  );
}