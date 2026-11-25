import { z } from "zod";
import type { AnalogReport } from "@/lib/risk/analogs";
import type { CalibrationReport, CoreBucketCalibrationRow } from "@/lib/risk/calibration";
import {
  buildCausalCoreFeatures,
  evaluateCoreAtDate,
  type SeriesPointLite,
} from "@/lib/risk/core-model";
import { computeCompositeRiskFromSeriesMap, type CompositeRiskResult } from "@/lib/risk/scoring";
import { buildMediumTermScenarios } from "@/lib/scenarios/medium-term";
import { buildNearTermScenarios } from "@/lib/scenarios/near-term";
import type { MediumTermWeightMap, StressLabResult, StressShockInput } from "@/lib/scenarios/types";
import { clamp, estimateQqqDownsideBeta, round1, round2 } from "@/lib/scenarios/utils";

export const StressShockInputSchema = z.object({
  hyOasDeltaBps: z.number().min(-150).max(700).default(0),
  vixDeltaPts: z.number().min(-15).max(65).default(0),
  yield10yDeltaBps: z.number().min(-250).max(300).default(0),
  oilDeltaPct: z.number().min(-60).max(160).default(0),
  unrateDeltaPp: z.number().min(-1.5).max(4.5).default(0),
  capeShockPct: z.number().min(-45).max(25).default(0),
});

function findLastIndexAtOrBefore(arr: SeriesPointLite[], asOfDate?: string): number {
  if (arr.length === 0) return -1;
  if (!asOfDate) return arr.length - 1;
  const cutoff = asOfDate.slice(0, 10);
  for (let i = arr.length - 1; i >= 0; i -= 1) {
    if (arr[i]!.observedAt.slice(0, 10) <= cutoff) return i;
  }
  return arr.length - 1;
}

function cloneLatestAndShift(
  sourceMap: Map<string, SeriesPointLite[]>,
  targetMap: Map<string, SeriesPointLite[]>,
  seriesId: string,
  transform: (latestVal: number) => number,
  asOfDate?: string
): void {
  const arr = sourceMap.get(seriesId);
  if (!arr || arr.length === 0) return;
  const idx = findLastIndexAtOrBefore(arr, asOfDate);
  if (idx < 0) return;
  const copy = [...arr];
  const target = copy[idx]!;
  copy[idx] = {
    observedAt: target.observedAt,
    value: transform(target.value),
  };
  targetMap.set(seriesId, copy);
}

/**
 * Applies user-selected shock deltas cleanly to a shallow clone of `pointsMap`,
 * propagating arithmetic dependencies into derived series (HY-IG gap, VIX term ratio,
 * Equity Risk Premium, SPX/QQQ trend distances, and correlated breadth/credit proxies).
 */
