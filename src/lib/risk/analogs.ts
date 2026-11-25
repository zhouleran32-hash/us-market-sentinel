import {
  buildCausalCoreFeatures,
  CORE_INDICATOR_SPECS,
  evaluateCoreAtDate,
  type SeriesPointLite,
} from "@/lib/risk/core-model";

export interface ForwardHorizonStats {
  horizonLabel: "1M" | "3M" | "6M" | "12M";
  horizonTd: number;
  count: number;
  medianReturnPct: number | null;
  p25ReturnPct: number | null;
  p75ReturnPct: number | null;
  p10ReturnPct: number | null;
  p90ReturnPct: number | null;
  negativeReturnSharePct: number | null;
  medianMaxDrawdownPct: number | null;
  worstMaxDrawdownPct: number | null;
  shareDrop10Pct: number | null;
  shareDrop20Pct: number | null;
}

export interface AnalogMatchSummary {
  rank: number;
  date: string;
  similarityPct: number;
  distance: number;
  activeFeaturesUsed: number;
  closestMatches: string[];
  biggestDifferences: string[];
  forwardReturns: {
    "1M": number | null;
    "3M": number | null;
    "6M": number | null;
    "12M": number | null;
  };
  forwardMaxDrawdowns: {
    "1M": number | null;
    "3M": number | null;
    "6M": number | null;
    "12M": number | null;
  };
  rebasedPath: Array<{ stepTd: number; date: string; value: number }>;
}

export interface AnalogReport {
  asOfDate: string;
  analogCount: number;
  minSpacingTradingDays: number;
  candidatePoolCount: number;
  forwardStats: ForwardHorizonStats[];
  topAnalogs: AnalogMatchSummary[]; // Top 5 with rebased-to-100 forward paths
  allAnalogs: Omit<AnalogMatchSummary, "rebasedPath">[]; // Top 20 full table
  summaryNarrative: string;
}

function quantileSorted(sorted: number[], q: number): number | null {
  if (sorted.length === 0) return null;
  const pos = q * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(sorted.length - 1, Math.ceil(pos));
  const frac = pos - lo;
  return Math.round((sorted[lo]! * (1 - frac) + sorted[hi]! * frac) * 100) / 100;
}

function measureForwardWindow(
  spx: SeriesPointLite[],
  startIdx: number,
  horizonTd: number
): { returnPct: number | null; maxDrawdownPct: number | null } {
  if (startIdx + horizonTd >= spx.length) {
    return { returnPct: null, maxDrawdownPct: null };
  }
  const startPrice = spx[startIdx]!.value;
  if (startPrice <= 0) return { returnPct: null, maxDrawdownPct: null };

  const endPrice = spx[startIdx + horizonTd]!.value;
  const returnPct = Math.round((endPrice / startPrice - 1) * 100 * 100) / 100;

  let peak = startPrice;
  let worstDd = 0;
  for (let j = startIdx + 1; j <= startIdx + horizonTd; j += 1) {
    const val = spx[j]!.value;
    if (val > peak) peak = val;
    const dd = (1 - val / peak) * 100;
    if (dd > worstDd) worstDd = dd;
  }

  return {
    returnPct,
    maxDrawdownPct: Math.round(worstDd * 100) / 100,
  };
}

/**
 * Expanding-window z-score computation (zero look-ahead):
 * Computes causal raw value + causal mean & std exclusively using prefix [0..idx].
 */
function buildCausalExpandingZMap(
  series: SeriesPointLite[]
): Map<string, { value: number; z: number }> {
  const out = new Map<string, { value: number; z: number }>();
  let count = 0;
  let mean = 0;
  let m2 = 0;

  for (const pt of series) {
    count += 1;
    const delta = pt.value - mean;
    mean += delta / count;
    const delta2 = pt.value - mean;
    m2 += delta * delta2;

    if (count >= 12) {
      const variance = m2 / (count - 1);
      const std = Math.sqrt(Math.max(variance, 1e-8));
      const z = Math.max(-4, Math.min(4, (pt.value - mean) / std));
      out.set(pt.observedAt.slice(0, 10), { value: pt.value, z });
    }
  }

  return out;
}

