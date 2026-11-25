import {
  DEFENSIVE_HEDGE_UNIVERSE,
  OPTIONS_GUARDRAILS,
  resolveFactorWeightsForRisk,
  type FactorWeights,
  type OpportunityRegime,
  type UserRiskProfile,
} from "@/config/opportunities";
import type * as schema from "@/db/schema";
import { invokeJsonLlmPrompt, type LlmCallAuditRecord } from "@/lib/news/classifier";
import type { NewsDashboardPayload } from "@/lib/news/types";
import { loadPromptTemplate } from "@/prompts";

export interface SevenFactorBreakdown {
  quality: number;
  value: number;
  growth: number;
  trend: number;
  safety: number;
  pullback: number;
  catalyst: number;
}

export interface FragilityFlag {
  code:
    | "extreme_valuation"
    | "parabolic_run"
    | "near_earnings"
    | "rising_news_narrative"
    | "high_beta_in_stress";
  label: string;
  severity: "warning" | "high";
}

export interface OpportunityCard {
  ticker: string;
  name: string;
  sector: string;
  price: number;
  compositeFactorScore: number; // 0..100 regime-weighted score
  factors: SevenFactorBreakdown;
  fragilityFlags: FragilityFlag[];
  isCrowdedOrFragile: boolean;
  entryZoneLow: number;
  entryZoneHigh: number;
  invalidationLevel: number;
  targetLevel: number;
  rewardRiskRatio: number;
  suggestedPositionUsd: number;
  suggestedShares: number;
  maxRiskDollars: number;
  nextEarningsDate: string | null;
  daysToEarnings: number | null;
  keyMetrics: {
    forwardPe: number | null;
    evEbitda: number | null;
    fcfYieldPct: number | null;
    operatingMarginPct: number | null;
    roePct: number | null;
    debtToEbitda: number | null;
    revenueGrowthPct: number | null;
    beta: number | null;
    ret12mPct: number | null;
    sma50: number | null;
    sma200: number | null;
    atr14: number | null;
  };
  thesisText: string;
  thesisSource: "deterministic_json" | "gemini" | "anthropic";
  sourceName: string;
  sourceUrl: string;
  asOfDate: string;
  fetchedAtUtc: string;
}

export interface DefensiveIdeaCard {
  ticker: string;
  name: string;
  category: "defensive_equity" | "treasury_cash" | "real_asset" | "broad_hedge";
  role: string;
  price: number | null;
  yieldOrRetLabel: string;
  ret12mPct: number | null;
  beta: number | null;
  maxDrawdown1yPct: number | null;
  sourceName: string;
  asOfDate: string | null;
}

export interface ScreenerResult {
  regime: OpportunityRegime;
  compositeScoreUsed: number;
  factorWeights: FactorWeights;
  weightSummary: string;
  isDefensiveRegime: boolean;
  defensiveBanner: string | null;
  noGoodOpportunitiesMessage: string | null;
  topOpportunities: OpportunityCard[];
  crowdedOrFragile: OpportunityCard[];
  defensiveIdeas: DefensiveIdeaCard[];
  allRankedCount: number;
  thesisAudits: LlmCallAuditRecord[];
}

function clamp(n: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, n));
}

function linearScore(
  val: number | null,
  badAtZero: number,
  greatAt100: number,
  fallback = 45
): number {
  if (val === null || !Number.isFinite(val)) return fallback;
  if (greatAt100 === badAtZero) return fallback;
  const pct = ((val - badAtZero) / (greatAt100 - badAtZero)) * 100;
  return Number(clamp(pct, 0, 100).toFixed(1));
}