export function applyStressShocksToSeriesMap(
  baseMap: Map<string, SeriesPointLite[]>,
  shocks: StressShockInput,
  asOfDate?: string
): Map<string, SeriesPointLite[]> {
  const hasAny =
    shocks.hyOasDeltaBps !== 0 ||
    shocks.vixDeltaPts !== 0 ||
    shocks.yield10yDeltaBps !== 0 ||
    shocks.oilDeltaPct !== 0 ||
    shocks.unrateDeltaPp !== 0 ||
    shocks.capeShockPct !== 0;

  if (!hasAny) return baseMap;

  const shocked = new Map<string, SeriesPointLite[]>(baseMap);
  const { beta: qqqBeta } = estimateQqqDownsideBeta(baseMap, asOfDate);

  // 1. HY Credit shock (bps)
  if (shocks.hyOasDeltaBps !== 0) {
    cloneLatestAndShift(
      baseMap,
      shocked,
      "fred:BAMLH0A0HYM2",
      (v) => Math.max(120, v + shocks.hyOasDeltaBps),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "fred:BAA10Y",
      (v) => Math.max(70, v + shocks.hyOasDeltaBps * 0.55),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "fred:BAMLH0A3HYC",
      (v) => Math.max(250, v + shocks.hyOasDeltaBps * 1.55),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "fred:BAMLC0A0CM",
      (v) => Math.max(40, v + shocks.hyOasDeltaBps * 0.25),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "derived:HY_IG_GAP",
      (v) => Math.max(60, v + shocks.hyOasDeltaBps * 0.75),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "yahoo:HYG",
      (v) => Math.max(30, v * Math.max(0.55, 1 - (0.035 * shocks.hyOasDeltaBps) / 100)),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "derived:HYG_LQD_RATIO",
      (v) => Math.max(0.4, v * Math.max(0.65, 1 - (0.03 * shocks.hyOasDeltaBps) / 100)),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "fred:STLFSI4",
      (v) => v + shocks.hyOasDeltaBps / 160,
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "fred:NFCI",
      (v) => v + shocks.hyOasDeltaBps / 220,
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "fred:DRTSCILM",
      (v) => Math.min(75, Math.max(-20, v + shocks.hyOasDeltaBps * 0.1)),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "fred:DTWEXBGS",
      (v) => Math.max(90, v * (1 + (shocks.hyOasDeltaBps / 100) * 0.018)),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "derived:NET_LIQUIDITY",
      (v) => Math.max(1000, v * Math.max(0.75, 1 - (shocks.hyOasDeltaBps / 100) * 0.02)),
      asOfDate
    );
  }

  // 2. VIX Volatility shock (points)
  if (shocks.vixDeltaPts !== 0) {
    cloneLatestAndShift(
      baseMap,
      shocked,
      "cboe:VIX",
      (v) => Math.max(9, v + shocks.vixDeltaPts),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "fred:VIXCLS",
      (v) => Math.max(9, v + shocks.vixDeltaPts),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "cboe:VIX9D",
      (v) => Math.max(8, v + shocks.vixDeltaPts * 1.1),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "cboe:VIX3M",
      (v) => Math.max(10, v + shocks.vixDeltaPts * 0.55),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "cboe:VVIX",
      (v) => Math.max(55, v + shocks.vixDeltaPts * 1.55),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "yahoo:^MOVE",
      (v) => Math.max(45, v + shocks.vixDeltaPts * 1.75),
      asOfDate
    );

    const vixIdx = findLastIndexAtOrBefore(shocked.get("cboe:VIX") ?? [], asOfDate);
    const vixClsIdx = findLastIndexAtOrBefore(shocked.get("fred:VIXCLS") ?? [], asOfDate);
    const vix3mIdx = findLastIndexAtOrBefore(shocked.get("cboe:VIX3M") ?? [], asOfDate);
    const shiftedVix =
      (vixIdx >= 0 ? shocked.get("cboe:VIX")?.[vixIdx]?.value : undefined) ??
      (vixClsIdx >= 0 ? shocked.get("fred:VIXCLS")?.[vixClsIdx]?.value : undefined);
    const shiftedVix3m = vix3mIdx >= 0 ? shocked.get("cboe:VIX3M")?.[vix3mIdx]?.value : undefined;
    if (shiftedVix && shiftedVix3m && shiftedVix3m > 0) {
      cloneLatestAndShift(
        baseMap,
        shocked,
        "derived:VIX_TERM_RATIO",
        () => round2(shiftedVix / shiftedVix3m),
        asOfDate
      );
    }
  }

  // 3. 10-Year Treasury Yield shock (bps) — bear flattening tightens front-end simultaneously
  const dY = shocks.yield10yDeltaBps / 100;
  if (shocks.yield10yDeltaBps !== 0) {
    cloneLatestAndShift(baseMap, shocked, "fred:DGS10", (v) => Math.max(0.5, v + dY), asOfDate);
    cloneLatestAndShift(baseMap, shocked, "yahoo:^TNX", (v) => Math.max(0.5, v + dY), asOfDate);
    cloneLatestAndShift(
      baseMap,
      shocked,
      "fred:DGS2",
      (v) => Math.max(0.25, v + dY * 1.25),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "fred:DGS3MO",
      (v) => Math.max(0.1, v + dY * 1.2),
      asOfDate
    );
    cloneLatestAndShift(baseMap, shocked, "fred:DFII10", (v) => v + dY * 0.85, asOfDate);
    cloneLatestAndShift(baseMap, shocked, "fred:THREEFYTP10", (v) => v + dY * 0.6, asOfDate);
    cloneLatestAndShift(baseMap, shocked, "fred:T10Y2Y", (v) => v - dY * 0.25, asOfDate);
    cloneLatestAndShift(baseMap, shocked, "fred:T10Y3M", (v) => v - dY * 0.2, asOfDate);
    cloneLatestAndShift(baseMap, shocked, "derived:EQUITY_RISK_PREMIUM", (v) => v - dY, asOfDate);
    cloneLatestAndShift(
      baseMap,
      shocked,
      "yahoo:^MOVE",
      (v) => Math.max(45, v + Math.abs(shocks.yield10yDeltaBps) * 0.28),
      asOfDate
    );
  }

  // 4. Oil shock (%)
  if (shocks.oilDeltaPct !== 0) {
    const mult = Math.max(0.25, 1 + shocks.oilDeltaPct / 100);
    cloneLatestAndShift(baseMap, shocked, "yahoo:CL=F", (v) => v * mult, asOfDate);
    cloneLatestAndShift(baseMap, shocked, "yahoo:BZ=F", (v) => v * mult, asOfDate);
    cloneLatestAndShift(baseMap, shocked, "fred:DCOILWTICO", (v) => v * mult, asOfDate);
    cloneLatestAndShift(baseMap, shocked, "fred:DCOILBRENTEU", (v) => v * mult, asOfDate);
    cloneLatestAndShift(
      baseMap,
      shocked,
      "fred:T10YIE",
      (v) => Math.max(0.8, v + (shocks.oilDeltaPct / 100) * 0.55),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "fred:CPIAUCSL",
      (v) => v * Math.max(0.95, 1 + (shocks.oilDeltaPct / 100) * 0.025),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "fred:PCEPILFE",
      (v) => v * Math.max(0.95, 1 + (shocks.oilDeltaPct / 100) * 0.02),
      asOfDate
    );
  }

  // 5. Unemployment shock (percentage points)
  if (shocks.unrateDeltaPp !== 0) {
    cloneLatestAndShift(
      baseMap,
      shocked,
      "fred:UNRATE",
      (v) => Math.max(2.5, v + shocks.unrateDeltaPp),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "fred:SAHMREALTIME",
      (v) => Math.max(0, v + shocks.unrateDeltaPp * 0.68),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "fred:IC4WSA",
      (v) => Math.max(150_000, v * Math.max(0.65, 1 + shocks.unrateDeltaPp * 0.16)),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "fred:UMCSENT",
      (v) => Math.max(35, v - shocks.unrateDeltaPp * 8.5),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "fred:CFNAI",
      (v) => v - shocks.unrateDeltaPp * 0.55,
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "fred:PAYEMS",
      (v) => v - shocks.unrateDeltaPp * 420,
      asOfDate
    );
  }

  // 6. Equity / Valuation CAPE shock (%)
  if (shocks.capeShockPct !== 0) {
    const mult = Math.max(0.4, 1 + shocks.capeShockPct / 100);
    const qqqMult =
      shocks.capeShockPct < 0
        ? Math.max(0.3, 1 + (shocks.capeShockPct * qqqBeta) / 100)
        : 1 + (shocks.capeShockPct * Math.max(1.15, qqqBeta * 0.95)) / 100;

    cloneLatestAndShift(baseMap, shocked, "derived:CAPE_NOWCAST", (v) => v * mult, asOfDate);
    cloneLatestAndShift(baseMap, shocked, "shiller:CAPE", (v) => v * mult, asOfDate);
    cloneLatestAndShift(baseMap, shocked, "yahoo:SPY_TRAILING_PE", (v) => v * mult, asOfDate);
    cloneLatestAndShift(baseMap, shocked, "yahoo:^GSPC", (v) => v * mult, asOfDate);
    cloneLatestAndShift(baseMap, shocked, "yahoo:SPY", (v) => v * mult, asOfDate);
    cloneLatestAndShift(baseMap, shocked, "yahoo:^NDX", (v) => v * qqqMult, asOfDate);
    cloneLatestAndShift(baseMap, shocked, "yahoo:QQQ", (v) => v * qqqMult, asOfDate);
    cloneLatestAndShift(
      baseMap,
      shocked,
      "yahoo:RSP",
      (v) =>
        v * Math.max(0.35, 1 + (shocks.capeShockPct * (shocks.capeShockPct < 0 ? 1.1 : 1.0)) / 100),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "yahoo:IWM",
      (v) => v * Math.max(0.35, 1 + (shocks.capeShockPct * 1.2) / 100),
      asOfDate
    );

    if (shocks.capeShockPct < 0) {
      cloneLatestAndShift(
        baseMap,
        shocked,
        "derived:SECTORS_ABOVE_200D",
        (v) => Math.max(0, Math.round(v + shocks.capeShockPct * 0.35)),
        asOfDate
      );
      cloneLatestAndShift(
        baseMap,
        shocked,
        "cboe:PUT_CALL",
        (v) => Math.min(1.6, v + Math.abs(shocks.capeShockPct) * 0.014),
        asOfDate
      );
    }
    cloneLatestAndShift(
      baseMap,
      shocked,
      "derived:SPX_VS_200D",
      (v) => round2(((1 + v / 100) * mult - 1) * 100),
      asOfDate
    );
    cloneLatestAndShift(
      baseMap,
      shocked,
      "derived:QQQ_VS_200D",
      (v) => round2(((1 + v / 100) * qqqMult - 1) * 100),
      asOfDate
    );
  }

  // Propagate risk-off gold safe-haven bid & copper drop when high-severity equity + credit shocks combine
  if (shocks.hyOasDeltaBps >= 200 || shocks.capeShockPct <= -15) {
    cloneLatestAndShift(baseMap, shocked, "yahoo:GC=F", (v) => v * 1.12, asOfDate);
    cloneLatestAndShift(baseMap, shocked, "yahoo:HG=F", (v) => v * 0.84, asOfDate);
  }

  return shocked;
}

