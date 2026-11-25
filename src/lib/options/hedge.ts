import type { UserRiskProfile } from "@/config/opportunities";
import type { OptionChainSnapshot } from "@/lib/options/chains";
import { analyzeOptionPayoff, type ManualOptionLeg } from "@/lib/options/payoff";
import type { NearTermScenarioItem } from "@/lib/scenarios/types";

export interface LocalHoldingInput {
  id: number;
  ticker: string;
  shares: number;
  costBasis: number;
  sector: string | null;
  note: string | null;
  updatedAt: string;
}

export interface EvaluatedHoldingPosition extends LocalHoldingInput {
  currentPrice: number | null;
  marketValueUsd: number | null;
  costValueUsd: number;
  unrealizedPnlUsd: number | null;
  unrealizedPnlPct: number | null;
  weightPct: number;
  betaVsSpy: number;
  eligibleForCoveredCall: boolean;
  priceSource: string;
  asOfDate: string | null;
}

export interface PortfolioShockOutcome {
  shockLabel: string;
  spxMovePct: number;
  estimatedPortfolioMovePct: number;
  estimatedDollarPnl: number;
  estimatedEndingValueUsd: number;
}

export interface PortfolioScenarioOutcome {
  scenarioId: string;
  title: string;
  probabilityPct: number;
  spxMidMovePct: number;
  estimatedDollarPnl: number;
  estimatedEndingValueUsd: number;
}

export interface PutSpreadHedgeProposal {
  hedgeSymbol: "SPY" | "QQQ";
  spotPrice: number;
  expirationDate: string;
  dte: number;
  longStrike: number;
  shortStrike: number;
  contracts: number;
  totalDebitUsd: number;
  debitPctOfPortfolio: number;
  withinHedgeBudget: boolean;
  maxPayoffAtCrashUsd: number;
  crashPayoffMinus10PctUsd: number;
  crashPayoffMinus20PctUsd: number;
  crashPayoffMinus30PctUsd: number;
  netPortfolioLossMinus20WithHedgeUsd: number;
  legs: ManualOptionLeg[];
  isModelEstimatedChain: boolean;
  sourceName: string;
  fetchedAtUtc: string;
  summary: string;
}

export interface NonOptionHedgeAlternative {
  id: string;
  title: string;
  actionSummary: string;
  estimatedBetaReduction: number;
  estimatedSavingsAt20PctCrashUsd: number;
  tradeOff: string;
}

export interface PortfolioStressSummary {
  totalMarketValueUsd: number;
  totalCostBasisUsd: number;
  totalUnrealizedPnlUsd: number;
  totalUnrealizedPnlPct: number;
  portfolioBetaVsSpy: number;
  betaWeightedPositionsCount: number;
  topHoldingTicker: string | null;
  topHoldingWeightPct: number;
  concentrationWarning: string | null;
  sectorWeights: Array<{ sector: string; weightPct: number; valueUsd: number }>;
  positions: EvaluatedHoldingPosition[];
  drawdownShocks: PortfolioShockOutcome[];
  scenarioOutcomes: PortfolioScenarioOutcome[];
  hedgeBudgetUsd: number;
  putSpreadProposal: PutSpreadHedgeProposal | null;
  nonOptionAlternatives: NonOptionHedgeAlternative[];
  privacyGuarantee: string;
}

/**
 * Estimates empirical 1-year daily OLS beta of an asset vs SPY from aligned daily close series.
 * Returns null if fewer than 60 overlapping trading days exist.
 */
export function computeEmpiricalDailyBeta(
  assetPoints: Array<{ observedAt: string; value: number }>,
  spyPoints: Array<{ observedAt: string; value: number }>
): { beta: number; sampleDays: number } | null {
  const spyByDay = new Map<string, number>();
  for (const p of spyPoints) {
    spyByDay.set(p.observedAt.slice(0, 10), p.value);
  }
  const alignedAsset = assetPoints
    .map((p) => ({
      day: p.observedAt.slice(0, 10),
      price: p.value,
    }))
    .filter((p) => spyByDay.has(p.day))
    .sort((a, b) => a.day.localeCompare(b.day))
    .slice(-253);

  if (alignedAsset.length < 60) return null;

  const assetRets: number[] = [];
  const spyRets: number[] = [];
  for (let i = 1; i < alignedAsset.length; i++) {
    const prevA = alignedAsset[i - 1]!.price;
    const currA = alignedAsset[i]!.price;
    const prevS = spyByDay.get(alignedAsset[i - 1]!.day)!;
    const currS = spyByDay.get(alignedAsset[i]!.day)!;
    if (prevA > 0 && currA > 0 && prevS > 0 && currS > 0) {
      assetRets.push(currA / prevA - 1);
      spyRets.push(currS / prevS - 1);
    }
  }

  if (assetRets.length < 50) return null;

  const meanA = assetRets.reduce((s, v) => s + v, 0) / assetRets.length;
  const meanS = spyRets.reduce((s, v) => s + v, 0) / spyRets.length;

  let cov = 0;
  let varS = 0;
  for (let i = 0; i < assetRets.length; i++) {
    const da = assetRets[i]! - meanA;
    const ds = spyRets[i]! - meanS;
    cov += da * ds;
    varS += ds * ds;
  }
  if (varS <= 1e-10) return null;

  const beta = Math.min(3.0, Math.max(0.1, cov / varS));
  return {
    beta: Number(beta.toFixed(2)),
    sampleDays: assetRets.length,
  };
}

