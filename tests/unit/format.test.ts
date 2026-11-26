import { describe, expect, it } from "vitest";
import {
  MINUS_SIGN,
  TIMES_SIGN,
  formatAsOf,
  formatBasisPoints,
  formatCount,
  formatCurrency,
  formatIndicatorValue,
  formatPercent,
  formatRatio,
  formatScore,
  formatScorePoints,
  getRiskDirectionSemantics,
  spellOutUnit,
} from "@/lib/format";

describe("shared number and text formatter (SPEC.md 2.16)", () => {
  it("formats basis points with thousands separators and zero decimals", () => {
    expect(formatBasisPoints(1405)).toBe("1,405 bps");
    expect(formatBasisPoints(1405.4)).toBe("1,405 bps");
    expect(formatBasisPoints(-25, { signed: true })).toBe(`${MINUS_SIGN}25 bps`);
    expect(formatBasisPoints(34, { signed: true })).toBe("+34 bps");
    expect(formatBasisPoints(null)).toBe("N/A");
  });

  it("formats percentages with true minus sign and no spaces", () => {
    expect(formatPercent(-0.53)).toBe(`${MINUS_SIGN}0.53%`);
    expect(formatPercent(-0.53, { decimals: 1 })).toBe(`${MINUS_SIGN}0.5%`);
    expect(formatPercent(5.43, { signed: true })).toBe("+5.43%");
    expect(formatPercent(-0.001, { decimals: 2 })).toBe("0.00%");
    expect(formatPercent(37.24, { decimals: 1 })).toBe("37.2%");
  });

  it("formats ratios with one decimal and typographic multiplication sign", () => {
    expect(formatRatio(45.84)).toBe(`45.8${TIMES_SIGN}`);
    expect(formatRatio(1.3)).toBe(`1.3${TIMES_SIGN}`);
    expect(formatIndicatorValue(22.8, "x")).toBe(`22.8${TIMES_SIGN}`);
  });

  it("formats score contributions with 2 decimals and spells out points", () => {
    expect(formatScorePoints(0.9)).toBe("0.90 points");
    expect(formatScorePoints(0.36, { signed: true })).toBe("+0.36 points");
    expect(formatScorePoints(-0.12, { signed: true })).toBe(`${MINUS_SIGN}0.12 points`);
    expect(formatScore(6.691)).toBe("6.69");
  });

  it("formats currency with true minus before the dollar sign", () => {
    expect(formatCurrency(40000)).toBe("$40,000");
    expect(formatCurrency(-1500)).toBe(`${MINUS_SIGN}$1,500`);
    expect(formatCurrency(285.25, { decimals: 2, signed: true })).toBe("+$285.25");
  });

  it("spells out abbreviated units and counts without jargon", () => {
    expect(spellOutUnit("pts")).toBe("points");
    expect(spellOutUnit("obs")).toBe("observations");
    expect(spellOutUnit("eps")).toBe("episodes");
    expect(spellOutUnit("wt")).toBe("weight");
    expect(formatCount(66, "episode")).toBe("66 episodes");
    expect(formatCount(1, "episode")).toBe("1 episode");
    expect(formatCount(502, "observation")).toBe("502 observations");
  });

  it("formats HKT timestamps and YYYY-MM-DD dates consistently", () => {
    expect(formatAsOf("2026-11-25")).toBe("Nov 25, 2026");
    const hkt = formatAsOf("2026-11-26T13:21:00.000Z", "Asia/Hong_Kong");
    expect(hkt).toContain("HKT");
    expect(hkt).toContain("21:21");
  });

  it("pairs risk arrows strictly with risk direction text", () => {
    expect(getRiskDirectionSemantics(0.24)).toEqual({
      direction: "higher",
      arrowSymbol: "↑",
      label: "higher risk",
    });
    expect(getRiskDirectionSemantics(-0.18)).toEqual({
      direction: "lower",
      arrowSymbol: "↓",
      label: "lower risk",
    });
    expect(getRiskDirectionSemantics(0)).toEqual({
      direction: "flat",
      arrowSymbol: "→",
      label: "unchanged",
    });
  });
});
