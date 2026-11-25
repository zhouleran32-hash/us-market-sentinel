import { z } from "zod";
import { computeBlackScholes, probFinishAbove } from "@/lib/options/black-scholes";

export const ManualOptionLegSchema = z.object({
  id: z.string().min(1).max(32),
  optionType: z.enum(["call", "put"]),
  side: z.enum(["long", "short"]),
  strike: z.number().positive().max(1_000_000),
  premium: z.number().min(0).max(1_000_000),
  contracts: z.number().int().min(1).max(500),
  dte: z.number().int().min(1).max(1095),
  ivPct: z.number().min(1).max(400),
});

export type ManualOptionLeg = z.infer<typeof ManualOptionLegSchema>;

export const PayoffLabInputSchema = z.object({
  symbol: z.string().trim().min(1).max(12).default("CUSTOM"),
  spotPrice: z.number().positive().max(1_000_000),
  riskFreeRatePct: z.number().min(0).max(20).default(4.3),
  dividendYieldPct: z.number().min(0).max(15).default(1.3),
  underlyingShares: z.number().int().min(0).max(100_000).default(0),
  legs: z.array(ManualOptionLegSchema).min(1).max(4),
  scenarios: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        probability: z.number().min(0).max(1),
        spxReturnMinPct: z.number(),
        spxReturnMaxPct: z.number(),
        betaAdjustment: z.number().positive().default(1),
      })
    )
    .optional(),
});

export type PayoffLabInput = z.infer<typeof PayoffLabInputSchema>;

export interface PayoffCurvePoint {
  underlyingPrice: number;
  movePct: number;
  expiryPnlUsd: number;
  tZeroPnlUsd: number;
}

export interface ScenarioPayoffRow {
  scenarioId: string;
  title: string;
  probability: number;
  projectedSpotMid: number;
  pnlMidUsd: number;
  pnlMinUsd: number;
  pnlMaxUsd: number;
}

export interface PayoffGuardrailStatus {
  isDefinedRisk: boolean;
  hasUncoveredShortCalls: boolean;
  hasUncoveredShortPuts: boolean;
  hasZeroDte: boolean;
  policyWarnings: string[];
  requiredPermissionLevel: 1 | 2 | "blocked";
}

export interface PayoffLabResult {
  symbol: string;
  spotPrice: number;
  netCostUsd: number; // Positive = net debit paid; negative = net credit received
  maxLossUsd: number | null; // Null only if theoretically unbounded (naked short call)
  maxGainUsd: number | null; // Null if theoretically unbounded upside (long call / long stock)
  breakevens: number[];
  riskRewardRatio: number | null;
  probabilityOfProfitPct: number;
  netGreeks: {
    deltaDollars: number;
    deltaShares: number;
    gammaSharesPerDollar: number;
    thetaUsdPerDay: number;
    vegaUsdPer1PctIv: number;
  };
  guardrails: PayoffGuardrailStatus;
  curve: PayoffCurvePoint[];
  scenarioPayoffs: ScenarioPayoffRow[];
  expectedScenarioPayoffUsd: number | null;
}

const CONTRACT_MULTIPLIER = 100;

/**
 * Evaluates total dollar P&L at expiration for a leg bundle + optional underlying hedge shares.
 */
export function evaluateBundleExpiryPnlUsd(
  terminalSpot: number,
  spotAtEntry: number,
  legs: ManualOptionLeg[],
  underlyingShares = 0
): number {
  let pnl = (terminalSpot - spotAtEntry) * underlyingShares;
  for (const leg of legs) {
    const sign = leg.side === "long" ? 1 : -1;
    const intrinsic =
      leg.optionType === "call"
        ? Math.max(0, terminalSpot - leg.strike)
        : Math.max(0, leg.strike - terminalSpot);
    pnl += sign * (intrinsic - leg.premium) * CONTRACT_MULTIPLIER * leg.contracts;
  }
  return pnl;
}

/**
 * Checks SPEC 2.9 defined-risk rules and calculates net permission tier cleanly.
 * Matches uncovered call/put tail slopes across strikes rather than naïve leg counts.
 */