/**
 * Evaluates local portfolio risk, 1Y Beta-adjusted -10/-20/-30% shocks, Near-Term scenarios,
 * and constructs a defined-risk 90-180 DTE SPY/QQQ put spread staying inside the user's hedge budget.
 */
export function evaluatePortfolioAndHedges(params: {
  holdings: LocalHoldingInput[];
  quotesByTicker: Map<
    string,
    {
      price: number | null;
      beta: number | null;
      sector: string;
      sourceName: string;
      asOfDate: string | null;
    }
  >;
  profile: UserRiskProfile;
  scenarios: NearTermScenarioItem[];
  hedgeChain: OptionChainSnapshot | null;
  riskFreeRatePct: number;
}): PortfolioStressSummary {
  let totalMarketValueUsd = 0;
  let totalCostBasisUsd = 0;

  const provisional = params.holdings.map((h) => {
    const upper = h.ticker.toUpperCase();
    const quote = params.quotesByTicker.get(upper);
    const currentPrice = quote?.price ?? h.costBasis;
    const marketValueUsd = Number((currentPrice * h.shares).toFixed(2));
    const costValueUsd = Number((h.costBasis * h.shares).toFixed(2));
    const unrealizedPnlUsd = Number((marketValueUsd - costValueUsd).toFixed(2));
    const unrealizedPnlPct =
      costValueUsd > 0 ? Number(((unrealizedPnlUsd / costValueUsd) * 100).toFixed(2)) : 0;

    totalMarketValueUsd += marketValueUsd;
    totalCostBasisUsd += costValueUsd;

    return {
      ...h,
      ticker: upper,
      sector: h.sector || quote?.sector || "Equities",
      currentPrice: quote?.price ?? h.costBasis,
      marketValueUsd,
      costValueUsd,
      unrealizedPnlUsd,
      unrealizedPnlPct,
      betaVsSpy: quote?.beta ?? 1.0,
      eligibleForCoveredCall: h.shares >= 100,
      priceSource: quote?.price
        ? quote.sourceName
        : "Cost-basis fallback (refresh quotes for live market price)",
      asOfDate: quote?.asOfDate ?? null,
    };
  });

  const positions: EvaluatedHoldingPosition[] = provisional
    .map((p) => ({
      ...p,
      weightPct:
        totalMarketValueUsd > 0
          ? Number((((p.marketValueUsd ?? 0) / totalMarketValueUsd) * 100).toFixed(1))
          : 0,
    }))
    .sort((a, b) => (b.marketValueUsd ?? 0) - (a.marketValueUsd ?? 0));

  const portfolioBetaVsSpy =
    totalMarketValueUsd > 0
      ? Number(
          positions
            .reduce(
              (sum, p) => sum + ((p.marketValueUsd ?? 0) / totalMarketValueUsd) * p.betaVsSpy,
              0
            )
            .toFixed(2)
        )
      : 1.0;

  const sectorMap = new Map<string, number>();
  for (const p of positions) {
    const sec = p.sector || "Other";
    sectorMap.set(sec, (sectorMap.get(sec) ?? 0) + (p.marketValueUsd ?? 0));
  }
  const sectorWeights = Array.from(sectorMap.entries())
    .map(([sector, valueUsd]) => ({
      sector,
      valueUsd: Number(valueUsd.toFixed(2)),
      weightPct:
        totalMarketValueUsd > 0 ? Number(((valueUsd / totalMarketValueUsd) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.valueUsd - a.valueUsd);

  const top = positions[0] ?? null;
  const concentrationWarning =
    top && top.weightPct >= 30
      ? `${top.ticker} represents ${top.weightPct.toFixed(1)}% of tracked holdings — single-name drawdown dominates portfolio risk.`
      : null;

  const baseValueForStress =
    totalMarketValueUsd > 0 ? totalMarketValueUsd : params.profile.riskCapitalUsd;

  const drawdownShocks: PortfolioShockOutcome[] = [-10, -20, -30].map((spxMovePct) => {
    const estMovePct = Math.max(-95, spxMovePct * portfolioBetaVsSpy);
    const dollarPnl = (baseValueForStress * estMovePct) / 100;
    return {
      shockLabel: `S&P 500 ${spxMovePct}%`,
      spxMovePct,
      estimatedPortfolioMovePct: Number(estMovePct.toFixed(1)),
      estimatedDollarPnl: Number(dollarPnl.toFixed(0)),
      estimatedEndingValueUsd: Number(Math.max(0, baseValueForStress + dollarPnl).toFixed(0)),
    };
  });

  const scenarioOutcomes: PortfolioScenarioOutcome[] = params.scenarios.map((s) => {
    const midSpx = (s.spxReturnRangePct[0] + s.spxReturnRangePct[1]) / 2;
    const estPortMove = Math.max(-95, midSpx * portfolioBetaVsSpy);
    const dollarPnl = (baseValueForStress * estPortMove) / 100;
    return {
      scenarioId: s.id,
      title: `${s.id}: ${s.shortLabel}`,
      probabilityPct: s.probabilityPct,
      spxMidMovePct: Number(midSpx.toFixed(1)),
      estimatedDollarPnl: Number(dollarPnl.toFixed(0)),
      estimatedEndingValueUsd: Number(Math.max(0, baseValueForStress + dollarPnl).toFixed(0)),
    };
  });

  const hedgeBudgetBase =
    totalMarketValueUsd > 0 ? totalMarketValueUsd : params.profile.portfolioSizeUsd;
  const hedgeBudgetUsd = Number(
    ((hedgeBudgetBase * params.profile.hedgeBudgetPct) / 100).toFixed(0)
  );

  let putSpreadProposal: PutSpreadHedgeProposal | null = null;
  if (params.hedgeChain && params.hedgeChain.puts.length >= 2) {
    const chain = params.hedgeChain;
    const spot = chain.spotPrice;
    const targetLong = spot * 0.935; // ~6.5% OTM
    const targetShort = spot * 0.8; // ~20% OTM
    const longPut = chain.puts.reduce((b, c) =>
      Math.abs(c.strike - targetLong) < Math.abs(b.strike - targetLong) ? c : b
    );
    const lowerPuts = chain.puts.filter((p) => p.strike < longPut.strike * 0.92);
    const shortPut =
      lowerPuts.length > 0
        ? lowerPuts.reduce((b, c) =>
            Math.abs(c.strike - targetShort) < Math.abs(b.strike - targetShort) ? c : b
          )
        : null;

    if (longPut && shortPut && shortPut.strike < longPut.strike) {
      const unitDebitUsd = Math.max(0.25, longPut.ask - shortPut.bid) * 100;
      const budgetContracts = Math.floor(hedgeBudgetUsd / unitDebitUsd);
      const contracts = Math.max(1, budgetContracts);
      const totalDebitUsd = Number((unitDebitUsd * contracts).toFixed(0));
      const legs: ManualOptionLeg[] = [
        {
          id: "hedge-long-put",
          optionType: "put",
          side: "long",
          strike: longPut.strike,
          premium: longPut.ask,
          contracts,
          dte: chain.dte,
          ivPct: longPut.ivPct,
        },
        {
          id: "hedge-short-put",
          optionType: "put",
          side: "short",
          strike: shortPut.strike,
          premium: shortPut.bid,
          contracts,
          dte: chain.dte,
          ivPct: shortPut.ivPct,
        },
      ];

      const payoff = analyzeOptionPayoff({
        symbol: chain.symbol,
        spotPrice: spot,
        riskFreeRatePct: params.riskFreeRatePct,
        dividendYieldPct: 1.3,
        underlyingShares: 0,
        legs,
      });

      const evalNetAtShock = (shockPct: number) => {
        const shocked = spot * (1 + shockPct / 100);
        const longV = Math.max(0, longPut.strike - shocked);
        const shortV = Math.max(0, shortPut.strike - shocked);
        return Math.round((longV - shortV) * 100 * contracts - totalDebitUsd);
      };

      const crash20Loss = drawdownShocks[1]?.estimatedDollarPnl ?? 0;
      const p20Hedge = evalNetAtShock(-20);

      putSpreadProposal = {
        hedgeSymbol: chain.symbol === "QQQ" ? "QQQ" : "SPY",
        spotPrice: spot,
        expirationDate: chain.expirationDate,
        dte: chain.dte,
        longStrike: longPut.strike,
        shortStrike: shortPut.strike,
        contracts,
        totalDebitUsd,
        debitPctOfPortfolio: Number(
          ((totalDebitUsd / Math.max(1, hedgeBudgetBase)) * 100).toFixed(2)
        ),
        withinHedgeBudget: totalDebitUsd <= hedgeBudgetUsd,
        maxPayoffAtCrashUsd: Math.round(payoff.maxGainUsd ?? 0),
        crashPayoffMinus10PctUsd: evalNetAtShock(-10),
        crashPayoffMinus20PctUsd: p20Hedge,
        crashPayoffMinus30PctUsd: evalNetAtShock(-30),
        netPortfolioLossMinus20WithHedgeUsd: Math.round(crash20Loss + p20Hedge),
        legs,
        isModelEstimatedChain: chain.isModelEstimatedChain,
        sourceName: chain.sourceName,
        fetchedAtUtc: chain.fetchedAtUtc,
        summary: `Buy ${contracts}x ${chain.symbol} ${chain.expirationDate} (${chain.dte} DTE) ${longPut.strike}/${shortPut.strike} Put Spread for ~$${totalDebitUsd.toLocaleString("en-US")} (${((totalDebitUsd / Math.max(1, hedgeBudgetBase)) * 100).toFixed(2)}% of portfolio). Offsets ~$${Math.max(0, p20Hedge).toLocaleString("en-US")} in a -20% market drop with max loss capped strictly at debit paid.`,
      };
    }
  }

  const lossAt20 = Math.abs(drawdownShocks[1]?.estimatedDollarPnl ?? baseValueForStress * 0.2);
  const nonOptionAlternatives: NonOptionHedgeAlternative[] = [
    {
      id: "raise-tbill-cash",
      title: "Raise 15% T-Bill / SGOV Cash Buffer",
      actionSummary: `Shift ~15% ($${Math.round(baseValueForStress * 0.15).toLocaleString("en-US")}) from broad equities into short-duration Treasury bills (SGOV/SHY).`,
      estimatedBetaReduction: Number((portfolioBetaVsSpy * 0.15).toFixed(2)),
      estimatedSavingsAt20PctCrashUsd: Math.round(lossAt20 * 0.15),
      tradeOff:
        "Zero option decay and earns front-end Treasury yield, at the cost of trailing a sharp melt-up.",
    },
    {
      id: "trim-high-beta",
      title: "Trim High-Beta Holdings (>1.3x) to Equal Weight",
      actionSummary: positions.some((p) => p.betaVsSpy > 1.3)
        ? `Reduce exposure to ${positions
            .filter((p) => p.betaVsSpy > 1.3)
            .map((p) => p.ticker)
            .slice(0, 3)
            .join(", ")} toward portfolio average weight.`
        : "Rebalance any single stock >20% weight into quality low-beta core holdings.",
      estimatedBetaReduction: Number(Math.max(0.08, portfolioBetaVsSpy - 1.0).toFixed(2)),
      estimatedSavingsAt20PctCrashUsd: Math.round(
        Math.max(baseValueForStress * 0.03, lossAt20 * 0.18)
      ),
      tradeOff:
        "Permanently lowers drawdown volatility without paying option premiums, though realizes taxable gains if held in taxable accounts.",
    },
    {
      id: "gold-tips-sleeve",
      title: "Allocate 5-8% Defensive Gold (GLD) & TIPS (TIP)",
      actionSummary: `Reallocate ~6% ($${Math.round(baseValueForStress * 0.06).toLocaleString("en-US")}) to GLD + short TIPS if Scenario B/E inflation or sovereign risk rises.`,
      estimatedBetaReduction: Number((portfolioBetaVsSpy * 0.06).toFixed(2)),
      estimatedSavingsAt20PctCrashUsd: Math.round(lossAt20 * 0.08),
      tradeOff:
        "Cushions stagflation or geopolitical tail events where long-duration nominal bonds can also sell off alongside stocks.",
    },
  ];

  const totalUnrealizedPnlUsd = Number((totalMarketValueUsd - totalCostBasisUsd).toFixed(2));
  const totalUnrealizedPnlPct =
    totalCostBasisUsd > 0
      ? Number(((totalUnrealizedPnlUsd / totalCostBasisUsd) * 100).toFixed(2))
      : 0;

  return {
    totalMarketValueUsd: Number(totalMarketValueUsd.toFixed(2)),
    totalCostBasisUsd: Number(totalCostBasisUsd.toFixed(2)),
    totalUnrealizedPnlUsd,
    totalUnrealizedPnlPct,
    portfolioBetaVsSpy,
    betaWeightedPositionsCount: positions.length,
    topHoldingTicker: top?.ticker ?? null,
    topHoldingWeightPct: top?.weightPct ?? 0,
    concentrationWarning,
    sectorWeights,
    positions,
    drawdownShocks,
    scenarioOutcomes,
    hedgeBudgetUsd,
    putSpreadProposal,
    nonOptionAlternatives,
    privacyGuarantee:
      "Local-only guarantee: Share counts, cost basis, and dollar balances stay inside local SQLite and are never sent to external LLMs.",
  };
}
