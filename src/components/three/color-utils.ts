import type { ColorLegendSpec } from "@/lib/three/types";

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}

export function lerpRgb(
  c1: [number, number, number],
  c2: [number, number, number],
  t: number
): [number, number, number] {
  const f = Math.max(0, Math.min(1, t));
  return [lerp(c1[0], c2[0], f), lerp(c1[1], c2[1], f), lerp(c1[2], c2[2], f)];
}

/**
 * Map normalized scalar t in [0, 1] into normalized linear RGB [0..1] for Three.js vertices and CSS colors.
 */
export function samplePaletteRgb(
  palette: ColorLegendSpec["palette"],
  tRaw: number,
  masked = false
): [number, number, number] {
  if (masked) {
    return [0.35, 0.39, 0.45];
  }
  const t = Math.max(0, Math.min(1, tRaw));
  if (palette === "risk") {
    return t < 0.45
      ? lerpRgb([0.08, 0.65, 0.45], [0.95, 0.68, 0.12], t / 0.45)
      : lerpRgb([0.95, 0.68, 0.12], [0.9, 0.18, 0.22], (t - 0.45) / 0.55);
  }
  if (palette === "iv") {
    return t < 0.5
      ? lerpRgb([0.06, 0.55, 0.85], [0.42, 0.36, 0.92], t / 0.5)
      : lerpRgb([0.42, 0.36, 0.92], [0.96, 0.46, 0.18], (t - 0.5) / 0.5);
  }
  if (palette === "yield") {
    return t < 0.5
      ? lerpRgb([0.12, 0.52, 0.78], [0.18, 0.72, 0.62], t / 0.5)
      : lerpRgb([0.18, 0.72, 0.62], [0.95, 0.62, 0.16], (t - 0.5) / 0.5);
  }
  if (palette === "pnl") {
    return t < 0.5
      ? lerpRgb([0.88, 0.22, 0.24], [0.88, 0.89, 0.92], t / 0.5)
      : lerpRgb([0.88, 0.89, 0.92], [0.1, 0.72, 0.44], (t - 0.5) / 0.5);
  }
  if (palette === "year") {
    return t < 0.5
      ? lerpRgb([0.15, 0.58, 0.82], [0.55, 0.44, 0.92], t / 0.5)
      : lerpRgb([0.55, 0.44, 0.92], [0.98, 0.68, 0.2], (t - 0.5) / 0.5);
  }
  // diverging
  return t < 0.5
    ? lerpRgb([0.2, 0.48, 0.86], [0.68, 0.74, 0.82], t / 0.5)
    : lerpRgb([0.68, 0.74, 0.82], [0.9, 0.26, 0.24], (t - 0.5) / 0.5);
}

export function rgbToCss(rgb: [number, number, number], alpha = 1): string {
  const r = Math.round(rgb[0] * 255);
  const g = Math.round(rgb[1] * 255);
  const b = Math.round(rgb[2] * 255);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
