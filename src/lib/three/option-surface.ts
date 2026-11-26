import { computeBlackScholes } from "@/lib/options/black-scholes";
import type { ManualOptionLeg } from "@/lib/options/payoff";
import type { Scene7OptionSurfaceData, SurfaceCellPoint } from "@/lib/three/types";

/**
 * Scene 7: Option Strategy Value Surface (MODEL, used cleanly on both server and client UI).
 */
export function buildOptionSurfaceScene(params: {
  symbol: string;
  strategyLabel: string;
  spotPrice: number;
  underlyingShares?: number;
  legs: ManualOptionLeg[];
  ivShiftPct?: number;
  riskFreeRatePct?: number;
  asOfDate?: string;
}): Scene7OptionSurfaceData {
  const {
    symbol,
    strategyLabel,
    spotPrice,
    underlyingShares = 0,
    legs,
    ivShiftPct = 0,
    riskFreeRatePct = 4.3,
    asOfDate = new Date().toISOString().slice(0, 10),
  } = params;

  const nx = 27;
  const ny = 15;
  const minSpot = Math.max(1, Math.round(spotPrice * 0.78 * 100) / 100);
  const maxSpot = Math.round(spotPrice * 1.22 * 100) / 100;
  const maxDte = Math.max(7, ...legs.map((l) => l.dte));

  const xValues = Array.from(
    { length: nx },
    (_, i) => Math.round((minSpot + ((maxSpot - minSpot) * i) / (nx - 1)) * 100) / 100
  );
  const yValues = Array.from(
    { length: ny },
    (_, j) => Math.round(((maxDte * (ny - 1 - j)) / (ny - 1)) * 10) / 10
  );

  // Compute initial net entry cashflow across legs + underlying entry baseline
  const netEntryCostUsd = legs.reduce((sum, leg) => {
    const sign = leg.side === "long" ? 1 : -1;
    return sum + sign * leg.premium * leg.contracts * 100;
  }, 0);

  const cells: SurfaceCellPoint[] = [];
  const breakevenCurve: Array<{ dte: number; price: number }> = [];
  let minPnl = 0;
  let maxPnl = 0;

  for (let iy = 0; iy < ny; iy += 1) {
    const remDte = yValues[iy]!;
    const rowPnls: number[] = [];

    for (let ix = 0; ix < nx; ix += 1) {
      const s = xValues[ix]!;
      let totalMarketValUsd = underlyingShares * (s - spotPrice);

      for (const leg of legs) {
        const legRemainingDte = Math.max(0, Math.min(leg.dte, remDte));
        const sign = leg.side === "long" ? 1 : -1;
        const bs = computeBlackScholes(leg.optionType, {
          spot: s,
          strike: leg.strike,
          timeYears: legRemainingDte / 365,
          riskFreeRate: riskFreeRatePct / 100,
          dividendYield: 0.013,
          volatility: Math.max(0.03, (leg.ivPct + ivShiftPct) / 100),
        });
        totalMarketValUsd += sign * bs.price * leg.contracts * 100;
      }

      const pnlUsd = Math.round(totalMarketValUsd - netEntryCostUsd);
      rowPnls.push(pnlUsd);
      minPnl = Math.min(minPnl, pnlUsd);
      maxPnl = Math.max(maxPnl, pnlUsd);

      cells.push({
        ix,
        iy,
        x: s,
        y: remDte,
        z: pnlUsd,
        obsCount: 1,
        masked: false,
      });
    }

    // Find zero-P&L crossing along underlying axis at this remaining DTE
    for (let ix = 1; ix < nx; ix += 1) {
      const prev = rowPnls[ix - 1]!;
      const cur = rowPnls[ix]!;
      if ((prev <= 0 && cur > 0) || (prev >= 0 && cur < 0)) {
        const frac = Math.abs(prev) / Math.max(1e-6, Math.abs(cur - prev));
        const bePrice = xValues[ix - 1]! + frac * (xValues[ix]! - xValues[ix - 1]!);
        breakevenCurve.push({ dte: remDte, price: Math.round(bePrice * 100) / 100 });
        break;
      }
    }
  }

  return {
    id: "option-surface",
    order: 7,
    title: `${symbol} Option Value Surface (${strategyLabel})`,
    whatYouSee:
      "Black-Scholes strategy profit/loss terrain sweeping across underlying price and time decay to expiration, with live IV and interest-rate sliders.",
    sourceTag: "MODEL",
    asOfDate,
    screenReaderSummary: `Defined-risk Black-Scholes surface spans $${minPnl.toLocaleString("en-US")} max drawdown to +$${maxPnl.toLocaleString("en-US")} gain across ${minSpot}–${maxSpot} ${symbol} price and 0–${maxDte} days to expiry.`,
    axes: {
      x: { label: `${symbol} Price`, unit: "$", min: minSpot, max: maxSpot },
      y: { label: "Days to Expiry", unit: "days", min: 0, max: maxDte },
      z: { label: "Strategy Value / P&L", unit: "$", min: minPnl, max: maxPnl },
    },
    colorLegend: {
      lowLabel: `$${minPnl.toLocaleString("en-US")}`,
      midLabel: "$0 Breakeven",
      highLabel: `+$${maxPnl.toLocaleString("en-US")}`,
      palette: "pnl",
    },
    notes: [
      `Bright ridge line traces the $0 breakeven boundary across time decay (IV adjustment ${ivShiftPct >= 0 ? "+" : ""}${ivShiftPct}%, rate ${riskFreeRatePct.toFixed(1)}%).`,
    ],
    strategyLabel,
    symbol,
    spotPrice,
    ivShiftPct,
    riskFreeRatePct,
    nx,
    ny,
    xValues,
    yValues,
    cells,
    breakevenCurve,
  };
}