function daysUntilDate(isoDate: string | null): number | null {
  if (!isoDate) return null;
  const today = new Date().toISOString().slice(0, 10);
  const diffMs = Date.parse(`${isoDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(diffMs)) return null;
  return Math.round(diffMs / 86_400_000);
}

/**
 * Evaluates the 7 factor scores (0-100 each) cleanly from cached fundamental & technical metrics
 * plus Phase 5 news sentiment/rising-narrative telemetry.
 */
export function scoreEquityFactors(
  row: schema.EquityFundamentalRow,
  newsPayload: NewsDashboardPayload | null
): {
  factors: SevenFactorBreakdown;
  newsTouchCount: number;
  risingNarrativesTouched: string[];
} {
  const opMarginScore = linearScore(row.operatingMarginPct, 5, 38, 48);
  const roeScore = linearScore(row.roePct, 5, 35, 50);
  const fcfScore = linearScore(row.fcfYieldPct, 0, 5.5, 45);
  const quality = Number((opMarginScore * 0.4 + roeScore * 0.35 + fcfScore * 0.25).toFixed(1));

  // Value favors reasonable FCF yield, EV/EBITDA, and Forward P/E; heavily penalizes stretched multiples
  const peScore =
    row.forwardPe !== null
      ? row.forwardPe <= 16
        ? 90
        : linearScore(row.forwardPe, 55, 14, 50)
      : 45;
  const evScore = row.evEbitda !== null ? linearScore(row.evEbitda, 40, 10, 45) : 45;
  const fcfValScore = linearScore(row.fcfYieldPct, 0.2, 6.0, 45);
  const value = Number((peScore * 0.4 + evScore * 0.3 + fcfValScore * 0.3).toFixed(1));

  // Growth
  const revGrowthScore = linearScore(row.revenueGrowthPct, -2, 32, 48);
  const pegBonus = row.pegRatio !== null && row.pegRatio > 0 && row.pegRatio < 1.8 ? 10 : 0;
  const growth = Number(clamp(revGrowthScore + pegBonus).toFixed(1));

  // Trend: price vs 50/200 DMA + healthy 12m momentum
  const price = row.price ?? 0;
  let trendRaw = 40;
  if (row.sma50 && price > 0) {
    trendRaw += price >= row.sma50 ? 20 : -12;
  }
  if (row.sma200 && price > 0) {
    trendRaw += price >= row.sma200 ? 22 : -18;
  }
  if (row.sma50 && row.sma200) {
    trendRaw += row.sma50 > row.sma200 ? 12 : -8;
  }
  if (row.ret12mPct !== null) {
    if (row.ret12mPct > 12 && row.ret12mPct <= 85) trendRaw += 10;
    else if (row.ret12mPct > 120)
      trendRaw += 4; // cap runaway chase credit
    else if (row.ret12mPct < -10) trendRaw -= 10;
  }
  const trend = Number(clamp(trendRaw).toFixed(1));

  // Safety: lower beta, lower debt/EBITDA, lower volatility & milder max drawdown
  const betaScore = linearScore(row.beta ?? 1.0, 1.85, 0.55, 50);
  const levScore = linearScore(row.debtToEbitda ?? 1.2, 4.5, 0.3, 55);
  const volScore = linearScore(row.realizedVol20dPct ?? 24, 52, 12, 50);
  const ddScore = linearScore(Math.abs(row.maxDrawdown1yPct ?? 18), 45, 7, 50);
  const safety = Number(
    (betaScore * 0.3 + levScore * 0.25 + volScore * 0.25 + ddScore * 0.2).toFixed(1)
  );

  // Pullback quality: best when holding primary 200-DMA uptrend while pulling back cleanly 4-16% from 52W high or near 50-DMA
  let pullback = 48;
  if (price > 0 && row.high52w && row.high52w > 0) {
    const offHighPct = ((row.high52w - price) / row.high52w) * 100;
    const above200 = !row.sma200 || price >= row.sma200 * 0.96;
    if (above200 && offHighPct >= 4 && offHighPct <= 16) {
      pullback = 84;
    } else if (above200 && offHighPct > 16 && offHighPct <= 24) {
      pullback = 68;
    } else if (offHighPct < 2.5) {
      pullback = 52; // near highs -> less pullback cushion
    } else {
      pullback = 32; // deep structural breakdown
    }
    if (row.sma50 && price > 0) {
      const dist50Pct = Math.abs((price - row.sma50) / row.sma50) * 100;
      if (dist50Pct <= 3.5) pullback += 10;
    }
  }
  pullback = Number(clamp(pullback).toFixed(1));

  // Catalyst and news: integrates Phase 5 verified story impacts + narrative spikes
  let catalystRaw = 55;
  let newsTouchCount = 0;
  const risingEvents = new Set(
    (newsPayload?.narratives ?? []).filter((n) => n.isRising).map((n) => n.eventType)
  );
  const touchedRising = new Set<string>();

  if (newsPayload) {
    for (const story of newsPayload.stories) {
      const touchesTicker = story.affectedTickers.includes(row.ticker);
      const touchesSector = story.affectedSectors.some(
        (s) =>
          s.toLowerCase().includes(row.sector.toLowerCase()) ||
          (row.sector === "Technology" && s === "Semis")
      );
      if (touchesTicker || touchesSector) {
        newsTouchCount += 1;
        const mult = touchesTicker ? 1.0 : 0.45;
        if (story.directionForEquities > 0) {
          catalystRaw += 8 * story.directionForEquities * mult;
        } else if (story.directionForEquities < 0) {
          catalystRaw += 10 * story.directionForEquities * mult;
        }
        if (risingEvents.has(story.eventType)) {
          touchedRising.add(story.eventLabel);
        }
      }
    }
  }
  const catalyst = Number(clamp(catalystRaw).toFixed(1));

  return {
    factors: { quality, value, growth, trend, safety, pullback, catalyst },
    newsTouchCount,
    risingNarrativesTouched: Array.from(touchedRising),
  };
}

function buildDeterministicFourSentenceThesis(card: {
  ticker: string;
  price: number;
  compositeFactorScore: number;
  factors: SevenFactorBreakdown;
  entryZoneLow: number;
  entryZoneHigh: number;
  invalidationLevel: number;
  targetLevel: number;
  forwardPe: number | null;
  fcfYieldPct: number | null;
  beta: number | null;
  fragilityFlags: FragilityFlag[];
  compositeRiskScore: number;
}): string {
  const valPhrase =
    card.forwardPe !== null
      ? `forward P/E of ${card.forwardPe.toFixed(1)}x`
      : "cached valuation metrics";
  const fcfPhrase =
    card.fcfYieldPct !== null ? ` and FCF yield of ${card.fcfYieldPct.toFixed(1)}%` : "";
  const flagPhrase =
    card.fragilityFlags.length > 0
      ? card.fragilityFlags.map((f) => f.label).join(" and ")
      : "macro credit spreads widening unexpectedly";

  return [
    `${card.ticker} trades at $${card.price.toFixed(2)} with a regime-weighted factor score of ${card.compositeFactorScore.toFixed(1)}/100 under macro composite risk ${card.compositeRiskScore.toFixed(1)}/10.`,
    `Fundamentals reflect Quality ${card.factors.quality.toFixed(0)}/100, Value ${card.factors.value.toFixed(0)}/100 (${valPhrase}${fcfPhrase}), and Safety ${card.factors.safety.toFixed(0)}/100 with 1Y beta ${card.beta?.toFixed(2) ?? "1.00"}.`,
    `Technical structure places the planned entry zone between $${card.entryZoneLow.toFixed(2)} and $${card.entryZoneHigh.toFixed(2)}, targeting $${card.targetLevel.toFixed(2)} with invalidation below $${card.invalidationLevel.toFixed(2)}.`,
    `This could be wrong if ${flagPhrase}, causing a break below the $${card.invalidationLevel.toFixed(2)} stop level.`,
  ].join(" ");
}

/**
 * Validates that an LLM-written 4-sentence thesis respects Prompt 3 rules strictly:
 * includes "This could be wrong if", and invents zero numbers outside the facts JSON.
 */
export function validateThesisAgainstFacts(
  text: string,
  factsJson: Record<string, unknown>
): boolean {
  const cleaned = text.trim();
  if (!cleaned || !/This could be wrong if/i.test(cleaned)) return false;
  const serialized = JSON.stringify(factsJson);
  const allowedNums = new Set((serialized.match(/-?\d+(?:\.\d+)?/g) ?? []).map((n) => Number(n)));
  const candidateNums = cleaned.match(/-?\d+(?:\.\d+)?/g) ?? [];
  for (const raw of candidateNums) {
    const val = Number(raw);
    if (!Number.isFinite(val)) continue;
    // Allow small structural digits like 100 from "/100" if score out of 100, or exact matches
    if (val === 100 || val === 10) continue;
    const matched = Array.from(allowedNums).some((a) => Math.abs(a - val) < 0.15);
    if (!matched) return false;
  }
  return true;
}

/**
 * Executes the complete Phase 6 Equity Opportunity Screener across cached fundamentals,
 * dynamically tilting weights by crash risk and activating Defensive Mode when Composite >= 7.0.
 */
export async function runEquityOpportunityScreener(params: {
  fundamentals: schema.EquityFundamentalRow[];
  watchlistTickers: string[];
  compositeRiskScore: number;
  profile: UserRiskProfile;
  newsPayload: NewsDashboardPayload | null;
  treasury3mYieldPct: number | null;
  allowLlmThesis?: boolean;
  preferredLlmProvider?: "gemini" | "anthropic";
  remainingDailyLlmCalls?: number;
}): Promise<ScreenerResult> {
  const { regime, weights, summary } = resolveFactorWeightsForRisk(params.compositeRiskScore);
  const isDefensiveRegime = params.compositeRiskScore >= 7.0;
  const isSevereStressRegime = params.compositeRiskScore >= 7.5;

  const hedgeTickers = new Set(DEFENSIVE_HEDGE_UNIVERSE.map((d) => d.ticker));
  const watchlistSet = new Set(params.watchlistTickers.map((t) => t.trim().toUpperCase()));
  const equities = params.fundamentals.filter(
    (r) =>
      !hedgeTickers.has(r.ticker) &&
      r.ticker !== "SPY" &&
      r.ticker !== "QQQ" &&
      r.price !== null &&
      r.price > 0
  );

  const scoredCards: OpportunityCard[] = [];

  for (const row of equities) {
    const price = row.price!;
    const { factors, risingNarrativesTouched } = scoreEquityFactors(row, params.newsPayload);

    let weighted =
      factors.quality * weights.quality +
      factors.value * weights.value +
      factors.growth * weights.growth +
      factors.trend * weights.trend +
      factors.safety * weights.safety +
      factors.pullback * weights.pullback +
      factors.catalyst * weights.catalyst;

    // Watchlist tie-breaker slight boost only (never overrides poor fundamentals)
    if (watchlistSet.has(row.ticker)) {
      weighted = Math.min(100, weighted + 1.5);
    }

    const fragilityFlags: FragilityFlag[] = [];
    if (
      (row.forwardPe !== null && row.forwardPe > 42) ||
      (row.evEbitda !== null && row.evEbitda > 28)
    ) {
      fragilityFlags.push({
        code: "extreme_valuation",
        label: `Stretched valuation (${row.forwardPe !== null ? `${row.forwardPe.toFixed(1)}x Fwd P/E` : `${row.evEbitda?.toFixed(1)}x EV/EBITDA`})`,
        severity: row.forwardPe && row.forwardPe > 65 ? "high" : "warning",
      });
    }
    if (row.ret12mPct !== null && row.ret12mPct > 100) {
      fragilityFlags.push({
        code: "parabolic_run",
        label: `Parabolic 12M gain (+${row.ret12mPct.toFixed(0)}%)`,
        severity: "high",
      });
    }
    const daysToEarnings = daysUntilDate(row.nextEarningsDate);
    if (
      daysToEarnings !== null &&
      daysToEarnings >= 0 &&
      daysToEarnings <= OPTIONS_GUARDRAILS.earningsAvoidBufferDays
    ) {
      fragilityFlags.push({
        code: "near_earnings",
        label: `Earnings in ${daysToEarnings}d (${row.nextEarningsDate})`,
        severity: "warning",
      });
    }
    if (risingNarrativesTouched.length > 0) {
      fragilityFlags.push({
        code: "rising_news_narrative",
        label: `Exposed to rising news narrative (${risingNarrativesTouched.join(", ")})`,
        severity: "warning",
      });
    }
    if (isDefensiveRegime && (row.beta ?? 1) > 1.25) {
      fragilityFlags.push({
        code: "high_beta_in_stress",
        label: `High beta (${(row.beta ?? 1).toFixed(2)}x) under High crash risk`,
        severity: "high",
      });
      weighted = Math.max(0, weighted - 18);
    }

    const atr = row.atr14 && row.atr14 > 0 ? row.atr14 : price * 0.022;
    const supportAnchor =
      row.sma50 && row.sma50 < price && row.sma50 >= price * 0.9 ? row.sma50 : price - atr * 1.1;
    const entryZoneLow = Number(Math.max(price * 0.85, supportAnchor - atr * 0.5).toFixed(2));
    const entryZoneHigh = Number(price.toFixed(2));
    const entryMid = (entryZoneLow + entryZoneHigh) / 2;

    const rawStop = Math.min(
      entryZoneLow - atr * 1.8,
      row.sma200 ? Math.min(row.sma200 * 0.985, entryZoneLow - atr) : entryZoneLow - atr * 2
    );
    const invalidationLevel = Number(Math.max(price * 0.65, rawStop).toFixed(2));
    const riskPerShare = Math.max(price * 0.02, entryMid - invalidationLevel);
    const targetLevel = Number((entryMid + riskPerShare * 2.2).toFixed(2));
    const rewardRiskRatio = Number(((targetLevel - entryMid) / riskPerShare).toFixed(2));

    const maxRiskDollars = Number(
      ((params.profile.riskCapitalUsd * params.profile.maxLossPerTradePct) / 100).toFixed(0)
    );
    const rawPosUsd = (maxRiskDollars / riskPerShare) * entryMid;
    const cappedPosUsd = Math.min(rawPosUsd, params.profile.riskCapitalUsd * 0.15);
    const suggestedPositionUsd = Number(cappedPosUsd.toFixed(0));
    const suggestedShares = Math.max(1, Math.floor(cappedPosUsd / entryMid));

    const isCrowdedOrFragile =
      fragilityFlags.some((f) => f.severity === "high") ||
      fragilityFlags.length >= 2 ||
      (row.ret1mPct !== null && row.ret1mPct > 25);

    const baseCard: OpportunityCard = {
      ticker: row.ticker,
      name: row.name,
      sector: row.sector,
      price: Number(price.toFixed(2)),
      compositeFactorScore: Number(weighted.toFixed(1)),
      factors,
      fragilityFlags,
      isCrowdedOrFragile,
      entryZoneLow,
      entryZoneHigh,
      invalidationLevel,
      targetLevel,
      rewardRiskRatio,
      suggestedPositionUsd,
      suggestedShares,
      maxRiskDollars,
      nextEarningsDate: row.nextEarningsDate,
      daysToEarnings,
      keyMetrics: {
        forwardPe: row.forwardPe,
        evEbitda: row.evEbitda,
        fcfYieldPct: row.fcfYieldPct,
        operatingMarginPct: row.operatingMarginPct,
        roePct: row.roePct,
        debtToEbitda: row.debtToEbitda,
        revenueGrowthPct: row.revenueGrowthPct,
        beta: row.beta,
        ret12mPct: row.ret12mPct,
        sma50: row.sma50,
        sma200: row.sma200,
        atr14: row.atr14,
      },
      thesisText: "",
      thesisSource: "deterministic_json",
      sourceName: row.sourceName,
      sourceUrl: row.sourceUrl ?? `https://finance.yahoo.com/quote/${row.ticker}`,
      asOfDate: row.asOfDate,
      fetchedAtUtc: row.fetchedAtUtc,
    };

    baseCard.thesisText = buildDeterministicFourSentenceThesis({
      ticker: baseCard.ticker,
      price: baseCard.price,
      compositeFactorScore: baseCard.compositeFactorScore,
      factors: baseCard.factors,
      entryZoneLow: baseCard.entryZoneLow,
      entryZoneHigh: baseCard.entryZoneHigh,
      invalidationLevel: baseCard.invalidationLevel,
      targetLevel: baseCard.targetLevel,
      forwardPe: baseCard.keyMetrics.forwardPe,
      fcfYieldPct: baseCard.keyMetrics.fcfYieldPct,
      beta: baseCard.keyMetrics.beta,
      fragilityFlags: baseCard.fragilityFlags,
      compositeRiskScore: params.compositeRiskScore,
    });

    scoredCards.push(baseCard);
  }

  scoredCards.sort((a, b) => b.compositeFactorScore - a.compositeFactorScore);

  const crowdedOrFragile = scoredCards.filter((c) => c.isCrowdedOrFragile).slice(0, 8);

  let topOpportunities: OpportunityCard[] = [];
  let noGoodOpportunitiesMessage: string | null = null;
  let defensiveBanner: string | null = null;

  if (isSevereStressRegime) {
    // High/Severe simulated or live crash regime (>= 7.5): explicitly withhold long equity picks
    topOpportunities = [];
    defensiveBanner = `Defensive Regime Active (Composite Risk ${params.compositeRiskScore.toFixed(1)}/10). High crash risk triggers capital preservation mode.`;
    noGoodOpportunitiesMessage =
      "No good long equity opportunities right now — defensive regime active. Favor T-bills (SGOV/SHY), quality defensives (XLP/XLV), gold (GLD), and defined-risk hedges.";
  } else if (isDefensiveRegime) {
    topOpportunities = scoredCards
      .filter(
        (c) =>
          !c.isCrowdedOrFragile &&
          c.compositeFactorScore >= 64 &&
          c.factors.safety >= 62 &&
          (c.keyMetrics.beta ?? 1) <= 1.05
      )
      .slice(0, 6);
    defensiveBanner = `Defensive Tilt Active (Composite Risk ${params.compositeRiskScore.toFixed(1)}/10). Factor weights shifted toward Quality (30%), Safety (28%), and Value (24%); high-beta stocks excluded.`;
    if (topOpportunities.length === 0) {
      noGoodOpportunitiesMessage =
        "No good long equity opportunities pass the High-Risk Quality/Safety hurdle right now — see Defensive & Hedge Ideas below.";
    }
  } else {
    topOpportunities = scoredCards.filter((c) => !c.isCrowdedOrFragile).slice(0, 10);
    if (topOpportunities.length === 0) {
      topOpportunities = scoredCards.slice(0, 10);
    }
  }

  // Optional LLM 4-sentence thesis polish for top 3 cards only when key & daily budget are available
  const thesisAudits: LlmCallAuditRecord[] = [];
  const provider = params.preferredLlmProvider ?? "gemini";
  const hasKey =
    provider === "gemini"
      ? Boolean(process.env.GEMINI_API_KEY?.trim())
      : Boolean(process.env.ANTHROPIC_API_KEY?.trim());

  if (
    params.allowLlmThesis &&
    hasKey &&
    (params.remainingDailyLlmCalls ?? 0) >= 1 &&
    topOpportunities.length > 0
  ) {
    const promptTemplate = loadPromptTemplate("opportunity-thesis");
    let budget = Math.min(3, params.remainingDailyLlmCalls ?? 0);
    for (const card of topOpportunities.slice(0, 3)) {
      if (budget <= 0) break;
      const factsJson = {
        ticker: card.ticker,
        price: card.price,
        compositeRiskScore: params.compositeRiskScore,
        compositeFactorScore: card.compositeFactorScore,
        factors: card.factors,
        forwardPe: card.keyMetrics.forwardPe,
        fcfYieldPct: card.keyMetrics.fcfYieldPct,
        beta: card.keyMetrics.beta,
        entryZoneLow: card.entryZoneLow,
        entryZoneHigh: card.entryZoneHigh,
        invalidationLevel: card.invalidationLevel,
        targetLevel: card.targetLevel,
        fragility: card.fragilityFlags.map((f) => f.label),
      };
      const res = await invokeJsonLlmPrompt({
        provider,
        systemPrompt: promptTemplate,
        userPrompt: `Facts JSON:\n${JSON.stringify(factsJson, null, 2)}`,
        purpose: "opportunity_thesis",
        expectJson: false,
      });
      budget -= 1;
      if (res.ok && validateThesisAgainstFacts(res.text, factsJson)) {
        card.thesisText = res.text.trim();
        card.thesisSource = provider;
        thesisAudits.push({ ...res.audit, validationStatus: "valid" });
      } else {
        thesisAudits.push({
          ...res.audit,
          validationStatus: "fallback_used",
          errorMessage: res.ok
            ? "Rejected unverified number or missing clause"
            : (res.error ?? null),
        });
      }
    }
  }

  // Defensive ETF / T-bill / Gold / TIPS sleeve
  const byTicker = new Map(params.fundamentals.map((r) => [r.ticker, r]));
  const defensiveIdeas: DefensiveIdeaCard[] = DEFENSIVE_HEDGE_UNIVERSE.map((d) => {
    const cached = byTicker.get(d.ticker);
    let yieldOrRetLabel = "Yield data pending refresh";
    if (d.category === "treasury_cash" && params.treasury3mYieldPct !== null) {
      yieldOrRetLabel = `3M T-bill benchmark ~${params.treasury3mYieldPct.toFixed(2)}%`;
    } else if (cached?.fcfYieldPct !== null && cached?.fcfYieldPct !== undefined) {
      yieldOrRetLabel = `Dist/Earnings yield ~${cached.fcfYieldPct.toFixed(2)}%`;
    } else if (cached?.ret12mPct !== null && cached?.ret12mPct !== undefined) {
      yieldOrRetLabel = `12M return ${cached.ret12mPct >= 0 ? "+" : ""}${cached.ret12mPct.toFixed(1)}%`;
    }
    return {
      ticker: d.ticker,
      name: d.name,
      category: d.category,
      role: d.role,
      price: cached?.price ?? null,
      yieldOrRetLabel,
      ret12mPct: cached?.ret12mPct ?? null,
      beta: cached?.beta ?? null,
      maxDrawdown1yPct: cached?.maxDrawdown1yPct ?? null,
      sourceName: cached?.sourceName ?? "FRED / Yahoo Finance",
      asOfDate: cached?.asOfDate ?? null,
    };
  });

  return {
    regime,
    compositeScoreUsed: Number(params.compositeRiskScore.toFixed(2)),
    factorWeights: weights,
    weightSummary: summary,
    isDefensiveRegime,
    defensiveBanner,
    noGoodOpportunitiesMessage,
    topOpportunities,
    crowdedOrFragile,
    defensiveIdeas,
    allRankedCount: equities.length,
    thesisAudits,
  };
}
