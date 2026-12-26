/**
 * Declarative accent sub-palettes. A theme may declare `accents`; the user's
 * `accentId` preference (or the theme default) re-tints the accent tokens:
 * --ds-accent*, --ds-scene-line*, chart glow, dock ticks, power bars, icons.
 */
export type AccentDefinition = {
  id: string;
  name: string;
  color: string;
  hot: string;
  deep: string;
  rgb: [number, number, number];
};

export const GAMING_ACCENTS: AccentDefinition[] = [
  { id: "crimson", name: "ROG Crimson", color: "#FF1E3C", hot: "#FF4D63", deep: "#8F0F22", rgb: [255, 30, 60] },
  { id: "cyan", name: "Volt Cyan", color: "#00E5FF", hot: "#5CF0FF", deep: "#007A8F", rgb: [0, 229, 255] },
  { id: "lime", name: "Toxic Acid", color: "#9EFF00", hot: "#BFFF5C", deep: "#4F8000", rgb: [158, 255, 0] },
  { id: "amber", name: "Solar Amber", color: "#FF9F0A", hot: "#FFBE5C", deep: "#8F5600", rgb: [255, 159, 10] },
  { id: "violet", name: "Ultraviolet", color: "#B36BFF", hot: "#CB9CFF", deep: "#5E2A99", rgb: [179, 107, 255] },
];

export function accentVariables(accent: AccentDefinition): Record<string, string> {
  const [r, g, b] = accent.rgb;
  const rgba = (a: number) => `rgba(${r}, ${g}, ${b}, ${a})`;
  return {
    "--ds-accent": accent.color,
    "--ds-accent-hot": accent.hot,
    "--ds-accent-deep": accent.deep,
    "--ds-accent-soft": rgba(0.14),
    "--ds-accent-line": rgba(0.55),
    "--ds-accent-glow": rgba(0.35),
    "--ds-accent-rgb": `${r}, ${g}, ${b}`,
    "--ds-danger": accent.color,
    "--ds-chart-1": accent.color,
    "--ds-scene-line": accent.color,
    "--ds-scene-line-soft": rgba(0.28),
  };
}

export function findAccent(accents: AccentDefinition[] | undefined, id: string | null | undefined): AccentDefinition | null {
  if (!accents || accents.length === 0) return null;
  return accents.find((accent) => accent.id === id) ?? accents[0] ?? null;
}
