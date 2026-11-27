import {
  RISK_CATEGORY_METAS,
  RISK_INDICATORS,
  type RiskCategoryId,
  type RiskDirection,
  type RiskIndicatorConfig,
} from "@/config/indicators";
import type { ManualValuationInputs } from "@/lib/ingestion/store";
import { computeIndicatorSeries, type SeriesPointLite } from "@/lib/risk/indicators-compute";
import { BALANCED_WEIGHTS, type CategoryWeights } from "@/lib/risk/weights";

export type RiskBandName = "Low" | "Moderate" | "Elevated" | "High" | "Severe";

export interface RiskBandInfo {
  name: RiskBandName;
  minScore: number;
  maxScore: number;
  summary: string;
}

export interface ScoredIndicatorDetail {
  id: string;
  label: string;
  category: RiskCategoryId;
  usedSeriesId: string;
  usedSourceNote?: string;
  unit: string;
  direction: RiskDirection;
  value: number | null;
  asOfUtc: string | null;
  change1d: number | null;
  change1w: number | null;
  warning: number;
  danger: number;
  percentileRisk: number | null; // 0..1 oriented so 1 = most dangerous
  thresholdScore: number | null; // 0 below warning, 0.5 at warning, 1 at danger
  velocityChange: number | null;
  velocityPercentile: number | null;
  velocityAddon: number; // 0..0.15 when in worst decile
  rawRisk01: number | null; // 0..1 capped
  baseWeightInCategory: number;
  normalizedWeightInCategory: number; // sums to 1 across available indicators in category
  contributionPts: number; // exact contribution to composite (before confluence/relief)
  isFresh: boolean;
  isAvailable: boolean;
  statusReason: string;
  explain: string;
}

export interface ScoredCategoryDetail {
  id: RiskCategoryId;
  label: string;
  baseWeightPct: number;
  effectiveWeightPct: number; // halved if <50% fresh, then renormalized across active categories
  lowConfidence: boolean;
  freshCount: number;
  availableCount: number;
  totalCount: number;
  score10: number | null; // 0..10 (Quant)
  newsDeltaPts?: number; // Capped within [-1.5, +1.5]
  weightedContributionPts: number; // (effectiveWeightPct / 100) * score10
  indicators: ScoredIndicatorDetail[];
}

export interface CompositeRiskResult {
  asOfDate: string;
  capturedAtUtc: string;
  rawWeightedComposite: number;
  confluenceAdj: number;
  reliefAdj: number;
  quantScore: number;
  newsOverlay: number;
  quantSignalAdj?: number;
  compositeScore: number;
  band: RiskBandInfo;
  highCategoriesCount: number; // >= 7
  lowCategoriesCount: number; // <= 4
  categories: ScoredCategoryDetail[];
  indicators: ScoredIndicatorDetail[];
  weightsUsed: CategoryWeights;
}

export function classifyRiskBand(score: number): RiskBandInfo {
  if (score < 3) {
    return {
      name: "Low",
      minScore: 0,
      maxScore: 3,
      summary: "Broad macro, credit, trend, and volatility metrics look calm.",
    };
  }
  if (score < 5) {
    return {
      name: "Moderate",
      minScore: 3,
      maxScore: 5,
      summary: "Normal background market risk with isolated stretched areas.",
    };
  }
  if (score < 7) {
    return {
      name: "Elevated",
      minScore: 5,
      maxScore: 7,
      summary: "Multiple stress pillars active; merit tighter position sizing and hedges.",
    };
  }
  if (score < 8.5) {
    return {
      name: "High",
      minScore: 7,
      maxScore: 8.5,
      summary: "Widespread systemic fragility across credit, volatility, and trend.",
    };
  }
  return {
    name: "Severe",
    minScore: 8.5,
    maxScore: 10,
    summary: "Crisis-grade stress cluster; capital preservation takes priority.",
  };
}