const BUCKET_MIDS: Array<{ id: string; mid: number }> = [
  { id: "low", mid: 1.5 },
  { id: "moderate", mid: 4.0 },
  { id: "elevated", mid: 6.0 },
  { id: "high", mid: 7.75 },
  { id: "severe", mid: 9.25 },
];

/**
 * Smoothly interpolates pre-computed historical Core Calibration cells to match a stressed Core score,
 * preserving monotonicity so slider movements shift near-term and medium-term probabilities continuously.
 */
function interpolateCalibrationForStressedCore(
  baseCal: CalibrationReport,
  stressedCoreScore: number,
  compositeShift: number
): CalibrationReport {
  const buckets = baseCal.buckets;
  if (buckets.length === 0) return baseCal;

  // Pick interpolating pair of adjacent buckets by bucket midpoint
  const score = clamp(stressedCoreScore, 0, 10);
  let loIdx = 0;
  let hiIdx = 0;
  let t = 0;

  for (let i = 0; i < BUCKET_MIDS.length - 1; i += 1) {
    const a = BUCKET_MIDS[i]!;
    const b = BUCKET_MIDS[i + 1]!;
    if (score >= a.mid && score <= b.mid) {
      loIdx = Math.min(i, buckets.length - 1);
      hiIdx = Math.min(i + 1, buckets.length - 1);
      t = (score - a.mid) / Math.max(0.01, b.mid - a.mid);
      break;
    }
  }
  if (score > BUCKET_MIDS[BUCKET_MIDS.length - 1]!.mid) {
    loIdx = buckets.length - 1;
    hiIdx = buckets.length - 1;
    t = 0;
  }

  const loB = buckets[loIdx]!;
  const hiB = buckets[hiIdx]!;

  // Small continuous composite delta boost (+/- 0.25 logit per +1pt composite move) so fast shocks not in monthly core features still shift odds sensibly
  const compositeBumpFactor = clamp(compositeShift * 3.2, -12, 24);

  const synthCells = loB.cells.map((loCell) => {
    const hiCell =
      hiB.cells.find(
        (c) => c.horizon === loCell.horizon && c.thresholdPct === loCell.thresholdPct
      ) ?? loCell;
    const interpBase = loCell.baseProbPct * (1 - t) + hiCell.baseProbPct * t;
    const adjusted = clamp(
      interpBase +
        (loCell.thresholdPct === 10
          ? compositeBumpFactor
          : loCell.thresholdPct === 20
            ? compositeBumpFactor * 0.65
            : compositeBumpFactor * 0.35),
      0.3,
      92
    );
    return {
      ...loCell,
      baseProbPct: round1(adjusted),
      tiltedProbPct: round1(adjusted),
    };
  });

  const synthBucket: CoreBucketCalibrationRow = {
    ...loB,
    bucketId: "stressed_live",
    label: `Stressed Core (${score.toFixed(2)}/10)`,
    cells: synthCells,
    p10in3m: synthCells.find((c) => c.horizon === "3m" && c.thresholdPct === 10) ?? loB.p10in3m,
    p20in6m: synthCells.find((c) => c.horizon === "6m" && c.thresholdPct === 20) ?? loB.p20in6m,
    p30in12m: synthCells.find((c) => c.horizon === "12m" && c.thresholdPct === 30) ?? loB.p30in12m,
  };

  return {
    ...baseCal,
    currentCoreScore: round2(score),
    currentBucketId: "stressed_live",
    currentBucketLabel: synthBucket.label,
    buckets: [...buckets, synthBucket],
  };
}

