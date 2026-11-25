import { OPTIONS_GUARDRAILS } from "@/config/opportunities";
import type { LiquidOptionContract, OptionChainSnapshot } from "@/lib/options/chains";
import {
  analyzeOptionPayoff,
  type ManualOptionLeg,
  type ScenarioPayoffRow,
} from "@/lib/options/payoff";
import type { NearTermScenarioItem } from "@/lib/scenarios/types";

export type DefinedRiskStrategyType =
  | "Bull Call Debit Spread"
  | "Long Call"
  | "Protective Put"
  | "Collar"
  | "Covered Call"
  | "Bear Put Debit Spread"
  | "Bull Put Credit Spread"
  | "Cash-Secured Put"
  | "Bear Call Credit Spread";

export interface OptionIdeaCard {
  id: string;
  symbol: string;
  strategyType: DefinedRiskStrategyType;
  requiredLevel: 1 | 2;
  stance: "bullish" | "defensive" | "income_hedge";
  spotPrice: number;
  expirationDate: string;
  dte: number;
  legs: ManualOptionLeg[];
  underlyingSharesIncluded: number;
  netDebitOrCreditUsd: number; // Positive = debit paid, Negative = credit received
  cashRequiredUsd: number;
  maxLossUsd: number; // Negative dollar amount (strictly defined)
  maxGainUsd: number | null; // Positive dollar amount, null only on uncapped long call / long stock upside
  breakevens: number[];
  riskRewardRatio: number | null;
  probabilityOfProfitPct: number;
  atmIvPct: number | null;
  ivStatusLabel: string;
  netGreeks: {
    deltaShares: number;
    thetaUsdPerDay: number;
    vegaUsdPer1PctIv: number;
  };
  liquiditySummary: string;
  scenarioPayoffs: ScenarioPayoffRow[];
  expectedScenarioPayoffUsd: number | null;
  whyFitsRegime: string;
  invalidationAndExit: string;
  isModelEstimatedChain: boolean;
  sourceName: string;
  sourceUrl: string;
  fetchedAtUtc: string;
}

function findClosestStrike(
  contracts: LiquidOptionContract[],
  targetPrice: number
): LiquidOptionContract | null {
  if (contracts.length === 0) return null;
  return contracts.reduce((best, curr) =>
    Math.abs(curr.strike - targetPrice) < Math.abs(best.strike - targetPrice) ? curr : best
  );
}

function buildIdeaFromLegs(params: {
  id: string;
  chain: OptionChainSnapshot;
  strategyType: DefinedRiskStrategyType;
  requiredLevel: 1 | 2;
  stance: "bullish" | "defensive" | "income_hedge";
  legs: ManualOptionLeg[];
  underlyingShares?: number;
  cashRequiredUsd: number;
  whyFitsRegime: string;
  invalidationAndExit: string;
  scenarios: NearTermScenarioItem[];
  betaAdjustment: number;
  riskFreeRatePct: number;
}): OptionIdeaCard | null {
  if (params.legs.some((l) => l.dte < OPTIONS_GUARDRAILS.minDte || l.dte <= 1)) {
    return null;
  }

  const analysis = analyzeOptionPayoff({
    symbol: params.chain.symbol,
    spotPrice: params.chain.spotPrice,
    riskFreeRatePct: params.riskFreeRatePct,
    dividendYieldPct: 1.2,
    underlyingShares: params.underlyingShares ?? 0,
    legs: params.legs,
    scenarios: params.scenarios.map((s) => ({
      id: s.id,
      title: `${s.id}: ${s.shortLabel}`,
      probability: s.probabilityPct / 100,
      spxReturnMinPct: s.spxReturnRangePct[0],
      spxReturnMaxPct: s.spxReturnRangePct[1],
      betaAdjustment: params.betaAdjustment,
    })),
  });

  // Enforce hard policy checks: must be strictly defined-risk with a known bounded max loss.
  if (!analysis.guardrails.isDefinedRisk || analysis.guardrails.hasZeroDte) {
    return null;
  }
  if (analysis.maxLossUsd === null) {
    return null;
  }
  if (
    params.strategyType === "Covered Call" &&
    (params.underlyingShares ?? 0) < OPTIONS_GUARDRAILS.minCoveredCallShares
  ) {
    return null;
  }

  const worstSpread = Math.max(
    ...params.chain.calls
      .concat(params.chain.puts)
      .filter((c) => params.legs.some((l) => l.strike === c.strike))
      .map((c) => c.spreadPct),
    1.5
  );
  const minOi = Math.min(
    ...params.chain.calls
      .concat(params.chain.puts)
      .filter((c) => params.legs.some((l) => l.strike === c.strike))
      .map((c) => c.openInterest),
    500
  );

  return {
    id: params.id,
    symbol: params.chain.symbol,
    strategyType: params.strategyType,
    requiredLevel: params.requiredLevel,
    stance: params.stance,
    spotPrice: params.chain.spotPrice,
    expirationDate: params.chain.expirationDate,
    dte: params.chain.dte,
    legs: params.legs,
    underlyingSharesIncluded: params.underlyingShares ?? 0,
    netDebitOrCreditUsd: analysis.netCostUsd,
    cashRequiredUsd: Number(params.cashRequiredUsd.toFixed(2)),
    maxLossUsd: analysis.maxLossUsd,
    maxGainUsd: analysis.maxGainUsd,
    breakevens: analysis.breakevens,
    riskRewardRatio: analysis.riskRewardRatio,
    probabilityOfProfitPct: analysis.probabilityOfProfitPct,
    atmIvPct: params.chain.atmIvPct,
    ivStatusLabel: params.chain.ivHistory.statusLabel,
    netGreeks: {
      deltaShares: analysis.netGreeks.deltaShares,
      thetaUsdPerDay: analysis.netGreeks.thetaUsdPerDay,
      vegaUsdPer1PctIv: analysis.netGreeks.vegaUsdPer1PctIv,
    },
    liquiditySummary: `Min OI ${minOi.toLocaleString("en-US")} · Max spread ${worstSpread.toFixed(1)}% · ${params.chain.dte} DTE`,
    scenarioPayoffs: analysis.scenarioPayoffs,
    expectedScenarioPayoffUsd: analysis.expectedScenarioPayoffUsd,
    whyFitsRegime: params.whyFitsRegime,
    invalidationAndExit: params.invalidationAndExit,
    isModelEstimatedChain: params.chain.isModelEstimatedChain,
    sourceName: params.chain.sourceName,
    sourceUrl: params.chain.sourceUrl,
    fetchedAtUtc: params.chain.fetchedAtUtc,
  };
}