/**
 * Compute oriented percentile rank in [0, 1] using mid-rank so ties stay symmetric.
 * Returns 1 when current value is at the most dangerous end of its historical lookback.
 */
export function computeOrientedPercentile(
  historyValues: number[],
  currentValue: number,
  direction: RiskDirection
): number {
  if (historyValues.length <= 1) return 0.5;
  let below = 0;
  let equal = 0;
  for (const val of historyValues) {
    if (val < currentValue) below += 1;
    else if (val === currentValue) equal += 1;
  }
  const rawPct = (below + 0.5 * equal) / historyValues.length;
  const oriented = direction === "higher_riskier" ? rawPct : 1 - rawPct;
  return Math.max(0, Math.min(1, oriented));
}

/**
 * SPEC 2.4 threshold rule:
 * 0 on the safe side of warning, 0.5 at warning, 1.0 at danger, linear in between.
 */
export function computeThresholdScore(
  value: number,
  warning: number,
  danger: number,
  direction: RiskDirection
): number {
  if (direction === "higher_riskier") {
    if (value < warning) return 0;
    if (value >= danger) return 1;
    if (danger === warning) return 1;
    return 0.5 + 0.5 * ((value - warning) / (danger - warning));
  }
  // lower_riskier: calm when value > warning, stressed at <= warning toward <= danger
  if (value > warning) return 0;
  if (value <= danger) return 1;
  if (warning === danger) return 1;
  return 0.5 + 0.5 * ((warning - value) / (warning - danger));
}

/**
 * Velocity add-on (SPEC 2.4):
 * Uses 5-step change for daily series and 1-step change for weekly/monthly/quarterly series.
 * If the latest adverse move sits in the worst decile (>= 0.90 percentile) of historical moves
 * (with at least 20 historical diffs), add linearly from 0 (at 90th) up to +0.15 (at 100th).
 */
export function computeVelocityAddon(
  values: number[],
  cadence: RiskIndicatorConfig["cadence"],
  direction: RiskDirection
): {
  velocityChange: number | null;
  velocityPercentile: number | null;
  velocityAddon: number;
} {
  const step = cadence === "daily" ? 5 : 1;
  if (values.length <= step) {
    return { velocityChange: null, velocityPercentile: null, velocityAddon: 0 };
  }

  const rawDiffs: number[] = [];
  for (let i = step; i < values.length; i += 1) {
    rawDiffs.push(values[i]! - values[i - step]!);
  }
  const latestRawDiff = rawDiffs.at(-1)!;

  if (rawDiffs.length < 20) {
    return {
      velocityChange: Math.round(latestRawDiff * 1000) / 1000,
      velocityPercentile: null,
      velocityAddon: 0,
    };
  }

  const orientedDiffs = rawDiffs.map((d) => (direction === "higher_riskier" ? d : -d));
  const latestOriented = orientedDiffs.at(-1)!;
  const pct = computeOrientedPercentile(orientedDiffs, latestOriented, "higher_riskier");

  const addon = pct >= 0.9 ? Math.min(0.15, ((pct - 0.9) / 0.1) * 0.15) : 0;
  return {
    velocityChange: Math.round(latestRawDiff * 1000) / 1000,
    velocityPercentile: Math.round(pct * 1000) / 1000,
    velocityAddon: Math.round(addon * 10_000) / 10_000,
  };
}