function getLatestExpandingZAtDate(
  sortedDates: Array<{ date: string; value: number; z: number }>,
  dateIso: string
): { value: number; z: number } | null {
  let lo = 0;
  let hi = sortedDates.length - 1;
  let best: { value: number; z: number } | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (sortedDates[mid]!.date <= dateIso) {
      best = sortedDates[mid]!;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

/**
 * Build Top 20 Historical Analogs (default, 10..30) via weighted Euclidean distance over
 * strictly expanding-window z-scores, enforcing a >= 60 trading-day separation between analogs.
 */
export function computeAnalogReport(
  pointsMap: Map<string, SeriesPointLite[]>,
  options?: {
    targetAnalogCount?: number;
    minSpacingTradingDays?: number;
    startDate?: string;
    evalDateOverride?: string;
  }
): AnalogReport {
  const targetCount = Math.max(10, Math.min(30, options?.targetAnalogCount ?? 20));
  const minSpacingTd = options?.minSpacingTradingDays ?? 60;
  const startDate = options?.startDate ?? "1977-01-07";

  const vectors = buildCausalCoreFeatures(pointsMap);
  const spx = vectors.spxDaily;
  const emptyStats: ForwardHorizonStats[] = (
    [
      { horizonLabel: "1M", horizonTd: 21 },
      { horizonLabel: "3M", horizonTd: 63 },
      { horizonLabel: "6M", horizonTd: 126 },
      { horizonLabel: "12M", horizonTd: 252 },
    ] as const
  ).map((h) => ({
    ...h,
    count: 0,
    medianReturnPct: null,
    p25ReturnPct: null,
    p75ReturnPct: null,
    p10ReturnPct: null,
    p90ReturnPct: null,
    negativeReturnSharePct: null,
    medianMaxDrawdownPct: null,
    worstMaxDrawdownPct: null,
    shareDrop10Pct: null,
    shareDrop20Pct: null,
  }));

  if (spx.length < 150) {
    return {
      asOfDate: new Date().toISOString().slice(0, 10),
      analogCount: 0,
      minSpacingTradingDays: minSpacingTd,
      candidatePoolCount: 0,
      forwardStats: emptyStats,
      topAnalogs: [],
      allAnalogs: [],
      summaryNarrative: "Insufficient S&P 500 historical length to compute historical analogs.",
    };
  }

  const evalDate = options?.evalDateOverride ?? spx.at(-1)!.observedAt.slice(0, 10);
  // Precompute strictly causal expanding z-scores for every Core feature
  const zSortedByFeature: Record<string, Array<{ date: string; value: number; z: number }>> = {};
  for (const spec of CORE_INDICATOR_SPECS) {
    const series = (vectors.byId[spec.id] ?? []).filter(
      (p) => p.observedAt.slice(0, 10) <= evalDate
    );
    const zMap = buildCausalExpandingZMap(series);
    zSortedByFeature[spec.id] = Array.from(zMap.entries())
      .map(([date, obj]) => ({ date, ...obj }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  // Evaluate Today's z-vector (using strictly <= evalDate expanding statistics)
  const todayZ: Record<string, { value: number; z: number } | null> = {};
  for (const spec of CORE_INDICATOR_SPECS) {
    todayZ[spec.id] = getLatestExpandingZAtDate(zSortedByFeature[spec.id] ?? [], evalDate);
  }
  const todayEval = evaluateCoreAtDate(vectors, evalDate);

  // Exclude the most recent 63 trading days so analogs have genuine forward outcomes and aren't today itself
  const maxCandIdx = spx.length - 64;
  interface RawCandidate {
    spxIdx: number;
    date: string;
    distance: number;
    similarityPct: number;
    activeFeaturesUsed: number;
    closestMatches: string[];
    biggestDifferences: string[];
  }

  const candidates: RawCandidate[] = [];
  for (let idx = 0; idx <= maxCandIdx; idx += 5) {
    const d = spx[idx]!.observedAt.slice(0, 10);
    if (d < startDate) continue;

    let weightedSqSum = 0;
    let weightSum = 0;
    let activeCount = 0;
    const perFeatureGaps: Array<{ label: string; gapAbs: number; candVal: number; unit: string }> =
      [];

    for (const spec of CORE_INDICATOR_SPECS) {
      const tz = todayZ[spec.id];
      const cz = getLatestExpandingZAtDate(zSortedByFeature[spec.id] ?? [], d);
      if (!tz || !cz) continue;

      const dz = tz.z - cz.z;
      weightedSqSum += spec.weight * dz * dz;
      weightSum += spec.weight;
      activeCount += 1;
      perFeatureGaps.push({
        label: spec.label,
        gapAbs: Math.abs(dz),
        candVal: cz.value,
        unit: spec.unit,
      });
    }

    if (activeCount < 6 || weightSum <= 0) continue;

    const avgSqDist = weightedSqSum / weightSum;
    const distance = Math.sqrt(avgSqDist);
    const similarityPct = Math.round(Math.exp(-0.5 * avgSqDist) * 1000) / 10;

    perFeatureGaps.sort((a, b) => a.gapAbs - b.gapAbs);
    const closestMatches = perFeatureGaps
      .slice(0, 2)
      .map((f) => `${f.label} (${f.candVal.toFixed(1)} ${f.unit})`);
    const biggestDifferences = perFeatureGaps
      .slice(-2)
      .reverse()
      .map((f) => `${f.label} (${f.candVal.toFixed(1)} ${f.unit})`);

    candidates.push({
      spxIdx: idx,
      date: d,
      distance: Math.round(distance * 1000) / 1000,
      similarityPct,
      activeFeaturesUsed: activeCount,
      closestMatches,
      biggestDifferences,
    });
  }

  candidates.sort((a, b) => a.distance - b.distance);

  // Greedy selection enforcing >= 60 trading-day separation so single crash clusters aren't over-counted
  const selected: RawCandidate[] = [];
  for (const cand of candidates) {
    if (selected.length >= targetCount) break;
    const tooClose = selected.some((acc) => Math.abs(acc.spxIdx - cand.spxIdx) < minSpacingTd);
    if (!tooClose) {
      selected.push(cand);
    }
  }

  const enrichedAnalogs: AnalogMatchSummary[] = selected.map((cand, i) => {
    const f1 = measureForwardWindow(spx, cand.spxIdx, 21);
    const f3 = measureForwardWindow(spx, cand.spxIdx, 63);
    const f6 = measureForwardWindow(spx, cand.spxIdx, 126);
    const f12 = measureForwardWindow(spx, cand.spxIdx, 252);

    // Rebased to 100 forward trajectory up to 252 trading days (sampled every 5 trading days)
    const rebasedPath: Array<{ stepTd: number; date: string; value: number }> = [];
    if (i < 5) {
      const startPrice = spx[cand.spxIdx]!.value;
      const limit = Math.min(252, spx.length - 1 - cand.spxIdx);
      for (let t = 0; t <= limit; t += 5) {
        const pt = spx[cand.spxIdx + t]!;
        rebasedPath.push({
          stepTd: t,
          date: pt.observedAt.slice(0, 10),
          value: startPrice > 0 ? Math.round((pt.value / startPrice) * 100 * 100) / 100 : 100,
        });
      }
      if (limit > 0 && limit % 5 !== 0) {
        const pt = spx[cand.spxIdx + limit]!;
        rebasedPath.push({
          stepTd: limit,
          date: pt.observedAt.slice(0, 10),
          value: startPrice > 0 ? Math.round((pt.value / startPrice) * 100 * 100) / 100 : 100,
        });
      }
    }

    return {
      rank: i + 1,
      date: cand.date,
      similarityPct: cand.similarityPct,
      distance: cand.distance,
      activeFeaturesUsed: cand.activeFeaturesUsed,
      closestMatches: cand.closestMatches,
      biggestDifferences: cand.biggestDifferences,
      forwardReturns: {
        "1M": f1.returnPct,
        "3M": f3.returnPct,
        "6M": f6.returnPct,
        "12M": f12.returnPct,
      },
      forwardMaxDrawdowns: {
        "1M": f1.maxDrawdownPct,
        "3M": f3.maxDrawdownPct,
        "6M": f6.maxDrawdownPct,
        "12M": f12.maxDrawdownPct,
      },
      rebasedPath,
    };
  });

  const forwardStats: ForwardHorizonStats[] = (
    [
      { label: "1M", td: 21 },
      { label: "3M", td: 63 },
      { label: "6M", td: 126 },
      { label: "12M", td: 252 },
    ] as const
  ).map(({ label, td }) => {
    const rets = enrichedAnalogs
      .map((a) => a.forwardReturns[label])
      .filter((v): v is number => v !== null)
      .sort((a, b) => a - b);
    const dds = enrichedAnalogs
      .map((a) => a.forwardMaxDrawdowns[label])
      .filter((v): v is number => v !== null)
      .sort((a, b) => a - b);

    const n = rets.length;
    if (n === 0) {
      return {
        horizonLabel: label,
        horizonTd: td,
        count: 0,
        medianReturnPct: null,
        p25ReturnPct: null,
        p75ReturnPct: null,
        p10ReturnPct: null,
        p90ReturnPct: null,
        negativeReturnSharePct: null,
        medianMaxDrawdownPct: null,
        worstMaxDrawdownPct: null,
        shareDrop10Pct: null,
        shareDrop20Pct: null,
      };
    }

    const negCount = rets.filter((r) => r < 0).length;
    const dd10Count = dds.filter((d) => d >= 10).length;
    const dd20Count = dds.filter((d) => d >= 20).length;

    return {
      horizonLabel: label,
      horizonTd: td,
      count: n,
      medianReturnPct: quantileSorted(rets, 0.5),
      p25ReturnPct: quantileSorted(rets, 0.25),
      p75ReturnPct: quantileSorted(rets, 0.75),
      p10ReturnPct: quantileSorted(rets, 0.1),
      p90ReturnPct: quantileSorted(rets, 0.9),
      negativeReturnSharePct: Math.round((negCount / n) * 100 * 10) / 10,
      medianMaxDrawdownPct: quantileSorted(dds, 0.5),
      worstMaxDrawdownPct: dds.at(-1) ?? null,
      shareDrop10Pct: Math.round((dd10Count / n) * 100 * 10) / 10,
      shareDrop20Pct: Math.round((dd20Count / n) * 100 * 10) / 10,
    };
  });

  const top1 = enrichedAnalogs[0];
  const stat6m = forwardStats.find((s) => s.horizonLabel === "6M");
  const summaryNarrative = top1
    ? `Across ${enrichedAnalogs.length} historically separated analogs (>=60 trading days apart, Core ${todayEval.coreScore.toFixed(1)}/10 today), the nearest macro/market match is ${top1.date} (${top1.similarityPct}% similarity; closest on ${top1.closestMatches.join(", ")}, differing most on ${top1.biggestDifferences.join(", ")}). Over the following 6 months, analogs saw a median return of ${stat6m?.medianReturnPct ?? "—"}% and median worst drawdown of -${stat6m?.medianMaxDrawdownPct ?? "—"}%.`
    : "No comparable non-overlapping historical analogs found.";

  return {
    asOfDate: evalDate,
    analogCount: enrichedAnalogs.length,
    minSpacingTradingDays: minSpacingTd,
    candidatePoolCount: candidates.length,
    forwardStats,
    topAnalogs: enrichedAnalogs.slice(0, 5),
    allAnalogs: enrichedAnalogs.map((a) => ({
      rank: a.rank,
      date: a.date,
      similarityPct: a.similarityPct,
      distance: a.distance,
      activeFeaturesUsed: a.activeFeaturesUsed,
      closestMatches: a.closestMatches,
      biggestDifferences: a.biggestDifferences,
      forwardReturns: a.forwardReturns,
      forwardMaxDrawdowns: a.forwardMaxDrawdowns,
    })),
    summaryNarrative,
  };
}