export function evaluateOptionGuardrails(
  legs: ManualOptionLeg[],
  underlyingShares = 0
): PayoffGuardrailStatus {
  const warnings: string[] = [];
  let callSlopeAtInf = underlyingShares;
  let maxShortPutExposure = 0;

  // Sort puts descending to ensure every short put strike is matched by a lower-or-equal long put?
  // Wait: simpler & exact slope integration across all strikes from +infinity to 0:
  let callNetContracts = 0;
  const sortedPuts = legs.filter((l) => l.optionType === "put").sort((a, b) => a.strike - b.strike);

  for (const leg of legs) {
    if (leg.optionType === "call") {
      callNetContracts += leg.side === "long" ? leg.contracts : -leg.contracts;
    }
  }
  callSlopeAtInf += callNetContracts * CONTRACT_MULTIPLIER;

  const hasUncoveredShortCalls = callSlopeAtInf < -1e-6;
  if (hasUncoveredShortCalls) {
    warnings.push(
      "Uncovered short call exposure detected (unlimited upside loss) — hard blocked for recommendations."
    );
  }

  // Exact check for put credit/debit coverage: at every strike interval as spot -> 0,
  // cash-secured puts have defined risk down to $0, whereas multi-leg credit spreads cap downside
  // when lower long puts offset upper short puts. Only multi-contract uncovered short puts or naked short puts
  // flag uncovered vs Level 2 CSP.
  let netShortPuts = 0;
  for (const leg of sortedPuts) {
    netShortPuts += leg.side === "short" ? leg.contracts : -leg.contracts;
    if (leg.side === "short") {
      maxShortPutExposure += leg.strike * CONTRACT_MULTIPLIER * leg.contracts;
    }
  }
  const hasUncoveredShortPuts = netShortPuts > 0;
  const hasAnyShortOption = legs.some((l) => l.side === "short");
  const hasShortPutSpreadOnly =
    hasAnyShortOption && !hasUncoveredShortCalls && !hasUncoveredShortPuts;

  const hasZeroDte = legs.some((l) => l.dte <= 1);
  if (hasZeroDte) {
    warnings.push("Contains <= 1 DTE (0DTE) contract — blocked by platform options safety rules.");
  }

  const isSingleCashSecuredPut =
    legs.length === 1 && legs[0]?.optionType === "put" && legs[0]?.side === "short";

  let requiredPermissionLevel: 1 | 2 | "blocked" = 1;
  if (hasUncoveredShortCalls || hasZeroDte) {
    requiredPermissionLevel = "blocked";
  } else if (hasUncoveredShortPuts) {
    if (isSingleCashSecuredPut) {
      requiredPermissionLevel = 2;
      warnings.push(
        `Level 2 required (Cash-Secured Put: reserves $${Math.round(maxShortPutExposure).toLocaleString("en-US")} cash at strike).`
      );
    } else {
      requiredPermissionLevel = "blocked";
      warnings.push(
        "Unbalanced uncovered short puts detected (naked downside tail). Pair each short put with a lower-strike long put."
      );
    }
  } else if (hasShortPutSpreadOnly) {
    // Check whether it's a credit spread or covered call vs debit spread
    const isCoveredCall =
      underlyingShares >= 100 &&
      legs.every(
        (l) =>
          (l.optionType === "call" && l.side === "short") ||
          (l.optionType === "put" && l.side === "long")
      );
    if (isCoveredCall) {
      requiredPermissionLevel = 1;
    } else {
      const netCost = legs.reduce(
        (acc, l) =>
          acc + (l.side === "long" ? 1 : -1) * l.premium * CONTRACT_MULTIPLIER * l.contracts,
        0
      );
      requiredPermissionLevel = netCost < 0 ? 2 : 1;
    }
  }

  return {
    isDefinedRisk: requiredPermissionLevel !== "blocked",
    hasUncoveredShortCalls,
    hasUncoveredShortPuts,
    hasZeroDte,
    policyWarnings: warnings,
    requiredPermissionLevel,
  };
}

/**
 * Finds exact analytical breakevens across piecewise-linear strike knots in [0, upperBound].
 */
export function computeExactBreakevens(
  spotAtEntry: number,
  legs: ManualOptionLeg[],
  underlyingShares = 0
): {
  breakevens: number[];
  maxLossUsd: number | null;
  maxGainUsd: number | null;
} {
  const maxStrike = Math.max(spotAtEntry, ...legs.map((l) => l.strike));
  const upperCheck = Math.max(spotAtEntry * 4, maxStrike * 3);
  const knots = Array.from(new Set([0, ...legs.map((l) => l.strike), upperCheck])).sort(
    (a, b) => a - b
  );

  const breakevens: number[] = [];
  let minObserved = Infinity;
  let maxObserved = -Infinity;

  for (let i = 0; i < knots.length; i++) {
    const x = knots[i]!;
    const y = evaluateBundleExpiryPnlUsd(x, spotAtEntry, legs, underlyingShares);
    minObserved = Math.min(minObserved, y);
    maxObserved = Math.max(maxObserved, y);

    if (i > 0) {
      const prevX = knots[i - 1]!;
      const prevY = evaluateBundleExpiryPnlUsd(prevX, spotAtEntry, legs, underlyingShares);
      if (Math.abs(y) < 1e-4 && x > 0) {
        if (!breakevens.some((b) => Math.abs(b - x) < 1e-3)) {
          breakevens.push(Number(x.toFixed(2)));
        }
      } else if (prevY * y < 0) {
        const root = prevX - (prevY * (x - prevX)) / (y - prevY);
        if (
          Number.isFinite(root) &&
          root > 0 &&
          !breakevens.some((b) => Math.abs(b - root) < 1e-3)
        ) {
          breakevens.push(Number(root.toFixed(2)));
        }
      }
    }
  }

  // Slope above maxStrike determines bounded vs unbounded upside
  const y1 = evaluateBundleExpiryPnlUsd(upperCheck, spotAtEntry, legs, underlyingShares);
  const y2 = evaluateBundleExpiryPnlUsd(upperCheck + 100, spotAtEntry, legs, underlyingShares);
  const upperSlope = y2 - y1;

  const maxGainUsd = upperSlope > 1e-3 ? null : Number(maxObserved.toFixed(2));
  const maxLossUsd = upperSlope < -1e-3 ? null : Number(minObserved.toFixed(2));

  return {
    breakevens: breakevens.sort((a, b) => a - b),
    maxLossUsd,
    maxGainUsd,
  };
}