export function normalizeIndicatorValue(input: {
  historyValues: number[];
  currentValue: number;
  warning: number;
  danger: number;
  direction: RiskDirection;
  cadence: RiskIndicatorConfig["cadence"];
}): {
  percentileRisk: number;
  thresholdScore: number;
  velocityChange: number | null;
  velocityPercentile: number | null;
  velocityAddon: number;
  rawRisk01: number;
} {
  const percentileRisk = computeOrientedPercentile(
    input.historyValues,
    input.currentValue,
    input.direction
  );
  const thresholdScore = computeThresholdScore(
    input.currentValue,
    input.warning,
    input.danger,
    input.direction
  );
  const baseRisk = 0.7 * percentileRisk + 0.3 * thresholdScore;
  const velocity = computeVelocityAddon(input.historyValues, input.cadence, input.direction);
  const rawRisk01 = Math.min(1, Math.max(0, baseRisk + velocity.velocityAddon));

  return {
    percentileRisk: Math.round(percentileRisk * 10_000) / 10_000,
    thresholdScore: Math.round(thresholdScore * 10_000) / 10_000,
    velocityChange: velocity.velocityChange,
    velocityPercentile: velocity.velocityPercentile,
    velocityAddon: velocity.velocityAddon,
    rawRisk01: Math.round(rawRisk01 * 10_000) / 10_000,
  };
}

function sliceHistoryWindow(points: SeriesPointLite[], lookbackYears: number): SeriesPointLite[] {
  if (points.length === 0) return points;
  const latestMs = Date.parse(points.at(-1)!.observedAt);
  const cutoffIso = new Date(latestMs - lookbackYears * 365.25 * 86_400_000).toISOString();
  const sliced = points.filter((p) => p.observedAt >= cutoffIso);
  return sliced.length > 0 ? sliced : points;
}

/**
 * Pure composite risk calculation matching SPEC.md Section 2.4 verbatim.
 * Separated from DB I/O so unit tests and historical replays can run deterministically.
 */
