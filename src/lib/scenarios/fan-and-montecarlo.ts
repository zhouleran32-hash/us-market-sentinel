import type { AnalogReport } from "@/lib/risk/analogs";
import type { SeriesPointLite } from "@/lib/risk/core-model";
import type { CompositeRiskResult } from "@/lib/risk/scoring";
import type {
  FanAndMonteCarloReport,
  FanStepPoint,
  KeyLevelRow,
  MonteCarloTouchRow,
} from "@/lib/scenarios/types";
import {
  clamp,
  estimateQqqDownsideBeta,
  get52WeekHighLow,
  getAllTimeHigh,
  getLatestValue,
  getSma,
  getSortedSeries,
  quantileSorted,
  round1,
  round2,
  weightedQuantile,
} from "@/lib/scenarios/utils";

const STEP_GRID_TD: number[] = [];
for (let td = 0; td <= 250; td += 5) STEP_GRID_TD.push(td);
if (STEP_GRID_TD[STEP_GRID_TD.length - 1] !== 252) STEP_GRID_TD.push(252);

function formatHorizonLabel(td: number): string {
  if (td === 0) return "Now";
  if (td === 20) return "1M";
  if (td === 60 || td === 65) return "3M";
  if (td === 125) return "6M";
  if (td === 190) return "9M";
  if (td === 252) return "12M";
  return `${Math.round(td)}d`;
}

function scaleSpxRatioToQqqPrice(
  spxRatio: number,
  currentQqq: number,
  downsideBeta: number
): number {
  const upsideBeta = Math.max(1.15, downsideBeta * 0.95);
  const ret = spxRatio - 1;
  const qqqRet = ret < 0 ? ret * downsideBeta : ret * upsideBeta;
  return round2(Math.max(currentQqq * 0.12, currentQqq * (1 + qqqRet)));
}