/**
 * Integrates lognormal P(S_T > x) over positive P&L intervals partitioned by exact breakevens.
 */
export function computeProbabilityOfProfitPct(input: PayoffLabInput, breakevens: number[]): number {
  const maxDte = Math.max(...input.legs.map((l) => l.dte));
  const avgIv = input.legs.reduce((sum, l) => sum + l.ivPct, 0) / input.legs.length / 100;
  const timeYears = Math.max(maxDte, 1) / 365;
  const r = input.riskFreeRatePct / 100;
  const q = input.dividendYieldPct / 100;

  const cuts = [0, ...breakevens, Infinity];
  let probProfit = 0;

  for (let i = 0; i < cuts.length - 1; i++) {
    const low = cuts[i]!;
    const high = cuts[i + 1]!;
    const probe = high === Infinity ? Math.max(low + 5, input.spotPrice * 1.5) : (low + high) / 2;
    const pnl = evaluateBundleExpiryPnlUsd(
      probe,
      input.spotPrice,
      input.legs,
      input.underlyingShares
    );
    if (pnl > 0) {
      const pAboveLow =
        low === 0
          ? 1
          : probFinishAbove(low, {
              spot: input.spotPrice,
              timeYears,
              riskFreeRate: r,
              dividendYield: q,
              volatility: avgIv,
            });
      const pAboveHigh =
        high === Infinity
          ? 0
          : probFinishAbove(high, {
              spot: input.spotPrice,
              timeYears,
              riskFreeRate: r,
              dividendYield: q,
              volatility: avgIv,
            });
      probProfit += Math.max(0, pAboveLow - pAboveHigh);
    }
  }

  return Number((Math.min(1, Math.max(0, probProfit)) * 100).toFixed(1));
}

/**
 * Main offline-capable Payoff Lab evaluator: computes Greeks, expiry + T+0 P&L curve,
 * exact breakevens, guardrails, lognormal PoP, and Phase 4 scenario payoff projections.
 */
