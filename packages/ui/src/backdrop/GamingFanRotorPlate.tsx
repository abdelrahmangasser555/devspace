import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { BLADE, BLADE_EDGE, BLADE_FACETS, BLADES } from "./gamingFanGeometry.js";

const VIEW = 300;
const CENTER = VIEW / 2;

/** Rasterized fan rotor: bitmap drawn once, rotation is a composited CSS transform only. */
export function GamingFanRotorPlate(props: {
  uid: string;
  cx: number;
  cy: number;
  scale: number;
  side: "left" | "right";
  reverse?: boolean;
  delay?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { uid } = props;

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.round(VIEW * dpr);
    canvas.width = px;
    canvas.height = px;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, VIEW, VIEW);

    const root = canvas.closest(".ds-backdrop");
    const styles = root ? getComputedStyle(root) : getComputedStyle(document.documentElement);
    const line = styles.getPropertyValue("--ds-scene-line").trim() || "#ff1e3c";
    const bladeA = styles.getPropertyValue("--ds-scene-blade-a").trim() || "#2a2e38";
    const bladeB = styles.getPropertyValue("--ds-scene-blade-b").trim() || "#12141a";
    const bladeEdge = styles.getPropertyValue("--ds-scene-blade-edge").trim() || "#0a0c10";
    const hubA = styles.getPropertyValue("--ds-scene-hub-a").trim() || "#2a2e38";
    const hubB = styles.getPropertyValue("--ds-scene-hub-b").trim() || "#12141a";
    const ring = styles.getPropertyValue("--ds-scene-ring").trim() || "#3a3f4c";

    ctx.save();
    ctx.translate(CENTER, CENTER);

    for (const deg of BLADES) {
      ctx.save();
      ctx.rotate((deg * Math.PI) / 180);
      const bladePath = new Path2D(BLADE);
      const grad = ctx.createLinearGradient(-10, -90, 12, 0);
      grad.addColorStop(0, bladeA);
      grad.addColorStop(0.55, "#1A1D25");
      grad.addColorStop(1, bladeB);
      ctx.fillStyle = grad;
      ctx.strokeStyle = bladeEdge;
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 0.9;
      ctx.fill(bladePath);
      ctx.stroke(bladePath);

      ctx.strokeStyle = "rgba(255,255,255,0.12)";
      ctx.globalAlpha = 1;
      ctx.lineWidth = 0.6;
      for (const d of BLADE_FACETS) {
        ctx.stroke(new Path2D(d));
      }
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.fill(new Path2D("M -8 -64 L -3 -66 L -2 -58 L -7 -56 Z"));
      ctx.strokeStyle = "rgba(255,255,255,0.42)";
      ctx.lineWidth = 1.1;
      ctx.stroke(new Path2D(BLADE_EDGE));
      ctx.strokeStyle = line;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 0.9;
      ctx.stroke(new Path2D("M 7 -62 L 10 -52 L 7 -42"));
      ctx.restore();
    }

    ctx.strokeStyle = "rgba(255,255,255,0.025)";
    ctx.lineWidth = 40;
    ctx.beginPath();
    ctx.arc(0, 0, 92, 0, Math.PI * 2);
    ctx.stroke();

    const hubGrad = ctx.createRadialGradient(-4, -8, 4, 0, 0, 27);
    hubGrad.addColorStop(0, hubA);
    hubGrad.addColorStop(0.6, "#1B1E26");
    hubGrad.addColorStop(1, hubB);
    ctx.fillStyle = hubGrad;
    ctx.strokeStyle = ring;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 0.8;
    ctx.fill(new Path2D("M -11 -27 H 11 L 27 -11 V 11 L 11 27 H -11 L -27 11 V -11 Z"));
    ctx.stroke(new Path2D("M -11 -27 H 11 L 27 -11 V 11 L 11 27 H -11 L -27 11 V -11 Z"));
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.stroke(new Path2D("M -8 -21 H 8 L 21 -8 V 8 L 8 21 H -8 L -21 8 V -8 Z"));
    ctx.setLineDash([14, 6]);
    ctx.strokeStyle = line;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, 15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = hubB;
    ctx.globalAlpha = 0.6;
    ctx.fill(new Path2D("M -3 -6 H 3 L 6 -3 V 3 L 3 6 H -3 L -6 3 V -3 Z"));
    ctx.strokeStyle = ring;
    ctx.stroke(new Path2D("M -3 -6 H 3 L 6 -3 V 3 L 3 6 H -3 L -6 3 V -3 Z"));
    ctx.strokeStyle = line;
    ctx.globalAlpha = 0.12;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(0, 0, 112, 0, Math.PI * 2);
    ctx.stroke();
  }, [uid]);

  useLayoutEffect(() => {
    paint();
  }, [paint]);

  useEffect(() => {
    const obs = new MutationObserver(() => paint());
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, [paint]);

  const widthPct = ((props.scale * 270) / 1600) * 100;
  const leftPct = (props.cx / 1600) * 100;
  const topPct = (props.cy / 1000) * 100;

  return (
    <div
      className={`ds-fan-rotor-plate ${props.side === "left" ? "ds-fan-left" : "ds-fan-right"}`}
      style={{
        left: `${leftPct}%`,
        top: `${topPct}%`,
        width: `${widthPct}%`,
      }}
      aria-hidden="true"
    >
      <canvas
        ref={canvasRef}
        className={props.reverse ? "ds-fan-rotor ds-fan-rotor-rev ds-fan-rotor-bitmap" : "ds-fan-rotor ds-fan-rotor-bitmap"}
        style={props.delay ? { animationDelay: props.delay } : undefined}
        width={VIEW}
        height={VIEW}
      />
    </div>
  );
}