/**
 * Generates Strictly Defined-Risk Option Ideas for a given liquid chain,
 * gated by the user's Options Permission Tier (Level 1 vs confirmed Level 2)
 * and verified local share ownership (>= 100 shares for Covered Calls / Collars).
 */
export function buildDefinedRiskOptionIdeas(params: {
  chain: OptionChainSnapshot;
  compositeScore: number;
  effectivePermissionLevel: 1 | 2;
  sharesHeldLocally: number;
  maxRiskPerTradeUsd: number;
  betaVsSpy: number;
  riskFreeRatePct: number;
  scenarios: NearTermScenarioItem[];
}): OptionIdeaCard[] {
  const { chain } = params;
  const spot = chain.spotPrice;
  const ideas: OptionIdeaCard[] = [];

  // 1. Bull Call Debit Spread (Level 1 — available in Constructive/Balanced regimes when composite < 7)
  if (params.compositeScore < 7.0) {
    const longCall = findClosestStrike(chain.calls, spot * 0.99);
    const shortCall = findClosestStrike(
      chain.calls.filter((c) => c.strike > (longCall?.strike ?? spot) * 1.03),
      spot * 1.06
    );
    if (longCall && shortCall && shortCall.strike > longCall.strike) {
      const debitPerShare = Math.max(0.15, longCall.ask - shortCall.bid);
      const contracts = Math.max(
        1,
        Math.min(5, Math.floor(params.maxRiskPerTradeUsd / (debitPerShare * 100)))
      );
      const card = buildIdeaFromLegs({
        id: `${chain.symbol}-bull-call-spread`,
        chain,
        strategyType: "Bull Call Debit Spread",
        requiredLevel: 1,
        stance: "bullish",
        legs: [
          {
            id: "leg-1",
            optionType: "call",
            side: "long",
            strike: longCall.strike,
            premium: longCall.ask,
            contracts,
            dte: chain.dte,
            ivPct: longCall.ivPct,
          },
          {
            id: "leg-2",
            optionType: "call",
            side: "short",
            strike: shortCall.strike,
            premium: shortCall.bid,
            contracts,
            dte: chain.dte,
            ivPct: shortCall.ivPct,
          },
        ],
        cashRequiredUsd: debitPerShare * 100 * contracts,
        whyFitsRegime: `Regime composite ${params.compositeScore.toFixed(1)} permits upside participation while capping max loss at the net debit paid and reducing vega cost.`,
        invalidationAndExit: `Close if underlying closes cleanly below ${longCall.strike.toFixed(2)} with expanding credit spreads or take profits near 60-75% of max spread width.`,
        scenarios: params.scenarios,
        betaAdjustment: params.betaVsSpy,
        riskFreeRatePct: params.riskFreeRatePct,
      });
      if (card && Math.abs(card.maxLossUsd) <= Math.max(params.maxRiskPerTradeUsd * 1.5, 600)) {
        ideas.push(card);
      }
    }
  }

  // 2. Bear Put Debit Spread (Level 1 — highlighted when Composite >= 5.5 for downside protection)
  if (params.compositeScore >= 5.0 || chain.symbol === "SPY" || chain.symbol === "QQQ") {
    const longPut = findClosestStrike(chain.puts, spot * 0.98);
    const shortPut = findClosestStrike(
      chain.puts.filter((p) => p.strike < (longPut?.strike ?? spot) * 0.95),
      spot * 0.9
    );
    if (longPut && shortPut && shortPut.strike < longPut.strike) {
      const debit = Math.max(0.15, longPut.ask - shortPut.bid);
      const contracts = Math.max(
        1,
        Math.min(5, Math.floor(params.maxRiskPerTradeUsd / (debit * 100)))
      );
      const card = buildIdeaFromLegs({
        id: `${chain.symbol}-bear-put-spread`,
        chain,
        strategyType: "Bear Put Debit Spread",
        requiredLevel: 1,
        stance: "defensive",
        legs: [
          {
            id: "leg-1",
            optionType: "put",
            side: "long",
            strike: longPut.strike,
            premium: longPut.ask,
            contracts,
            dte: chain.dte,
            ivPct: longPut.ivPct,
          },
          {
            id: "leg-2",
            optionType: "put",
            side: "short",
            strike: shortPut.strike,
            premium: shortPut.bid,
            contracts,
            dte: chain.dte,
            ivPct: shortPut.ivPct,
          },
        ],
        cashRequiredUsd: debit * 100 * contracts,
        whyFitsRegime: `Defines downside hedge cost strictly to the net debit while generating convex payoff in Scenarios C/D (-10% to -30%).`,
        invalidationAndExit: `Close or monetize hedge if composite risk drops below 4.0 or underlying recaptures +5% above entry with tighter HY spreads.`,
        scenarios: params.scenarios,
        betaAdjustment: params.betaVsSpy,
        riskFreeRatePct: params.riskFreeRatePct,
      });
      if (card) ideas.push(card);
    }
  }

  // 3. Protective Put (Level 1 — clean convex crash buffer, esp. when composite >= 6)
  {
    const put = findClosestStrike(chain.puts, spot * 0.94);
    if (put) {
      const contracts = 1;
      const card = buildIdeaFromLegs({
        id: `${chain.symbol}-protective-put`,
        chain,
        strategyType: "Protective Put",
        requiredLevel: 1,
        stance: "defensive",
        legs: [
          {
            id: "leg-1",
            optionType: "put",
            side: "long",
            strike: put.strike,
            premium: put.ask,
            contracts,
            dte: chain.dte,
            ivPct: put.ivPct,
          },
        ],
        cashRequiredUsd: put.ask * 100 * contracts,
        whyFitsRegime: `Uncapped downside crash insurance below ${put.strike.toFixed(2)} for 100 shares or macro beta protection; max loss strictly equals premium paid.`,
        invalidationAndExit: `Roll prior to 14 DTE to limit accelerated theta decay if macro regime stays elevated.`,
        scenarios: params.scenarios,
        betaAdjustment: params.betaVsSpy,
        riskFreeRatePct: params.riskFreeRatePct,
      });
      if (card) ideas.push(card);
    }
  }

  // 4. Covered Call & Collar ONLY if user owns >= 100 shares locally!
  if (params.sharesHeldLocally >= OPTIONS_GUARDRAILS.minCoveredCallShares) {
    const ownedContracts = Math.floor(params.sharesHeldLocally / 100);
    const shortCall = findClosestStrike(chain.calls, spot * 1.07);
    const longPut = findClosestStrike(chain.puts, spot * 0.93);

    if (shortCall) {
      const cc = buildIdeaFromLegs({
        id: `${chain.symbol}-covered-call`,
        chain,
        strategyType: "Covered Call",
        requiredLevel: 1,
        stance: "income_hedge",
        underlyingShares: ownedContracts * 100,
        legs: [
          {
            id: "leg-1",
            optionType: "call",
            side: "short",
            strike: shortCall.strike,
            premium: shortCall.bid,
            contracts: ownedContracts,
            dte: chain.dte,
            ivPct: shortCall.ivPct,
          },
        ],
        cashRequiredUsd: 0,
        whyFitsRegime: `Backed 100% by ${ownedContracts * 100} local shares held in Portfolio; lowers cost basis by $${shortCall.bid.toFixed(2)}/share.`,
        invalidationAndExit: `Avoid rolling into ex-dividend or earnings dates unless willing to have shares called at $${shortCall.strike.toFixed(2)}.`,
        scenarios: params.scenarios,
        betaAdjustment: params.betaVsSpy,
        riskFreeRatePct: params.riskFreeRatePct,
      });
      if (cc) ideas.push(cc);
    }

    if (shortCall && longPut) {
      const collar = buildIdeaFromLegs({
        id: `${chain.symbol}-collar`,
        chain,
        strategyType: "Collar",
        requiredLevel: 1,
        stance: "defensive",
        underlyingShares: ownedContracts * 100,
        legs: [
          {
            id: "leg-1",
            optionType: "put",
            side: "long",
            strike: longPut.strike,
            premium: longPut.ask,
            contracts: ownedContracts,
            dte: chain.dte,
            ivPct: longPut.ivPct,
          },
          {
            id: "leg-2",
            optionType: "call",
            side: "short",
            strike: shortCall.strike,
            premium: shortCall.bid,
            contracts: ownedContracts,
            dte: chain.dte,
            ivPct: shortCall.ivPct,
          },
        ],
        cashRequiredUsd: Math.max(0, (longPut.ask - shortCall.bid) * 100 * ownedContracts),
        whyFitsRegime: `Protects ${ownedContracts * 100} local shares below $${longPut.strike.toFixed(2)} financed by capping upside above $${shortCall.strike.toFixed(2)}.`,
        invalidationAndExit: `Unwind collar if crash risk score normalizes below 4.0 and credit spreads tighten.`,
        scenarios: params.scenarios,
        betaAdjustment: params.betaVsSpy,
        riskFreeRatePct: params.riskFreeRatePct,
      });
      if (collar) ideas.push(collar);
    }
  }

  // 5. Level 2 ONLY (explicitly gated by Settings confirmation!): Bull Put Credit Spread & Cash-Secured Put
  if (params.effectivePermissionLevel === 2 && params.compositeScore < 7.0) {
    const shortPut = findClosestStrike(chain.puts, spot * 0.93);
    const longPut = findClosestStrike(
      chain.puts.filter((p) => p.strike < (shortPut?.strike ?? spot) * 0.95),
      spot * 0.87
    );
    if (shortPut && longPut && longPut.strike < shortPut.strike) {
      const spread = buildIdeaFromLegs({
        id: `${chain.symbol}-bull-put-credit`,
        chain,
        strategyType: "Bull Put Credit Spread",
        requiredLevel: 2,
        stance: "income_hedge",
        legs: [
          {
            id: "leg-1",
            optionType: "put",
            side: "short",
            strike: shortPut.strike,
            premium: shortPut.bid,
            contracts: 1,
            dte: chain.dte,
            ivPct: shortPut.ivPct,
          },
          {
            id: "leg-2",
            optionType: "put",
            side: "long",
            strike: longPut.strike,
            premium: longPut.ask,
            contracts: 1,
            dte: chain.dte,
            ivPct: longPut.ivPct,
          },
        ],
        cashRequiredUsd: (shortPut.strike - longPut.strike) * 100,
        whyFitsRegime: `Level 2 defined-risk credit spread collecting positive theta while bounding max loss cleanly by long $${longPut.strike.toFixed(2)} wing.`,
        invalidationAndExit: `Exit early at 2x credit received or break below $${shortPut.strike.toFixed(2)} support.`,
        scenarios: params.scenarios,
        betaAdjustment: params.betaVsSpy,
        riskFreeRatePct: params.riskFreeRatePct,
      });
      if (spread) ideas.push(spread);
    }

    if (shortPut && shortPut.strike * 100 <= params.maxRiskPerTradeUsd * 25) {
      const csp = buildIdeaFromLegs({
        id: `${chain.symbol}-cash-secured-put`,
        chain,
        strategyType: "Cash-Secured Put",
        requiredLevel: 2,
        stance: "income_hedge",
        legs: [
          {
            id: "leg-1",
            optionType: "put",
            side: "short",
            strike: shortPut.strike,
            premium: shortPut.bid,
            contracts: 1,
            dte: chain.dte,
            ivPct: shortPut.ivPct,
          },
        ],
        cashRequiredUsd: shortPut.strike * 100 - shortPut.bid * 100,
        whyFitsRegime: `Level 2 cash-secured acquisition entry at $${shortPut.strike.toFixed(2)}; max loss equals full cash reserve minus credit.`,
        invalidationAndExit: `Roll down/out or close before earnings/event risk if fundamental score turns Fragile.`,
        scenarios: params.scenarios,
        betaAdjustment: params.betaVsSpy,
        riskFreeRatePct: params.riskFreeRatePct,
      });
      if (csp) ideas.push(csp);
    }
  }

  return ideas;
}