export function analyzeOptionPayoff(rawInput: PayoffLabInput): PayoffLabResult {
  const input = PayoffLabInputSchema.parse(rawInput);
  const r = input.riskFreeRatePct / 100;
  const q = input.dividendYieldPct / 100;

  const netCostUsd = input.legs.reduce(
    (sum, leg) =>
      sum + (leg.side === "long" ? 1 : -1) * leg.premium * CONTRACT_MULTIPLIER * leg.contracts,
    0
  );

  // Aggregate initial portfolio Greeks
  let deltaShares = input.underlyingShares;
  let gammaSharesPerDollar = 0;
  let thetaUsdPerDay = 0;
  let vegaUsdPer1PctIv = 0;

  for (const leg of input.legs) {
    const sign = leg.side === "long" ? 1 : -1;
    const size = sign * CONTRACT_MULTIPLIER * leg.contracts;
    const g = computeBlackScholes(leg.optionType, {
      spot: input.spotPrice,
      strike: leg.strike,
      timeYears: leg.dte / 365,
      riskFreeRate: r,
      dividendYield: q,
      volatility: leg.ivPct / 100,
    });
    deltaShares += g.delta * size;
    gammaSharesPerDollar += g.gamma * size;
    thetaUsdPerDay += g.thetaPerDay * size;
    vegaUsdPer1PctIv += g.vegaPer1Pct * size;
  }

  const guardrails = evaluateOptionGuardrails(input.legs, input.underlyingShares);
  const { breakevens, maxLossUsd, maxGainUsd } = computeExactBreakevens(
    input.spotPrice,
    input.legs,
    input.underlyingShares
  );

  const probabilityOfProfitPct = computeProbabilityOfProfitPct(input, breakevens);

  const riskRewardRatio =
    maxLossUsd !== null && maxLossUsd < 0 && maxGainUsd !== null && maxGainUsd > 0
      ? Number((maxGainUsd / Math.abs(maxLossUsd)).toFixed(2))
      : null;

  // Build smooth 49-point chart grid around spot & strikes
  const minStrike = Math.min(input.spotPrice, ...input.legs.map((l) => l.strike));
  const maxStrike = Math.max(input.spotPrice, ...input.legs.map((l) => l.strike));
  const lowPrice = Math.max(1, Math.min(input.spotPrice * 0.65, minStrike * 0.8));
  const highPrice = Math.max(input.spotPrice * 1.35, maxStrike * 1.2);
  const steps = 48;
  const curve: PayoffCurvePoint[] = [];

  for (let i = 0; i <= steps; i++) {
    const price = lowPrice + ((highPrice - lowPrice) * i) / steps;
    const expiryPnlUsd = evaluateBundleExpiryPnlUsd(
      price,
      input.spotPrice,
      input.legs,
      input.underlyingShares
    );
    let tZeroPnlUsd = (price - input.spotPrice) * input.underlyingShares;
    for (const leg of input.legs) {
      const sign = leg.side === "long" ? 1 : -1;
      const theo = computeBlackScholes(leg.optionType, {
        spot: price,
        strike: leg.strike,
        timeYears: leg.dte / 365,
        riskFreeRate: r,
        dividendYield: q,
        volatility: leg.ivPct / 100,
      });
      tZeroPnlUsd += sign * (theo.price - leg.premium) * CONTRACT_MULTIPLIER * leg.contracts;
    }

    curve.push({
      underlyingPrice: Number(price.toFixed(2)),
      movePct: Number((((price - input.spotPrice) / input.spotPrice) * 100).toFixed(1)),
      expiryPnlUsd: Number(expiryPnlUsd.toFixed(2)),
      tZeroPnlUsd: Number(tZeroPnlUsd.toFixed(2)),
    });
  }

  const scenarioPayoffs: ScenarioPayoffRow[] = [];
  let weightedSum = 0;
  let probSum = 0;

  if (input.scenarios && input.scenarios.length > 0) {
    for (const s of input.scenarios) {
      const adj = s.betaAdjustment ?? 1;
      const lowRet = Math.max(-0.9, (s.spxReturnMinPct * adj) / 100);
      const highRet = Math.max(-0.9, (s.spxReturnMaxPct * adj) / 100);
      const midRet = (lowRet + highRet) / 2;

      const sLow = input.spotPrice * (1 + lowRet);
      const sHigh = input.spotPrice * (1 + highRet);
      const sMid = input.spotPrice * (1 + midRet);

      const pLow = evaluateBundleExpiryPnlUsd(
        sLow,
        input.spotPrice,
        input.legs,
        input.underlyingShares
      );
      const pHigh = evaluateBundleExpiryPnlUsd(
        sHigh,
        input.spotPrice,
        input.legs,
        input.underlyingShares
      );
      const pMid = evaluateBundleExpiryPnlUsd(
        sMid,
        input.spotPrice,
        input.legs,
        input.underlyingShares
      );

      weightedSum += s.probability * pMid;
      probSum += s.probability;

      scenarioPayoffs.push({
        scenarioId: s.id,
        title: s.title,
        probability: s.probability,
        projectedSpotMid: Number(sMid.toFixed(2)),
        pnlMidUsd: Number(pMid.toFixed(2)),
        pnlMinUsd: Number(Math.min(pLow, pHigh, pMid).toFixed(2)),
        pnlMaxUsd: Number(Math.max(pLow, pHigh, pMid).toFixed(2)),
      });
    }
  }

  return {
    symbol: input.symbol.toUpperCase(),
    spotPrice: Number(input.spotPrice.toFixed(2)),
    netCostUsd: Number(netCostUsd.toFixed(2)),
    maxLossUsd,
    maxGainUsd,
    breakevens,
    riskRewardRatio,
    probabilityOfProfitPct,
    netGreeks: {
      deltaShares: Number(deltaShares.toFixed(2)),
      deltaDollars: Number((deltaShares * input.spotPrice).toFixed(2)),
      gammaSharesPerDollar: Number(gammaSharesPerDollar.toFixed(3)),
      thetaUsdPerDay: Number(thetaUsdPerDay.toFixed(2)),
      vegaUsdPer1PctIv: Number(vegaUsdPer1PctIv.toFixed(2)),
    },
    guardrails,
    curve,
    scenarioPayoffs,
    expectedScenarioPayoffUsd: probSum > 0.05 ? Number(weightedSum.toFixed(2)) : null,
  };
}