export function evaluateStressScenario(params: {
  pointsMap: Map<string, SeriesPointLite[]>;
  baseRisk: CompositeRiskResult;
  calibration: CalibrationReport;
  analogs: AnalogReport;
  shocks: StressShockInput;
  mediumWeights?: Partial<MediumTermWeightMap> | null;
  asOfDate?: string;
}): StressLabResult {
  const { pointsMap, baseRisk, calibration, analogs, shocks, mediumWeights, asOfDate } = params;
  const evalDate = asOfDate ?? baseRisk.asOfDate;

  const baseNear = buildNearTermScenarios({
    pointsMap,
    calibration,
    analogs,
    riskResult: baseRisk,
    asOfDate: evalDate,
  });
  const baseMed = buildMediumTermScenarios({
    pointsMap,
    calibration,
    riskResult: baseRisk,
    weightOverrides: mediumWeights,
    asOfDate: evalDate,
  });

  const shockedMap = applyStressShocksToSeriesMap(pointsMap, shocks, evalDate);
  const stressedRisk =
    shockedMap === pointsMap
      ? baseRisk
      : computeCompositeRiskFromSeriesMap(shockedMap, { asOfDate: evalDate });

  const stressedCoreEval =
    shockedMap === pointsMap
      ? { coreScore: calibration.currentCoreScore }
      : evaluateCoreAtDate(buildCausalCoreFeatures(shockedMap), evalDate);

  const calForStressed =
    shockedMap === pointsMap
      ? calibration
      : interpolateCalibrationForStressedCore(
          calibration,
          stressedCoreEval.coreScore,
          stressedRisk.compositeScore - baseRisk.compositeScore
        );

  const stressedNear =
    shockedMap === pointsMap
      ? baseNear
      : buildNearTermScenarios({
          pointsMap: shockedMap,
          calibration: calForStressed,
          analogs,
          riskResult: stressedRisk,
          asOfDate: evalDate,
        });

  const stressedMed =
    shockedMap === pointsMap
      ? baseMed
      : buildMediumTermScenarios({
          pointsMap: shockedMap,
          calibration: calForStressed,
          riskResult: stressedRisk,
          weightOverrides: mediumWeights,
          asOfDate: evalDate,
        });

  const movers = stressedRisk.categories
    .map((sc) => {
      const bc = baseRisk.categories.find((c) => c.id === sc.id);
      const bVal = bc?.score10 ?? 0;
      const sVal = sc.score10 ?? 0;
      return {
        category: sc.label,
        baselineScore: round2(bVal),
        stressedScore: round2(sVal),
        delta: round2(sVal - bVal),
      };
    })
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  return {
    shocks,
    baseline: {
      compositeScore: baseRisk.compositeScore,
      bandLabel: baseRisk.band.name,
      coreScore: calibration.currentCoreScore,
      nearTerm: baseNear.scenarios.map((s) => ({
        id: s.id,
        name: s.shortLabel,
        probabilityPct: s.probabilityPct,
      })),
      mediumTerm: baseMed.scenarios.map((s) => ({
        id: s.id,
        name: s.name,
        probabilityPct: s.probabilityPct,
      })),
    },
    stressed: {
      compositeScore: stressedRisk.compositeScore,
      bandLabel: stressedRisk.band.name,
      coreScore: round2(stressedCoreEval.coreScore),
      nearTerm: stressedNear.scenarios.map((s) => ({
        id: s.id,
        name: s.shortLabel,
        probabilityPct: s.probabilityPct,
      })),
      mediumTerm: stressedMed.scenarios.map((s) => ({
        id: s.id,
        name: s.name,
        probabilityPct: s.probabilityPct,
      })),
      topCategoryMovers: movers,
    },
  };
}

