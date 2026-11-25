import {
  buildExpandingCoreHistory,
  evaluateCoreAtDate,
  buildCausalCoreFeatures,
  type SeriesPointLite,
} from "@/lib/risk/core-model";

export type CalibrationHorizonKey = "1m" | "3m" | "6m" | "12m";
export type DrawdownThresholdPct = 10 | 20 | 30;

export interface CalibrationCellEstimate {
  horizon: CalibrationHorizonKey;
  thresholdPct: DrawdownThresholdPct;
  sampleObs: number;
  independentEpisodes: number;
  hits: number;
  baseProbPct: number;
  baseCiLowPct: number;
  baseCiHighPct: number;
  tiltedProbPct: number;
  tiltedCiLowPct: number;
  tiltedCiHighPct: number;
  lowConfidence: boolean;
  note: string;
}

export interface CoreBucketCalibrationRow {
  bucketId: string;
  label: string;
  minScore: number;
  maxScore: number;
  sampleObs: number;
  independentEpisodes: number;
  lowConfidence: boolean;
  pooledFromTail: boolean;
  p10in3m: CalibrationCellEstimate;
  p20in6m: CalibrationCellEstimate;
  p30in12m: CalibrationCellEstimate;
  cells: CalibrationCellEstimate[];
}

export interface ReliabilityBin {
  binLabel: string;
  count: number;
  meanPredictedPct: number;
  realizedRatePct: number;
}

export interface HeadlineProbabilityCard {
  id: string;
  title: string;
  horizon: CalibrationHorizonKey;
  thresholdPct: DrawdownThresholdPct;
  baseProbPct: number;
  baseRange: [number, number];
  tiltedProbPct: number;
  tiltedRange: [number, number];
  sampleObs: number;
  independentEpisodes: number;
  lowConfidence: boolean;
  bucketLabel: string;
  note: string;
}

export interface CalibrationReport {
  asOfDate: string;
  modelWindowStart: string;
  totalObservations: number;
  currentCoreScore: number;
  currentBucketId: string;
  currentBucketLabel: string;
  newsTiltLogit: number;
  headlineCards: HeadlineProbabilityCard[];
  buckets: CoreBucketCalibrationRow[];
  reliability15in6m: ReliabilityBin[];
  rocAuc15in6m: number | null;
  typicalLeadTimeDays: number | null;
  falsePositiveRatePct: number | null;
  rocSampleCount: number;
  rocPositiveEpisodes: number;
  sampleWarning: string;
}

const HORIZON_TRADING_DAYS: Record<CalibrationHorizonKey, number> = {
  "1m": 21,
  "3m": 63,
  "6m": 126,
  "12m": 252,
};

const HORIZON_CALENDAR_DAYS: Record<CalibrationHorizonKey, number> = {
  "1m": 30,
  "3m": 91,
  "6m": 182,
  "12m": 365,
};

const BAND_DEFS: Array<{ id: string; label: string; min: number; max: number }> = [
  { id: "low", label: "0–3 Low", min: 0, max: 3 },
  { id: "moderate", label: "3–5 Moderate", min: 3, max: 5 },
  { id: "elevated", label: "5–7 Elevated", min: 5, max: 7 },
  { id: "high", label: "7–8.5 High", min: 7, max: 8.5 },
  { id: "severe", label: "8.5–10 Severe", min: 8.5, max: 10.001 },
];

interface EvaluatedObs {
  date: string;
  spxIdx: number;
  coreScore: number;
  maxDrops: Record<CalibrationHorizonKey, number | null>;
}

function clampProb(p: number): number {
  return Math.max(0.005, Math.min(0.995, p));
}

function logit(p: number): number {
  const c = clampProb(p);
  return Math.log(c / (1 - c));
}

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-z));
}

function applyLogitTilt(probPct: number, deltaLogit: number): number {
  if (Math.abs(deltaLogit) < 1e-6) return Math.round(probPct * 10) / 10;
  const shifted = sigmoid(logit(probPct / 100) + deltaLogit) * 100;
  return Math.round(Math.max(0, Math.min(100, shifted)) * 10) / 10;
}

function createMulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Count independent non-overlapping episodes in a chronologically sorted date list,
 * requiring at least `minGapCalendarDays` between separate observation anchors.
 */
