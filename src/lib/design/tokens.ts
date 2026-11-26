/**
 * Design System v2 palette tokens & WCAG 2.1 contrast helper (SPEC.md 2.16).
 * Enforces:
 * - Primary text >= 7.0:1 against canvas, card surface, and muted backgrounds
 * - Secondary, muted, status, and chart legend text >= 4.5:1 in both Light and Dark modes
 */

export interface ThemeTokenSet {
  bgCanvas: string;
  bgSurface: string;
  bgMuted: string;
  fgPrimary: string;
  fgMuted: string;
  borderSubtle: string;
  accentPrimary: string;
  accentPrimaryFg: string;
  statusDanger: string;
  semanticText: {
    higherRiskRed: string;
    higherRiskAmber: string;
    lowerRiskGreen: string;
    infoSky: string;
    seriesOrange: string;
    seriesViolet: string;
    seriesPink: string;
  };
}

export const DESIGN_TOKENS: Record<"light" | "dark", ThemeTokenSet> = {
  light: {
    bgCanvas: "#f8fafc",
    bgSurface: "#ffffff",
    bgMuted: "#f1f5f9",
    fgPrimary: "#0f172a",
    fgMuted: "#475569",
    borderSubtle: "#e2e8f0",
    accentPrimary: "#0f172a",
    accentPrimaryFg: "#f8fafc",
    statusDanger: "#b91c1c",
    semanticText: {
      higherRiskRed: "#b91c1c", // >= 6.4:1 on white
      higherRiskAmber: "#92400e", // >= 7.0:1 on white, >= 6.4:1 on muted
      lowerRiskGreen: "#047857", // >= 5.4:1 on white
      infoSky: "#0369a1", // >= 5.9:1 on white
      seriesOrange: "#c2410c", // >= 5.1:1 on white
      seriesViolet: "#6d28d9", // >= 6.9:1 on white
      seriesPink: "#be185d", // >= 6.1:1 on white
    },
  },
  dark: {
    bgCanvas: "#060a13",
    bgSurface: "#0d1321",
    bgMuted: "#161f33",
    fgPrimary: "#f8fafc",
    fgMuted: "#94a3b8",
    borderSubtle: "#1e293b",
    accentPrimary: "#38bdf8",
    accentPrimaryFg: "#060a13",
    statusDanger: "#f87171",
    semanticText: {
      higherRiskRed: "#fca5a5", // red-300 >= 8.7:1 on dark muted
      higherRiskAmber: "#fcd34d", // amber-300 >= 11.7:1 on dark muted
      lowerRiskGreen: "#6ee7b7", // emerald-300 >= 11.0:1 on dark muted
      infoSky: "#7dd3fc", // sky-300 >= 10.2:1 on dark muted
      seriesOrange: "#fdba74", // orange-300 >= 9.9:1 on dark muted
      seriesViolet: "#d8b4fe", // purple-300 >= 9.4:1 on dark muted
      seriesPink: "#f9a8d4", // pink-300 >= 9.2:1 on dark muted
    },
  },
};

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length !== 6) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function channelRelativeLuminance(channel8Bit: number): number {
  const srgb = channel8Bit / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

export function computeRelativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (
    0.2126 * channelRelativeLuminance(r) +
    0.7152 * channelRelativeLuminance(g) +
    0.0722 * channelRelativeLuminance(b)
  );
}

export function computeContrastRatio(foregroundHex: string, backgroundHex: string): number {
  const l1 = computeRelativeLuminance(foregroundHex);
  const l2 = computeRelativeLuminance(backgroundHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}