/**
 * Fast deterministic Mulberry32 PRNG for reproducible 10,000-path Monte Carlo runs.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function dateToSeed(isoDate: string): number {
  const numeric = Number(isoDate.replace(/-/g, ""));
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 20261125;
}

interface RegimeParameters {
  muCalmDaily: number;
  sigmaCalmDaily: number;
  muStressDaily: number;
  sigmaStressDaily: number;
  calmToStressProb: number;
  stressToCalmProb: number;
  initialStressProb: number;
}

function estimateTwoRegimeParams(
  spx: SeriesPointLite[],
  compositeScore: number,
  currentVix: number | null
): RegimeParameters {
  const logReturns: number[] = [];
  for (let i = 1; i < spx.length; i += 1) {
    const prev = spx[i - 1]!.value;
    const curr = spx[i]!.value;
    if (prev > 0 && curr > 0) {
      logReturns.push(Math.log(curr / prev));
    }
  }

  // Fallback empirical equity baselines when synthetic series is short (<80 points)
  let muCalm = 0.00042; // ~10.6% ann drift
  let sigmaCalm = 0.0072; // ~11.4% ann vol
  let muStress = -0.00075; // ~-18.9% ann drift
  let sigmaStress = 0.0185; // ~29.4% ann vol

  if (logReturns.length >= 120) {
    const rollVols: Array<{ idx: number; vol: number; ret: number }> = [];
    for (let i = 21; i < logReturns.length; i += 1) {
      const win = logReturns.slice(i - 21, i);
      const mean = win.reduce((a, b) => a + b, 0) / win.length;
      const variance = win.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, win.length - 1);
      rollVols.push({ idx: i, vol: Math.sqrt(variance), ret: logReturns[i]! });
    }

    const sortedVols = rollVols.map((x) => x.vol).sort((a, b) => a - b);
    const p80Vol = sortedVols[Math.floor(sortedVols.length * 0.8)] ?? 0.012;

    const calmRets = rollVols.filter((x) => x.vol <= p80Vol).map((x) => x.ret);
    const stressRets = rollVols.filter((x) => x.vol > p80Vol).map((x) => x.ret);

    if (calmRets.length >= 40) {
      const mC = calmRets.reduce((a, b) => a + b, 0) / calmRets.length;
      const vC = calmRets.reduce((a, b) => a + (b - mC) ** 2, 0) / calmRets.length;
      muCalm = clamp(mC, 0.0002, 0.00065);
      sigmaCalm = clamp(Math.sqrt(vC), 0.0055, 0.0095);
    }

    if (stressRets.length >= 25) {
      const mS = stressRets.reduce((a, b) => a + b, 0) / stressRets.length;
      const vS = stressRets.reduce((a, b) => a + (b - mS) ** 2, 0) / stressRets.length;
      muStress = clamp(Math.min(mS, -0.00035), -0.0018, -0.00035);
      sigmaStress = clamp(Math.max(Math.sqrt(vS), sigmaCalm * 2.1), 0.0145, 0.029);
    }
  }

  // Condition stressed volatility slightly on live VIX if VIX is currently elevated
  if (currentVix !== null && currentVix > 18) {
    const vixDaily = currentVix / 100 / Math.sqrt(252);
    sigmaStress = clamp(0.65 * sigmaStress + 0.35 * Math.max(vixDaily, sigmaStress), 0.015, 0.033);
  }

  const normRisk = clamp(compositeScore / 10, 0, 1);
  // Higher composite risk increases BOTH starting stressed state weight AND likelihood of entering stress
  const initialStressProb = clamp(0.05 + 0.72 * Math.pow(normRisk, 1.45), 0.05, 0.85);
  const calmToStressProb = clamp(0.004 + 0.024 * Math.pow(normRisk, 1.35), 0.004, 0.032);
  const stressToCalmProb = clamp(0.045 - 0.025 * normRisk, 0.016, 0.045);

  return {
    muCalmDaily: muCalm,
    sigmaCalmDaily: sigmaCalm,
    muStressDaily: muStress,
    sigmaStressDaily: sigmaStress,
    calmToStressProb,
    stressToCalmProb,
    initialStressProb,
  };
}

export function buildFanAndMonteCarlo(params: {
  pointsMap: Map<string, SeriesPointLite[]>;
  analogs: AnalogReport;
  riskResult: CompositeRiskResult;
  asOfDate?: string;
  mcPaths?: number;
}): FanAndMonteCarloReport {
  const { pointsMap, analogs, riskResult, asOfDate, mcPaths = 10_000 } = params;
  const evalDate = asOfDate ?? analogs.asOfDate;

  const spxSeries = getSortedSeries(pointsMap, "yahoo:^GSPC", evalDate);
  const currentSpx = spxSeries.at(-1)?.value ?? 6000;
  const currentQqq = getLatestValue(pointsMap, "yahoo:QQQ", evalDate) ?? round2(currentSpx * 0.085);
  const vix =
    getLatestValue(pointsMap, "cboe:VIX", evalDate) ??
    getLatestValue(pointsMap, "fred:VIXCLS", evalDate);

  const betaInfo = estimateQqqDownsideBeta(pointsMap, evalDate);
  const qqqBeta = betaInfo.beta;

  // 1) PRIMARY FAN CHART: Similarity-weighted analog paths (0..252 td)
  const spxIndexByDate = new Map<string, number>();
  spxSeries.forEach((p, idx) => spxIndexByDate.set(p.observedAt.slice(0, 10), idx));

  const analogCurves: Array<{
    weight: number;
    ratios: Map<number, number>;
    maxDdByTd: Map<number, number>;
  }> = [];
  for (const a of analogs.allAnalogs) {
    const startIdx = spxIndexByDate.get(a.date);
    if (startIdx === undefined || spxSeries[startIdx]!.value <= 0) continue;
    const startPrice = spxSeries[startIdx]!.value;
    const ratios = new Map<number, number>();
    const maxDdByTd = new Map<number, number>();
    let minRatio = 1;
    const maxSteps = Math.min(252, spxSeries.length - 1 - startIdx);
    for (let td = 0; td <= maxSteps; td += 1) {
      const ratio = spxSeries[startIdx + td]!.value / startPrice;
      if (ratio < minRatio) minRatio = ratio;
      if (td % 5 === 0 || td === 252) {
        ratios.set(td, ratio);
      }
      if (td === 21 || td === 63 || td === 126 || td === 252) {
        maxDdByTd.set(td, (1 - minRatio) * 100);
      }
    }
    analogCurves.push({
      weight: Math.max(0.05, a.similarityPct / 100),
      ratios,
      maxDdByTd,
    });
  }

  const analogFan: FanStepPoint[] = STEP_GRID_TD.map((td) => {
    const samples: Array<{ value: number; weight: number }> = [];
    for (const c of analogCurves) {
      const r = c.ratios.get(td);
      if (r !== undefined) samples.push({ value: r, weight: c.weight });
    }
    if (samples.length === 0) {
      return {
        stepTd: td,
        horizonLabel: formatHorizonLabel(td),
        spxP5: round2(currentSpx),
        spxP25: round2(currentSpx),
        spxP50: round2(currentSpx),
        spxP75: round2(currentSpx),
        spxP95: round2(currentSpx),
        qqqP5: round2(currentQqq),
        qqqP25: round2(currentQqq),
        qqqP50: round2(currentQqq),
        qqqP75: round2(currentQqq),
        qqqP95: round2(currentQqq),
      };
    }

    const r5 = weightedQuantile(samples, 0.05, 5) ?? 1;
    const r25 = weightedQuantile(samples, 0.25, 5) ?? 1;
    const r50 = weightedQuantile(samples, 0.5, 5) ?? 1;
    const r75 = weightedQuantile(samples, 0.75, 5) ?? 1;
    const r95 = weightedQuantile(samples, 0.95, 5) ?? 1;

    return {
      stepTd: td,
      horizonLabel: formatHorizonLabel(td),
      spxP5: round2(currentSpx * r5),
      spxP25: round2(currentSpx * r25),
      spxP50: round2(currentSpx * r50),
      spxP75: round2(currentSpx * r75),
      spxP95: round2(currentSpx * r95),
      qqqP5: scaleSpxRatioToQqqPrice(r5, currentQqq, qqqBeta),
      qqqP25: scaleSpxRatioToQqqPrice(r25, currentQqq, qqqBeta),
      qqqP50: scaleSpxRatioToQqqPrice(r50, currentQqq, qqqBeta),
      qqqP75: scaleSpxRatioToQqqPrice(r75, currentQqq, qqqBeta),
      qqqP95: scaleSpxRatioToQqqPrice(r95, currentQqq, qqqBeta),
    };
  });

  // 2) SECONDARY FAN CHART: Two-Regime Monte Carlo (10,000 paths, seeded)
  const seed = dateToSeed(evalDate);
  const rand = mulberry32(seed);
  const regime = estimateTwoRegimeParams(spxSeries, riskResult.compositeScore, vix);

  const gridMap = new Map<number, Float64Array>();
  for (const step of STEP_GRID_TD) {
    gridMap.set(step, new Float64Array(mcPaths));
  }

  // Track exact path minimum & maximum ratios reached by horizon (21, 63, 126, 252) for touch probability queries
  const minRatioByPathAt21 = new Float64Array(mcPaths);
  const minRatioByPathAt63 = new Float64Array(mcPaths);
  const minRatioByPathAt126 = new Float64Array(mcPaths);
  const minRatioByPathAt252 = new Float64Array(mcPaths);
  const maxRatioByPathAt63 = new Float64Array(mcPaths);
  const maxRatioByPathAt252 = new Float64Array(mcPaths);

  const driftCalm = regime.muCalmDaily - 0.5 * regime.sigmaCalmDaily * regime.sigmaCalmDaily;
  const driftStress =
    regime.muStressDaily - 0.5 * regime.sigmaStressDaily * regime.sigmaStressDaily;

  for (let p = 0; p < mcPaths; p += 1) {
    let ratio = 1.0;
    let minRatio = 1.0;
    let maxRatio = 1.0;
    let inStress = rand() < regime.initialStressProb;
    gridMap.get(0)![p] = 1.0;

    // Generate two Box-Muller normals per pair of steps for speed
    let spareNormal: number | null = null;
    const nextNormal = (): number => {
      if (spareNormal !== null) {
        const val = spareNormal;
        spareNormal = null;
        return val;
      }
      const u1 = Math.max(1e-10, rand());
      const u2 = rand();
      const mag = Math.sqrt(-2.0 * Math.log(u1));
      const theta = 2.0 * Math.PI * u2;
      spareNormal = mag * Math.sin(theta);
      return mag * Math.cos(theta);
    };

    for (let td = 1; td <= 252; td += 1) {
      if (inStress) {
        if (rand() < regime.stressToCalmProb) inStress = false;
      } else if (rand() < regime.calmToStressProb) {
        inStress = true;
      }

      const z = nextNormal();
      const logR = inStress
        ? driftStress + regime.sigmaStressDaily * z
        : driftCalm + regime.sigmaCalmDaily * z;
      ratio *= Math.exp(logR);
      if (ratio < minRatio) minRatio = ratio;
      if (ratio > maxRatio) maxRatio = ratio;

      const arr = gridMap.get(td);
      if (arr) arr[p] = ratio;

      if (td === 21) minRatioByPathAt21[p] = minRatio;
      else if (td === 63) {
        minRatioByPathAt63[p] = minRatio;
        maxRatioByPathAt63[p] = maxRatio;
      } else if (td === 126) {
        minRatioByPathAt126[p] = minRatio;
      } else if (td === 252) {
        minRatioByPathAt252[p] = minRatio;
        maxRatioByPathAt252[p] = maxRatio;
      }
    }
  }

  const monteCarloFan: FanStepPoint[] = STEP_GRID_TD.map((td) => {
    const arr = Array.from(gridMap.get(td)!).sort((a, b) => a - b);
    const r5 = quantileSorted(arr, 0.05, 5) ?? 1;
    const r25 = quantileSorted(arr, 0.25, 5) ?? 1;
    const r50 = quantileSorted(arr, 0.5, 5) ?? 1;
    const r75 = quantileSorted(arr, 0.75, 5) ?? 1;
    const r95 = quantileSorted(arr, 0.95, 5) ?? 1;

    return {
      stepTd: td,
      horizonLabel: formatHorizonLabel(td),
      spxP5: round2(currentSpx * r5),
      spxP25: round2(currentSpx * r25),
      spxP50: round2(currentSpx * r50),
      spxP75: round2(currentSpx * r75),
      spxP95: round2(currentSpx * r95),
      qqqP5: scaleSpxRatioToQqqPrice(r5, currentQqq, qqqBeta),
      qqqP25: scaleSpxRatioToQqqPrice(r25, currentQqq, qqqBeta),
      qqqP50: scaleSpxRatioToQqqPrice(r50, currentQqq, qqqBeta),
      qqqP75: scaleSpxRatioToQqqPrice(r75, currentQqq, qqqBeta),
      qqqP95: scaleSpxRatioToQqqPrice(r95, currentQqq, qqqBeta),
    };
  });

  const touchPct = (arr: Float64Array, thresholdRatio: number): number => {
    let hits = 0;
    for (let i = 0; i < arr.length; i += 1) {
      if (arr[i]! <= thresholdRatio) hits += 1;
    }
    return round1((hits / arr.length) * 100);
  };

  const analogTouchPct = (td: number, ddPct: number): number | null => {
    let totalW = 0;
    let hitW = 0;
    for (const c of analogCurves) {
      const dd = c.maxDdByTd.get(td);
      if (dd === undefined) continue;
      totalW += c.weight;
      if (dd >= ddPct) hitW += c.weight;
    }
    return totalW > 0 ? round1((hitW / totalW) * 100) : null;
  };

  const horizons: Array<{ label: "1M" | "3M" | "6M" | "12M"; td: number; arr: Float64Array }> = [
    { label: "1M", td: 21, arr: minRatioByPathAt21 },
    { label: "3M", td: 63, arr: minRatioByPathAt63 },
    { label: "6M", td: 126, arr: minRatioByPathAt126 },
    { label: "12M", td: 252, arr: minRatioByPathAt252 },
  ];

  const touchProbabilities: MonteCarloTouchRow[] = horizons.map((h) => ({
    horizonLabel: h.label,
    horizonTd: h.td,
    mcTouch10Pct: touchPct(h.arr, 0.9),
    mcTouch20Pct: touchPct(h.arr, 0.8),
    mcTouch30Pct: touchPct(h.arr, 0.7),
    analogTouch10Pct: analogTouchPct(h.td, 10),
    analogTouch20Pct: analogTouchPct(h.td, 20),
    analogTouch30Pct: analogTouchPct(h.td, 30),
  }));

  // 3) Material disagreement detection between Primary (Analog) and Secondary (MC)
  const a12 = analogFan.at(-1)!;
  const m12 = monteCarloFan.at(-1)!;
  const aMedRet12 = currentSpx > 0 ? (a12.spxP50 / currentSpx - 1) * 100 : 0;
  const mMedRet12 = currentSpx > 0 ? (m12.spxP50 / currentSpx - 1) * 100 : 0;
  const aP5Ret12 = currentSpx > 0 ? (a12.spxP5 / currentSpx - 1) * 100 : 0;
  const mP5Ret12 = currentSpx > 0 ? (m12.spxP5 / currentSpx - 1) * 100 : 0;

  const touch12 = touchProbabilities.find((t) => t.horizonLabel === "12M")!;
  const touch20Gap =
    touch12.analogTouch20Pct !== null
      ? Math.abs(touch12.mcTouch20Pct - touch12.analogTouch20Pct)
      : 0;
  const medianGap = Math.abs(aMedRet12 - mMedRet12);
  const tailGap = Math.abs(aP5Ret12 - mP5Ret12);

  const reasons: string[] = [];
  if (medianGap >= 5.5) {
    const dir = aMedRet12 < mMedRet12 ? "lower" : "higher";
    reasons.push(
      `12M median return differs by ${medianGap.toFixed(1)}pp: Historical analogs project ${aMedRet12 >= 0 ? "+" : ""}${aMedRet12.toFixed(1)}% (${dir}) vs Monte Carlo ${mMedRet12 >= 0 ? "+" : ""}${mMedRet12.toFixed(1)}%.`
    );
  }
  if (tailGap >= 7.5) {
    reasons.push(
      `5th-percentile 12M left tail differs by ${tailGap.toFixed(1)}pp (Analog ${aP5Ret12.toFixed(1)}% vs MC ${mP5Ret12.toFixed(1)}%).`
    );
  }
  if (touch20Gap >= 8.0 && touch12.analogTouch20Pct !== null) {
    reasons.push(
      `12M -20% drawdown touch odds differ by ${touch20Gap.toFixed(1)}pp (Analogs ${touch12.analogTouch20Pct}% vs MC ${touch12.mcTouch20Pct}%).`
    );
  }

  const severity: "none" | "moderate" | "material" =
    reasons.length >= 2 || medianGap >= 8 || touch20Gap >= 12 || tailGap >= 10
      ? "material"
      : reasons.length === 1
        ? "moderate"
        : "none";

  // 4) Key Levels Table for SPX and QQQ (with exact MC touch probabilities at 3M & 12M)
  const spxAth = getAllTimeHigh(pointsMap, "yahoo:^GSPC", evalDate) ?? currentSpx;
  const qqqAth = getAllTimeHigh(pointsMap, "yahoo:QQQ", evalDate) ?? currentQqq;
  const spx200 = getSma(pointsMap, "yahoo:^GSPC", 200, evalDate);
  const qqq200 = getSma(pointsMap, "yahoo:QQQ", 200, evalDate);
  const spx52w = get52WeekHighLow(pointsMap, "yahoo:^GSPC", 365, evalDate);
  const qqq52w = get52WeekHighLow(pointsMap, "yahoo:QQQ", 365, evalDate);
  const spx2y = get52WeekHighLow(pointsMap, "yahoo:^GSPC", 730, evalDate);
  const qqq2y = get52WeekHighLow(pointsMap, "yahoo:QQQ", 730, evalDate);

  const touchPctAbove = (arr: Float64Array, thresholdRatio: number): number => {
    let hits = 0;
    for (let i = 0; i < arr.length; i += 1) {
      if (arr[i]! >= thresholdRatio) hits += 1;
    }
    return round1((hits / arr.length) * 100);
  };

  const mcTouchLevelPct = (
    targetPrice: number,
    spotPrice: number,
    minArr: Float64Array,
    maxArr: Float64Array,
    isQqq: boolean
  ): number | null => {
    if (spotPrice <= 0 || targetPrice <= 0) return null;
    if (targetPrice === spotPrice) return 100.0;
    if (targetPrice > spotPrice) {
      const upsideBeta = Math.max(1.15, qqqBeta * 0.95);
      const rawGain = targetPrice / spotPrice - 1;
      const spxEquivGain = isQqq ? rawGain / upsideBeta : rawGain;
      return touchPctAbove(maxArr, 1 + spxEquivGain);
    }
    const rawDrop = 1 - targetPrice / spotPrice;
    const spxEquivDrop = isQqq ? rawDrop / qqqBeta : rawDrop;
    const thresholdRatio = 1 - spxEquivDrop;
    if (thresholdRatio <= 0.1) return 0;
    return touchPct(minArr, thresholdRatio);
  };

  const makeLevelRows = (
    symbol: "SPX" | "QQQ",
    spot: number,
    ath: number,
    sma200: number | null,
    low52w: number | null,
    low2y: number | null
  ): KeyLevelRow[] => {
    const isQqq = symbol === "QQQ";
    const candidates: Array<{ label: string; level: number | null; note: string }> = [
      {
        label: "-10% from ATH (Correction)",
        level: round2(ath * 0.9),
        note: `ATH ${Math.round(ath).toLocaleString()} x 0.90`,
      },
      {
        label: "200-Day Moving Average",
        level: sma200,
        note:
          sma200 && sma200 > spot
            ? "Institutional trend resistance (reclaim)"
            : "Institutional trend support",
      },
      {
        label: "Prior 52-Week Low",
        level: low52w,
        note: "12-month realized floor",
      },
      {
        label: "-20% from ATH (Bear threshold)",
        level: round2(ath * 0.8),
        note: `ATH ${Math.round(ath).toLocaleString()} x 0.80`,
      },
      {
        label: "Prior 2-Year Low",
        level: low2y,
        note: "Multi-year cycle low",
      },
      {
        label: "-30% from ATH (Crisis level)",
        level: round2(ath * 0.7),
        note: `ATH ${Math.round(ath).toLocaleString()} x 0.70`,
      },
    ];

    const out: KeyLevelRow[] = [];
    for (const c of candidates) {
      if (c.level === null || c.level <= 0) continue;
      const distPct = spot > 0 ? round1(((c.level - spot) / spot) * 100) : 0;
      out.push({
        symbol,
        label: c.label,
        levelPrice: Math.round(c.level * 100) / 100,
        distancePct: distPct,
        mcTouch3mPct: mcTouchLevelPct(c.level, spot, minRatioByPathAt63, maxRatioByPathAt63, isQqq),
        mcTouch12mPct: mcTouchLevelPct(
          c.level,
          spot,
          minRatioByPathAt252,
          maxRatioByPathAt252,
          isQqq
        ),
        basisNote: c.note,
      });
    }
    return out;
  };

  const keyLevels: KeyLevelRow[] = [
    ...makeLevelRows("SPX", currentSpx, spxAth, spx200, spx52w.low, spx2y.low),
    ...makeLevelRows("QQQ", currentQqq, qqqAth, qqq200, qqq52w.low, qqq2y.low),
  ];

  return {
    asOfDate: evalDate,
    currentSpx: round2(currentSpx),
    currentQqq: round2(currentQqq),
    qqqDownsideBeta: qqqBeta,
    qqqBetaSampleDays: betaInfo.sampleDays,
    qqqBetaUsedFallback: betaInfo.usedFallback,
    analogCount: analogCurves.length,
    mcPaths,
    mcSeed: seed,
    calmAnnVolPct: round1(regime.sigmaCalmDaily * Math.sqrt(252) * 100),
    stressedAnnVolPct: round1(regime.sigmaStressDaily * Math.sqrt(252) * 100),
    initialStressedWeightPct: round1(regime.initialStressProb * 100),
    analogFan,
    monteCarloFan,
    touchProbabilities,
    materialDisagreement: {
      hasDisagreement: severity !== "none",
      severity,
      headline:
        severity === "material"
          ? "Material divergence between Historical Analogs and Two-Regime Monte Carlo"
          : severity === "moderate"
            ? "Moderate divergence between Historical Analogs and Monte Carlo"
            : "Historical Analogs and Two-Regime Monte Carlo broadly aligned",
      reasons:
        reasons.length > 0
          ? reasons
          : [
              `Both models align within tolerance (12M median gap ${medianGap.toFixed(1)}pp, 20% touch gap ${touch20Gap.toFixed(1)}pp).`,
            ],
    },
    keyLevels,
  };
}
