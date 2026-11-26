import type { ManualOptionLeg } from "@/lib/options/payoff";

export function buildDefaultPayoffSurfacePreset(spotPrice: number): {
  label: string;
  symbol: string;
  spotPrice: number;
  underlyingShares: number;
  legs: ManualOptionLeg[];
} {
  const s = Math.round(Math.max(50, spotPrice));
  return {
    label: "SPY Bull Call Debit Spread",
    symbol: "SPY",
    spotPrice: s,
    underlyingShares: 0,
    legs: [
      {
        id: "leg-1",
        optionType: "call",
        side: "long",
        strike: Math.round(s * 0.99),
        premium: Math.round(s * 0.022 * 100) / 100,
        contracts: 1,
        dte: 45,
        ivPct: 17.5,
      },
      {
        id: "leg-2",
        optionType: "call",
        side: "short",
        strike: Math.round(s * 1.04),
        premium: Math.round(s * 0.005 * 100) / 100,
        contracts: 1,
        dte: 45,
        ivPct: 16.2,
      },
    ],
  };
}