function countIndependentClusters(datesAsc: string[], minGapCalendarDays = 90): number {
  if (datesAsc.length === 0) return 0;
  let clusters = 1;
  let lastAnchorMs = Date.parse(datesAsc[0]!);
  const minGapMs = minGapCalendarDays * 86_400_000;
  for (let i = 1; i < datesAsc.length; i += 1) {
    const curMs = Date.parse(datesAsc[i]!);
    if (curMs - lastAnchorMs >= minGapMs) {
      clusters += 1;
      lastAnchorMs = curMs;
    }
  }
  return clusters;
}

/**
 * Deterministic circular block-bootstrap confidence interval for overlapping binary outcomes.
 */
function computeBlockBootstrapCi(
  outcomes: number[],
  blockLenObs: number,
  seed: number
): [number, number] {
  const n = outcomes.length;
  if (n === 0) return [0, 0];
  if (n === 1) return outcomes[0] === 1 ? [10, 100] : [0, 90];

  const rng = createMulberry32(seed);
  const blockSize = Math.max(1, Math.min(n, blockLenObs));
  const iterations = 350;
  const rates: number[] = [];

  for (let iter = 0; iter < iterations; iter += 1) {
    let hits = 0;
    let sampled = 0;
    while (sampled < n) {
      const start = Math.floor(rng() * n);
      for (let k = 0; k < blockSize && sampled < n; k += 1) {
        hits += outcomes[(start + k) % n]!;
        sampled += 1;
      }
    }
    rates.push((hits / n) * 100);
  }

  rates.sort((a, b) => a - b);
  const lo = rates[Math.floor(0.05 * iterations)] ?? 0;
  const hi = rates[Math.floor(0.95 * iterations)] ?? 100;
  return [Math.round(lo * 10) / 10, Math.round(hi * 10) / 10];
}

function worstPeakToTroughForward(
  spx: SeriesPointLite[],
  startIdx: number,
  horizonTd: number
): number | null {
  if (startIdx + horizonTd >= spx.length) return null;
  let runningPeak = spx[startIdx]!.value;
  let maxDrop = 0;
  const endIdx = startIdx + horizonTd;
  for (let i = startIdx + 1; i <= endIdx; i += 1) {
    const val = spx[i]!.value;
    if (val > runningPeak) runningPeak = val;
    if (runningPeak > 0) {
      const dropPct = (1 - val / runningPeak) * 100;
      if (dropPct > maxDrop) maxDrop = dropPct;
    }
  }
  return Math.round(maxDrop * 100) / 100;
}

/**
 * Simple 2-parameter logistic regression predicting P(hit) = sigmoid(b0 + b1 * score10)
 * for computing a clean reliability (calibration) curve on >=15% drop in 6m.
 */
function fitLogisticCalibration(
  pairs: Array<{ score: number; hit: number }>
): (score: number) => number {
  if (pairs.length < 10) return (s) => Math.max(0.01, Math.min(0.99, s / 15));
  let b0 = -3.0;
  let b1 = 0.45;
  const lr = 0.04;
  const n = pairs.length;

  for (let epoch = 0; epoch < 140; epoch += 1) {
    let g0 = 0;
    let g1 = 0;
    for (const p of pairs) {
      const pred = sigmoid(b0 + b1 * p.score);
      const err = pred - p.hit;
      g0 += err;
      g1 += err * p.score;
    }
    b0 -= (lr * g0) / n;
    b1 -= lr * (g1 / n) * 0.25;
  }

  return (s: number) => sigmoid(b0 + b1 * s);
}

function computeRocAuc(pairs: Array<{ score: number; hit: number }>): number | null {
  const positives = pairs.filter((p) => p.hit === 1);
  const negatives = pairs.filter((p) => p.hit === 0);
  if (positives.length === 0 || negatives.length === 0) return null;

  // Mann-Whitney U equivalence for exact ROC AUC
  let wins = 0;
  for (const pos of positives) {
    for (const neg of negatives) {
      if (pos.score > neg.score) wins += 1;
      else if (pos.score === neg.score) wins += 0.5;
    }
  }
  return Math.round((wins / (positives.length * negatives.length)) * 1000) / 1000;
}