export function computeCompositeRiskFromSeriesMap(
  pointsMap: Map<string, Array<{ observedAt: string; value: number }>>,
  options?: {
    weights?: CategoryWeights;
    manualValuation?: ManualValuationInputs;
    asOfDate?: string;
    nowMs?: number;
    newsOverlay?: number;
    categoryNewsAdjustments?: Partial<Record<RiskCategoryId, number>>;
    quantSignalAdj?: number;
  }
): CompositeRiskResult {
  const weightsUsed: CategoryWeights = options?.weights
    ? { ...options.weights }
    : { ...BALANCED_WEIGHTS };
  const asOfDate = options?.asOfDate ?? new Date().toISOString().slice(0, 10);
  const refNowMs =
    options?.nowMs ??
    (options?.asOfDate ? Date.parse(`${options.asOfDate.slice(0, 10)}T23:59:59.000Z`) : Date.now());
  const newsOverlay = Math.max(-0.75, Math.min(0.75, options?.newsOverlay ?? 0));
  const quantSignalAdj =
    Math.round(Math.max(-0.5, Math.min(0.5, options?.quantSignalAdj ?? 0)) * 100) / 100;

  const rawByCategory = new Map<RiskCategoryId, ScoredIndicatorDetail[]>();
  for (const meta of RISK_CATEGORY_METAS) {
    rawByCategory.set(meta.id, []);
  }

  for (const config of RISK_INDICATORS) {
    const computed = computeIndicatorSeries(config, pointsMap, {
      manualValuation: options?.manualValuation,
      asOfDate: options?.asOfDate,
    });
    const pts = computed.points;
    const latest = pts.at(-1);

    if (!latest || !Number.isFinite(latest.value)) {
      rawByCategory.get(config.category)!.push({
        id: config.id,
        label: config.label,
        category: config.category,
        usedSeriesId: computed.usedSeriesId,
        usedSourceNote: computed.usedSourceNote,
        unit: config.unit,
        direction: config.direction,
        value: null,
        asOfUtc: null,
        change1d: null,
        change1w: null,
        warning: config.warning,
        danger: config.danger,
        percentileRisk: null,
        thresholdScore: null,
        velocityChange: null,
        velocityPercentile: null,
        velocityAddon: 0,
        rawRisk01: null,
        baseWeightInCategory: config.weightWithinCategory,
        normalizedWeightInCategory: 0,
        contributionPts: 0,
        isFresh: false,
        isAvailable: false,
        statusReason: "Missing series observations; dropped and renormalized within category.",
        explain: config.explain,
      });
      continue;
    }

    const latestMs = Date.parse(latest.observedAt);
    const ageHours = Math.max(0, (refNowMs - latestMs) / 3_600_000);
    const isFresh = ageHours <= config.staleAfterHours;

    const windowed = sliceHistoryWindow(pts, config.percentileLookbackYears);
    const historyValues = windowed.map((p) => p.value);

    const norm = normalizeIndicatorValue({
      historyValues,
      currentValue: latest.value,
      warning: config.warning,
      danger: config.danger,
      direction: config.direction,
      cadence: config.cadence,
    });

    const prev1 = pts.length >= 2 ? pts.at(-2)!.value : null;
    const prev1wTarget = latestMs - 7 * 86_400_000;
    let prev1w: number | null = null;
    for (let i = pts.length - 2; i >= 0; i -= 1) {
      if (Date.parse(pts[i]!.observedAt) <= prev1wTarget) {
        prev1w = pts[i]!.value;
        break;
      }
    }

    rawByCategory.get(config.category)!.push({
      id: config.id,
      label: config.label,
      category: config.category,
      usedSeriesId: computed.usedSeriesId,
      usedSourceNote: computed.usedSourceNote,
      unit: config.unit,
      direction: config.direction,
      value: Math.round(latest.value * 10_000) / 10_000,
      asOfUtc: latest.observedAt,
      change1d: prev1 === null ? null : Math.round((latest.value - prev1) * 10_000) / 10_000,
      change1w: prev1w === null ? null : Math.round((latest.value - prev1w) * 10_000) / 10_000,
      warning: config.warning,
      danger: config.danger,
      percentileRisk: norm.percentileRisk,
      thresholdScore: norm.thresholdScore,
      velocityChange: norm.velocityChange,
      velocityPercentile: norm.velocityPercentile,
      velocityAddon: norm.velocityAddon,
      rawRisk01: norm.rawRisk01,
      baseWeightInCategory: config.weightWithinCategory,
      normalizedWeightInCategory: 0,
      contributionPts: 0,
      isFresh,
      isAvailable: true,
      statusReason: isFresh
        ? "Fresh"
        : `Stale (${Math.round(ageHours)}h > ${config.staleAfterHours}h)`,
      explain: config.explain,
    });
  }

  // First pass: category internal normalization + low-confidence halving
  const preliminaryCategories: Array<ScoredCategoryDetail & { unnormalizedEffWeight: number }> =
    RISK_CATEGORY_METAS.map((meta) => {
      const inds = rawByCategory.get(meta.id) ?? [];
      const available = inds.filter((i) => i.isAvailable && i.rawRisk01 !== null);
      const freshCount = inds.filter((i) => i.isAvailable && i.isFresh).length;
      const totalCount = inds.length;
      const availableCount = available.length;

      const lowConfidence = totalCount > 0 && freshCount / totalCount < 0.5;
      const baseWeightPct = weightsUsed[meta.id] ?? meta.defaultWeight;

      if (availableCount === 0) {
        return {
          id: meta.id,
          label: meta.label,
          baseWeightPct,
          effectiveWeightPct: 0,
          lowConfidence: true,
          freshCount,
          availableCount,
          totalCount,
          score10: null,
          weightedContributionPts: 0,
          indicators: inds,
          unnormalizedEffWeight: 0,
        };
      }

      const rawIndWeightSum = available.reduce((acc, i) => acc + i.baseWeightInCategory, 0);
      let catRisk01 = 0;
      for (const ind of available) {
        const w =
          rawIndWeightSum > 0 ? ind.baseWeightInCategory / rawIndWeightSum : 1 / availableCount;
        ind.normalizedWeightInCategory = Math.round(w * 10_000) / 10_000;
        catRisk01 += w * (ind.rawRisk01 ?? 0);
      }

      const score10 = Math.round(catRisk01 * 10 * 1000) / 1000;
      const unnormalizedEffWeight = lowConfidence ? baseWeightPct * 0.5 : baseWeightPct;

      return {
        id: meta.id,
        label: meta.label,
        baseWeightPct,
        effectiveWeightPct: 0,
        lowConfidence,
        freshCount,
        availableCount,
        totalCount,
        score10,
        weightedContributionPts: 0,
        indicators: inds,
        unnormalizedEffWeight,
      };
    });

  const activeEffWeightSum = preliminaryCategories.reduce(
    (acc, c) => acc + (c.score10 !== null ? c.unnormalizedEffWeight : 0),
    0
  );

  let rawWeightedComposite = 0;
  let highCategoriesCount = 0;
  let lowCategoriesCount = 0;

  const categories: ScoredCategoryDetail[] = preliminaryCategories.map((c) => {
    if (c.score10 === null || activeEffWeightSum <= 0) {
      return {
        id: c.id,
        label: c.label,
        baseWeightPct: c.baseWeightPct,
        effectiveWeightPct: 0,
        lowConfidence: c.lowConfidence,
        freshCount: c.freshCount,
        availableCount: c.availableCount,
        totalCount: c.totalCount,
        score10: c.score10,
        weightedContributionPts: 0,
        indicators: c.indicators,
      };
    }

    const effectiveWeightPct = (c.unnormalizedEffWeight / activeEffWeightSum) * 100;
    const weightedContributionPts = (effectiveWeightPct / 100) * c.score10;
    rawWeightedComposite += weightedContributionPts;

    if (c.score10 >= 7) highCategoriesCount += 1;
    if (c.score10 <= 4) lowCategoriesCount += 1;

    for (const ind of c.indicators) {
      if (ind.isAvailable && ind.rawRisk01 !== null) {
        ind.contributionPts =
          Math.round(
            (effectiveWeightPct / 100) *
              ind.normalizedWeightInCategory *
              ind.rawRisk01 *
              10 *
              10_000
          ) / 10_000;
      }
    }

    const rawCatAdj = options?.categoryNewsAdjustments?.[c.id] ?? 0;
    const boundedCatAdj = Math.round(Math.max(-1.5, Math.min(1.5, rawCatAdj)) * 100) / 100;

    return {
      id: c.id,
      label: c.label,
      baseWeightPct: c.baseWeightPct,
      effectiveWeightPct: Math.round(effectiveWeightPct * 100) / 100,
      lowConfidence: c.lowConfidence,
      freshCount: c.freshCount,
      availableCount: c.availableCount,
      totalCount: c.totalCount,
      score10: Math.round(c.score10 * 100) / 100,
      newsDeltaPts: boundedCatAdj,
      weightedContributionPts: Math.round(weightedContributionPts * 10_000) / 10_000,
      indicators: c.indicators,
    };
  });

  // SPEC 2.4 confluence and relief adjustments
  const confluenceAdj = highCategoriesCount >= 6 ? 1.0 : highCategoriesCount >= 4 ? 0.5 : 0;
  const reliefAdj = lowCategoriesCount >= 6 ? -0.5 : 0;

  const quantScore = Math.max(
    0,
    Math.min(10, Math.round((rawWeightedComposite + confluenceAdj + reliefAdj) * 100) / 100)
  );
  const compositeScore = Math.max(
    0,
    Math.min(10, Math.round((quantScore + newsOverlay + quantSignalAdj) * 100) / 100)
  );

  return {
    asOfDate,
    capturedAtUtc: new Date().toISOString(),
    rawWeightedComposite: Math.round(rawWeightedComposite * 1000) / 1000,
    confluenceAdj,
    reliefAdj,
    quantScore,
    newsOverlay,
    quantSignalAdj,
    compositeScore,
    band: classifyRiskBand(compositeScore),
    highCategoriesCount,
    lowCategoriesCount,
    categories,
    indicators: categories.flatMap((c) => c.indicators),
    weightsUsed,
  };
}