/**
 * Finds the smallest standardized shock combination that drives Composite Risk Score > targetScore (default 9.0):
 * uses steepest gain-per-pain coordinate ascent across the 6 stress sliders, followed by a backward trim pass.
 */
export function runReverseStressTest(params: {
  pointsMap: Map<string, SeriesPointLite[]>;
  baseRisk: CompositeRiskResult;
  calibration: CalibrationReport;
  analogs: AnalogReport;
  mediumWeights?: Partial<MediumTermWeightMap> | null;
  targetScore?: number;
  asOfDate?: string;
}): StressLabResult {
  const {
    pointsMap,
    baseRisk,
    calibration,
    analogs,
    mediumWeights,
    targetScore = 9.0,
    asOfDate,
  } = params;
  const evalDate = asOfDate ?? baseRisk.asOfDate;

  const evalComposite = (s: StressShockInput): number => {
    const sm = applyStressShocksToSeriesMap(pointsMap, s, evalDate);
    return computeCompositeRiskFromSeriesMap(sm, { asOfDate: evalDate }).compositeScore;
  };

  const shocks: StressShockInput = {
    hyOasDeltaBps: 0,
    vixDeltaPts: 0,
    yield10yDeltaBps: 0,
    oilDeltaPct: 0,
    unrateDeltaPp: 0,
    capeShockPct: 0,
  };

  interface StepSpec {
    key: keyof StressShockInput;
    step: number;
    painWeight: number;
    min: number;
    max: number;
  }

  const stepSpecs: StepSpec[] = [
    { key: "hyOasDeltaBps", step: 50, painWeight: 0.32, min: 0, max: 550 },
    { key: "vixDeltaPts", step: 4, painWeight: 0.28, min: 0, max: 48 },
    { key: "yield10yDeltaBps", step: 40, painWeight: 0.35, min: 0, max: 225 },
    { key: "oilDeltaPct", step: 15, painWeight: 0.35, min: 0, max: 110 },
    { key: "unrateDeltaPp", step: 0.3, painWeight: 0.3, min: 0, max: 3.0 },
    { key: "capeShockPct", step: -5, painWeight: 0.36, min: -35, max: 0 },
  ];

  let currentScore = baseRisk.compositeScore;
  let iterations = 0;

  // Greedy steepest ascent maximizing deltaScore / painWeight
  while (currentScore <= targetScore && iterations < 40) {
    iterations += 1;
    let bestSpec: StepSpec | null = null;
    let bestScore = currentScore;
    let bestEfficiency = -1;

    for (const spec of stepSpecs) {
      const nextVal = round2(shocks[spec.key] + spec.step);
      if (nextVal < spec.min || nextVal > spec.max) continue;
      const cand: StressShockInput = { ...shocks, [spec.key]: nextVal };
      const nextComposite = evalComposite(cand);
      const gain = nextComposite - currentScore;
      if (gain > 0.005) {
        const eff = gain / spec.painWeight;
        if (eff > bestEfficiency) {
          bestEfficiency = eff;
          bestSpec = spec;
          bestScore = nextComposite;
        }
      }
    }

    if (!bestSpec) break;
    shocks[bestSpec.key] = round2(shocks[bestSpec.key] + bestSpec.step);
    currentScore = bestScore;
  }

  // Backward trimming pass to keep the shock strictly minimal above targetScore + 0.02
  const trimOrder: StepSpec[] = [...stepSpecs].reverse();
  for (let pass = 0; pass < 3; pass += 1) {
    let trimmed = false;
    for (const spec of trimOrder) {
      if (shocks[spec.key] === 0) continue;
      const halfBack = round2(shocks[spec.key] - spec.step);
      const bounded = clamp(halfBack, spec.min, spec.max);
      if (bounded === shocks[spec.key]) continue;
      const cand: StressShockInput = { ...shocks, [spec.key]: bounded };
      const candScore = evalComposite(cand);
      if (candScore > targetScore + 0.01) {
        shocks[spec.key] = bounded;
        currentScore = candScore;
        trimmed = true;
      }
    }
    if (!trimmed) break;
  }

  const fullResult = evaluateStressScenario({
    pointsMap,
    baseRisk,
    calibration,
    analogs,
    shocks,
    mediumWeights,
    asOfDate: evalDate,
  });

  const parts: string[] = [];
  if (shocks.hyOasDeltaBps !== 0) parts.push(`HY OAS +${shocks.hyOasDeltaBps} bps`);
  if (shocks.vixDeltaPts !== 0) parts.push(`VIX +${shocks.vixDeltaPts} pts`);
  if (shocks.yield10yDeltaBps !== 0) parts.push(`10Y Yield +${shocks.yield10yDeltaBps} bps`);
  if (shocks.oilDeltaPct !== 0) parts.push(`Oil +${shocks.oilDeltaPct}%`);
  if (shocks.unrateDeltaPp !== 0) parts.push(`Unrate +${shocks.unrateDeltaPp}pp`);
  if (shocks.capeShockPct !== 0) parts.push(`Equities/CAPE ${shocks.capeShockPct}%`);

  fullResult.reverseStress = {
    achievedScore: fullResult.stressed.compositeScore,
    targetScore,
    reachedTarget: fullResult.stressed.compositeScore > targetScore,
    iterations,
    recommendedShocks: shocks,
    summary:
      parts.length > 0
        ? `Smallest shock reaching ${fullResult.stressed.compositeScore.toFixed(2)}/10 (${fullResult.stressed.bandLabel}): ${parts.join(", ")}.`
        : "Current baseline already exceeds the target threshold.",
  };

  return fullResult;
}