export function buildCalibrationReport(
  pointsMap: Map<string, SeriesPointLite[]>,
  options?: {
    startDate?: string;
    newsOverlay?: number;
    nonHistoricalRiskBoost?: number;
    currentCoreOverride?: number;
  }
): CalibrationReport {
  const startDate = options?.startDate ?? "1990-01-05";
  const newsOverlay = Math.max(-0.75, Math.min(0.75, options?.newsOverlay ?? 0));
  const boost = Math.max(0, Math.min(0.3, options?.nonHistoricalRiskBoost ?? 0));
  const newsTiltLogit =
    Math.round(Math.max(-0.6, Math.min(0.6, newsOverlay * 0.65 + boost)) * 1000) / 1000;

  const coreHistory = buildExpandingCoreHistory(pointsMap, {
    startDate,
    stepTradingDays: 5,
  });
  const vectors = buildCausalCoreFeatures(pointsMap);
  const spx = vectors.spxDaily;
  const spxIdxMap = new Map<string, number>();
  for (let i = 0; i < spx.length; i += 1) {
    spxIdxMap.set(spx[i]!.observedAt.slice(0, 10), i);
  }

  const latestDate = spx.at(-1)?.observedAt.slice(0, 10) ?? new Date().toISOString().slice(0, 10);
  const currentEval = evaluateCoreAtDate(vectors, latestDate);
  const currentCoreScore =
    options?.currentCoreOverride !== undefined
      ? options.currentCoreOverride
      : currentEval.coreScore;

  const obsList: EvaluatedObs[] = [];
  for (const pt of coreHistory) {
    const spxIdx = spxIdxMap.get(pt.date);
    if (spxIdx === undefined) continue;
    obsList.push({
      date: pt.date,
      spxIdx,
      coreScore: pt.coreScore,
      maxDrops: {
        "1m": worstPeakToTroughForward(spx, spxIdx, HORIZON_TRADING_DAYS["1m"]),
        "3m": worstPeakToTroughForward(spx, spxIdx, HORIZON_TRADING_DAYS["3m"]),
        "6m": worstPeakToTroughForward(spx, spxIdx, HORIZON_TRADING_DAYS["6m"]),
        "12m": worstPeakToTroughForward(spx, spxIdx, HORIZON_TRADING_DAYS["12m"]),
      },
    });
  }

  const horizons: CalibrationHorizonKey[] = ["1m", "3m", "6m", "12m"];
  const thresholds: DrawdownThresholdPct[] = [10, 20, 30];

  const makeCell = (
    pool: EvaluatedObs[],
    horizon: CalibrationHorizonKey,
    thresholdPct: DrawdownThresholdPct,
    pooledNote: string | null
  ): CalibrationCellEstimate => {
    const valid = pool.filter((o) => o.maxDrops[horizon] !== null);
    const outcomes = valid.map((o) => ((o.maxDrops[horizon] ?? 0) >= thresholdPct ? 1 : 0));
    const independentEpisodes = countIndependentClusters(
      valid.map((o) => o.date),
      Math.max(90, HORIZON_CALENDAR_DAYS[horizon])
    );
    const hits = outcomes.reduce<number>((acc, v) => acc + v, 0);
    const n = valid.length;
    const baseProbPct = n > 0 ? Math.round((hits / n) * 100 * 10) / 10 : 0;

    // Weekly grid -> ~4.3 obs/month -> block size ~ half the overlapping window
    const blockObs = Math.max(2, Math.round(HORIZON_TRADING_DAYS[horizon] / 10));
    const seed = horizon.charCodeAt(0) * 97 + thresholdPct * 31 + n;
    const [rawCiLo, rawCiHi] = computeBlockBootstrapCi(outcomes, blockObs, seed);
    const baseCiLowPct = Math.min(baseProbPct, rawCiLo);
    const baseCiHighPct = Math.max(baseProbPct, rawCiHi);

    const tiltedProbPct = applyLogitTilt(baseProbPct, newsTiltLogit);
    const tiltedCiLowPct = Math.min(tiltedProbPct, applyLogitTilt(baseCiLowPct, newsTiltLogit));
    const tiltedCiHighPct = Math.max(tiltedProbPct, applyLogitTilt(baseCiHighPct, newsTiltLogit));

    const lowConfidence = independentEpisodes < 5;
    const note =
      pooledNote ??
      (lowConfidence
        ? `Low confidence: only ${independentEpisodes} independent episode${independentEpisodes === 1 ? "" : "s"} in this score bucket.`
        : `${independentEpisodes} independent historical episodes since ${startDate.slice(0, 4)}.`);

    return {
      horizon,
      thresholdPct,
      sampleObs: n,
      independentEpisodes,
      hits,
      baseProbPct,
      baseCiLowPct,
      baseCiHighPct,
      tiltedProbPct,
      tiltedCiLowPct,
      tiltedCiHighPct,
      lowConfidence,
      note,
    };
  };

  const buckets: CoreBucketCalibrationRow[] = BAND_DEFS.map((band) => {
    const exactObs = obsList.filter((o) => o.coreScore >= band.min && o.coreScore < band.max);
    let pool = exactObs;
    let pooledFromTail = false;
    let pooledNote: string | null = null;

    if (pool.length < 5 && band.min >= 7) {
      const tailPool = obsList.filter((o) => o.coreScore >= 7);
      if (tailPool.length > pool.length) {
        pool = tailPool;
        pooledFromTail = true;
        pooledNote = `Sparse ${band.label} sample (${exactObs.length} obs); pooled with >=7.0 tail observations.`;
      }
    }

    const cells: CalibrationCellEstimate[] = [];
    for (const h of horizons) {
      for (const t of thresholds) {
        cells.push(makeCell(pool, h, t, pooledNote));
      }
    }

    const p10in3m = cells.find((c) => c.horizon === "3m" && c.thresholdPct === 10)!;
    const p20in6m = cells.find((c) => c.horizon === "6m" && c.thresholdPct === 20)!;
    const p30in12m = cells.find((c) => c.horizon === "12m" && c.thresholdPct === 30)!;
    const indepTotal = countIndependentClusters(
      exactObs.map((o) => o.date),
      180
    );

    return {
      bucketId: band.id,
      label: band.label,
      minScore: band.min,
      maxScore: band.max > 10 ? 10 : band.max,
      sampleObs: exactObs.length,
      independentEpisodes: indepTotal,
      lowConfidence: indepTotal < 5 || pooledFromTail,
      pooledFromTail,
      p10in3m,
      p20in6m,
      p30in12m,
      cells,
    };
  });

  const activeBucket =
    buckets.find((b) => currentCoreScore >= b.minScore && currentCoreScore <= b.maxScore) ??
    buckets.find((b) => b.bucketId === "elevated") ??
    buckets[0]!;

  const headlineCards: HeadlineProbabilityCard[] = [
    {
      id: "p10_3m",
      title: "P(≥10% drop in 3 months)",
      horizon: "3m",
      thresholdPct: 10,
      baseProbPct: activeBucket.p10in3m.baseProbPct,
      baseRange: [activeBucket.p10in3m.baseCiLowPct, activeBucket.p10in3m.baseCiHighPct],
      tiltedProbPct: activeBucket.p10in3m.tiltedProbPct,
      tiltedRange: [activeBucket.p10in3m.tiltedCiLowPct, activeBucket.p10in3m.tiltedCiHighPct],
      sampleObs: activeBucket.p10in3m.sampleObs,
      independentEpisodes: activeBucket.p10in3m.independentEpisodes,
      lowConfidence: activeBucket.p10in3m.lowConfidence,
      bucketLabel: activeBucket.label,
      note: activeBucket.p10in3m.note,
    },
    {
      id: "p20_6m",
      title: "P(≥20% drop in 6 months)",
      horizon: "6m",
      thresholdPct: 20,
      baseProbPct: activeBucket.p20in6m.baseProbPct,
      baseRange: [activeBucket.p20in6m.baseCiLowPct, activeBucket.p20in6m.baseCiHighPct],
      tiltedProbPct: activeBucket.p20in6m.tiltedProbPct,
      tiltedRange: [activeBucket.p20in6m.tiltedCiLowPct, activeBucket.p20in6m.tiltedCiHighPct],
      sampleObs: activeBucket.p20in6m.sampleObs,
      independentEpisodes: activeBucket.p20in6m.independentEpisodes,
      lowConfidence: activeBucket.p20in6m.lowConfidence,
      bucketLabel: activeBucket.label,
      note: activeBucket.p20in6m.note,
    },
    {
      id: "p30_12m",
      title: "P(≥30% drop in 12 months)",
      horizon: "12m",
      thresholdPct: 30,
      baseProbPct: activeBucket.p30in12m.baseProbPct,
      baseRange: [activeBucket.p30in12m.baseCiLowPct, activeBucket.p30in12m.baseCiHighPct],
      tiltedProbPct: activeBucket.p30in12m.tiltedProbPct,
      tiltedRange: [activeBucket.p30in12m.tiltedCiLowPct, activeBucket.p30in12m.tiltedCiHighPct],
      sampleObs: activeBucket.p30in12m.sampleObs,
      independentEpisodes: activeBucket.p30in12m.independentEpisodes,
      lowConfidence: activeBucket.p30in12m.lowConfidence,
      bucketLabel: activeBucket.label,
      note: activeBucket.p30in12m.note,
    },
  ];

  // Diagnostics for Methodology: ">= 15% drop within 6 months"
  const pairs15in6m = obsList
    .filter((o) => o.maxDrops["6m"] !== null)
    .map((o) => ({
      spxIdx: o.spxIdx,
      score: o.coreScore,
      hit: (o.maxDrops["6m"] ?? 0) >= 15 ? 1 : 0,
    }));

  const predict15in6m = fitLogisticCalibration(pairs15in6m);
  const reliabilityBinsDefs = [
    { label: "0–3", min: 0, max: 3 },
    { label: "3–4.5", min: 3, max: 4.5 },
    { label: "4.5–5.5", min: 4.5, max: 5.5 },
    { label: "5.5–7", min: 5.5, max: 7 },
    { label: "7–10", min: 7, max: 10.001 },
  ];

  const reliability15in6m: ReliabilityBin[] = reliabilityBinsDefs
    .map((b) => {
      const sub = pairs15in6m.filter((p) => p.score >= b.min && p.score < b.max);
      if (sub.length === 0) return null;
      const meanPred = (sub.reduce((acc, p) => acc + predict15in6m(p.score), 0) / sub.length) * 100;
      const realized = (sub.reduce((acc, p) => acc + p.hit, 0) / sub.length) * 100;
      return {
        binLabel: b.label,
        count: sub.length,
        meanPredictedPct: Math.round(meanPred * 10) / 10,
        realizedRatePct: Math.round(realized * 10) / 10,
      };
    })
    .filter((x): x is ReliabilityBin => x !== null);

  const rocAuc15in6m = computeRocAuc(pairs15in6m);

  // False-positive rate & typical lead time at Elevated warning threshold (Core >= 5.5)
  const alertThreshold = 5.5;
  const negatives = pairs15in6m.filter((p) => p.hit === 0);
  const falsePositives = negatives.filter((p) => p.score >= alertThreshold).length;
  const falsePositiveRatePct =
    negatives.length > 0 ? Math.round((falsePositives / negatives.length) * 100 * 10) / 10 : null;

  // Measure lead time in calendar days across distinct >=15% positive clusters
  const positiveClusters: number[] = [];
  let lastPosIdx = -1000;
  for (const p of pairs15in6m) {
    if (p.hit === 1 && p.spxIdx - lastPosIdx >= 60) {
      positiveClusters.push(p.spxIdx);
      lastPosIdx = p.spxIdx;
    }
  }

  const leadTimes: number[] = [];
  for (const startIdx of positiveClusters) {
    // Look up to 126 trading days back before first >=15% hit onset or within early warning window
    const hitSlice = pairs15in6m.filter(
      (p) => p.spxIdx >= startIdx - 60 && p.spxIdx <= startIdx + 25 && p.score >= alertThreshold
    );
    if (hitSlice.length > 0) {
      const firstWarnIdx = hitSlice[0]!.spxIdx;
      const firstDate = spx[firstWarnIdx]?.observedAt;
      const eventDate = spx[startIdx + 20]?.observedAt ?? spx[startIdx]?.observedAt;
      if (firstDate && eventDate) {
        const diffDays = Math.max(
          5,
          Math.round((Date.parse(eventDate) - Date.parse(firstDate)) / 86_400_000)
        );
        leadTimes.push(diffDays);
      }
    }
  }
  leadTimes.sort((a, b) => a - b);
  const typicalLeadTimeDays =
    leadTimes.length > 0 ? leadTimes[Math.floor(leadTimes.length / 2)]! : null;

  return {
    asOfDate: latestDate,
    modelWindowStart: obsList[0]?.date ?? startDate,
    totalObservations: obsList.length,
    currentCoreScore: Math.round(currentCoreScore * 100) / 100,
    currentBucketId: activeBucket.bucketId,
    currentBucketLabel: activeBucket.label,
    newsTiltLogit,
    headlineCards,
    buckets,
    reliability15in6m,
    rocAuc15in6m,
    typicalLeadTimeDays,
    falsePositiveRatePct,
    rocSampleCount: pairs15in6m.length,
    rocPositiveEpisodes: positiveClusters.length,
    sampleWarning:
      "Only a small number of genuine >=15% to >=30% crashes exist since 1990. Overlapping horizons shrink the effective independent sample size, so confidence intervals are intentionally wide—treat probabilities as historical base rates, not certainty.",
  };
}
