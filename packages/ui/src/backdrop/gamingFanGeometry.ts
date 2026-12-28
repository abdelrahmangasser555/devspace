export const BLADE =
  "M -6 -22 L -12 -36 L -10 -44 L -17 -52 L -15 -60 L -24 -70 L -22 -78 L -31 -86 L -26 -93 L -14 -96 L -4 -92 L 4 -84 L 8 -72 L 7 -62 L 10 -52 L 7 -42 L 8 -32 L 5 -22 Z";
export const BLADE_FACETS = ["M -12 -36 L -2 -40 L 8 -32", "M -17 -52 L -3 -56 L 10 -52", "M -24 -70 L -8 -74 L 8 -72", "M -31 -86 L -16 -88 L 4 -84"];
export const BLADE_EDGE = "M -26 -93 L -14 -96 L -4 -92 L 4 -84 L 8 -72";
export const BLADES = Array.from({ length: 11 }, (_, i) => i * (360 / 11));

export function polar(r: number, deg: number): [number, number] {
  const a = ((deg - 90) * Math.PI) / 180;
  return [Math.round(Math.cos(a) * r * 100) / 100, Math.round(Math.sin(a) * r * 100) / 100];
}

/** Notched industrial ring for the static fan shroud. */
export function notchedRing(teeth: number, rOuter: number, rInner: number): string {
  const pts: string[] = [];
  const step = 360 / teeth;
  for (let i = 0; i < teeth; i++) {
    const base = i * step;
    const seq: Array<[number, number]> = [
      [rInner, base + step * 0.08],
      [rOuter, base + step * 0.2],
      [rOuter, base + step * 0.46],
      [rInner, base + step * 0.58],
      [rInner - 3, base + step * 0.72],
      [rInner, base + step * 0.86],
    ];
    for (const [r, deg] of seq) {
      const [x, y] = polar(r, deg);
      pts.push(`${x} ${y}`);
    }
  }
  return `M ${pts.join(" L ")} Z`;
}

export const SHROUD = notchedRing(16, 132, 121);
export const SHROUD_INNER = notchedRing(16, 124, 116);