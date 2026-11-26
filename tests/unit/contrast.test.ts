import { describe, expect, it } from "vitest";
import { DESIGN_TOKENS, computeContrastRatio } from "@/lib/design/tokens";

describe("Design System v2 WCAG contrast thresholds (SPEC.md 2.16)", () => {
  for (const mode of ["light", "dark"] as const) {
    const tokens = DESIGN_TOKENS[mode];
    const backgrounds = [
      { name: "canvas", hex: tokens.bgCanvas },
      { name: "surface", hex: tokens.bgSurface },
      { name: "muted", hex: tokens.bgMuted },
    ];

    it(`${mode} theme primary text achieves >= 7:1 contrast across all surfaces`, () => {
      for (const bg of backgrounds) {
        const ratio = computeContrastRatio(tokens.fgPrimary, bg.hex);
        expect(
          ratio,
          `${mode} primary text (${tokens.fgPrimary}) on ${bg.name} (${bg.hex}) = ${ratio.toFixed(2)}:1`
        ).toBeGreaterThanOrEqual(7.0);
      }
    });

    it(`${mode} theme secondary muted text achieves >= 4.5:1 contrast across all surfaces`, () => {
      for (const bg of backgrounds) {
        const ratio = computeContrastRatio(tokens.fgMuted, bg.hex);
        expect(
          ratio,
          `${mode} muted text (${tokens.fgMuted}) on ${bg.name} (${bg.hex}) = ${ratio.toFixed(2)}:1`
        ).toBeGreaterThanOrEqual(4.5);
      }
    });

    it(`${mode} theme status and chart legend colors achieve >= 4.5:1 contrast on surface and muted backgrounds`, () => {
      for (const [label, colorHex] of Object.entries(tokens.semanticText)) {
        for (const bg of backgrounds.filter((b) => b.name !== "canvas")) {
          const ratio = computeContrastRatio(colorHex, bg.hex);
          expect(
            ratio,
            `${mode} ${label} (${colorHex}) on ${bg.name} (${bg.hex}) = ${ratio.toFixed(2)}:1`
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  }
});
