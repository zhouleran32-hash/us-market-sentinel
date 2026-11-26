import type { AnalogReport } from "@/lib/risk/analogs";
import type { CalibrationReport } from "@/lib/risk/calibration";
import type { SeriesPointLite } from "@/lib/risk/core-model";
import type { CompositeRiskResult } from "@/lib/risk/scoring";
import type {
  EarlyWarningSignal,
  EarlyWarningStatus,
  NearTermScenarioItem,
  NearTermScenarioReport,
} from "@/lib/scenarios/types";
import {
  applyLogitTiltPct,
  clamp,
  estimateQqqDownsideBeta,
  getLatestValue,
  getSma,
  getTrailingChange,
  round1,
  round2,
} from "@/lib/scenarios/utils";

const SIGNAL_METADATA: Record<
  string,
  { triggerShort: string; plainMeaning: string; progress: (v: number) => number }
> = {
  a_vix_calm: {
    triggerShort: "trigger 16 or lower",
    plainMeaning: "Calm volatility supports steady market gains.",
    progress: (v) => clamp(((26 - v) / 10) * 100, 0, 100),
  },
  a_hy_tight: {
    triggerShort: "trigger 330 bps or lower",
    plainMeaning: "Tight corporate spreads signal healthy risk appetite.",
    progress: (v) => clamp(((500 - v) / 170) * 100, 0, 100),
  },
  a_spx_above50: {
    triggerShort: "trigger +1% above 50-DMA",
    plainMeaning: "Index momentum remains positive above its 50-day average.",
    progress: (v) => clamp(((v + 5) / 6) * 100, 0, 100),
  },
  b_vix_range: {
    triggerShort: "trigger 15.5 to 22",
    plainMeaning: "Moderate volatility points toward choppy sideways swings.",
    progress: (v) => (v >= 15.5 && v <= 22 ? 85 : 40),
  },
  b_term_struct: {
    triggerShort: "trigger 0.86 to 0.98",
    plainMeaning: "Short-term fear remains below medium-term expectations.",
    progress: (v) => clamp((v / 1.0) * 100, 0, 100),
  },
  b_near50: {
    triggerShort: "within 3.5% of 50-DMA",
    plainMeaning: "Index price hovers near its medium-term trend line.",
    progress: (v) => clamp((1 - Math.abs(v) / 8) * 100, 0, 100),
  },
  c_vix_elevated: {
    triggerShort: "trigger 19",
    plainMeaning: "Volatility has moved above the 19 correction-warning level.",
    progress: (v) => clamp(((v - 12) / (22 - 12)) * 100, 0, 100),
  },
  c_spx_below50: {
    triggerShort: "trigger 0% (below 50-DMA)",
    plainMeaning: "S&P 500 is below its 50-day average, showing fading momentum.",
    progress: (v) => clamp(((-v + 2) / 5) * 100, 0, 100),
  },
  c_put_call: {
    triggerShort: "trigger 0.82",
    plainMeaning: "Options traders are buying heavier downside protection.",
    progress: (v) => clamp(((v - 0.6) / (0.95 - 0.6)) * 100, 0, 100),
  },
  d_hy_widening: {
    triggerShort: "trigger 375 bps",
    plainMeaning: "Junk bond credit spreads widen when recession fear grows.",
    progress: (v) => clamp(((v - 250) / (450 - 250)) * 100, 0, 100),
  },
  d_vix_backw: {
    triggerShort: "trigger 0.98",
    plainMeaning: "Short-term fear exceeds 3-month volatility, signaling acute stress.",
    progress: (v) => clamp(((v - 0.8) / (1.04 - 0.8)) * 100, 0, 100),
  },
  d_spx_below200: {
    triggerShort: "trigger 0% (below 200-DMA)",
    plainMeaning: "Losing the 200-day average weakens long-term trend support.",
    progress: (v) => clamp(((-v + 3) / 6) * 100, 0, 100),
  },
  e_hy_spike: {
    triggerShort: "trigger +35 bps in 1 week",
    plainMeaning: "Sudden weekly credit widening warns of forced deleveraging.",
    progress: (v) => clamp((v / 75) * 100, 0, 100),
  },
  e_vix_crisis: {
    triggerShort: "trigger 26",
    plainMeaning: "Crisis-level volatility indicates disorderly equity hedging.",
    progress: (v) => clamp(((v - 15) / (34 - 15)) * 100, 0, 100),
  },
  e_sahm_trigger: {
    triggerShort: "trigger 0.35% (recession 0.50%)",
    plainMeaning: "Rising unemployment relative to its 12-month low flags recession risk.",
    progress: (v) => clamp((v / 0.5) * 100, 0, 100),
  },
};

function makeSignal(
  id: string,
  label: string,
  seriesId: string,
  value: number | null,
  formatVal: (v: number) => string,
  thresholdLabel: string,
  evalStatus: (v: number) => EarlyWarningStatus
): EarlyWarningSignal {
  const meta = SIGNAL_METADATA[id];
  if (value === null || !Number.isFinite(value)) {
    return {
      id,
      label,
      status: "not_seen",
      currentValueLabel: "N/A",
      thresholdLabel,
      triggerShort: meta?.triggerShort,
      plainMeaning: meta?.plainMeaning ?? thresholdLabel,
      progressPct: 0,
      seriesId,
    };
  }
  return {
    id,
    label,
    status: evalStatus(value),
    currentValueLabel: formatVal(value),
    thresholdLabel,
    triggerShort: meta?.triggerShort,
    plainMeaning: meta?.plainMeaning ?? thresholdLabel,
    progressPct: Math.round(meta ? meta.progress(value) : 50),
    seriesId,
  };
}

function getPreferredHyOas(
  pointsMap: Map<string, SeriesPointLite[]>,
  asOfDate?: string
): {
  seriesId: string;
  level: number | null;
  change1w: number | null;
} {
  const hy = getLatestValue(pointsMap, "fred:BAMLH0A0HYM2", asOfDate);
  if (hy !== null) {
    return {
      seriesId: "fred:BAMLH0A0HYM2",
      level: hy,
      change1w: getTrailingChange(pointsMap, "fred:BAMLH0A0HYM2", 7, "diff", asOfDate),
    };
  }
  const baa = getLatestValue(pointsMap, "fred:BAA10Y", asOfDate);
  return {
    seriesId: "fred:BAA10Y",
    // BAA10Y is scaled ~120bps lower than HY OAS historically; convert approximately for fallback display only when BAML missing
    level: baa !== null ? round1(baa * 1.65) : null,
    change1w: getTrailingChange(pointsMap, "fred:BAA10Y", 7, "diff", asOfDate),
  };
}

function getPreferredVix(
  pointsMap: Map<string, SeriesPointLite[]>,
  asOfDate?: string
): {
  seriesId: string;
  level: number | null;
} {
  const cboe = getLatestValue(pointsMap, "cboe:VIX", asOfDate);
  if (cboe !== null) return { seriesId: "cboe:VIX", level: cboe };
  return { seriesId: "fred:VIXCLS", level: getLatestValue(pointsMap, "fred:VIXCLS", asOfDate) };
}

function scaleRangeToPrices(
  currentPrice: number | null,
  returnRange: [number, number]
): [number, number] {
  if (currentPrice === null || currentPrice <= 0) return [0, 0];
  return [
    Math.round(currentPrice * (1 + returnRange[0] / 100)),
    Math.round(currentPrice * (1 + returnRange[1] / 100)),
  ];
}

function pickMatchingEpisodes(analogs: AnalogReport, minDd: number, maxDd: number): string[] {
  const filtered = analogs.allAnalogs
    .filter((a) => {
      const dd = a.forwardMaxDrawdowns["3M"];
      return dd !== null && dd >= minDd && dd < maxDd;
    })
    .slice(0, 3)
    .map((a) => `${a.date} (3M DD -${a.forwardMaxDrawdowns["3M"]?.toFixed(1)}%)`);
  if (filtered.length > 0) return filtered;
  return analogs.allAnalogs.slice(0, 2).map((a) => `${a.date} (${a.similarityPct}% match)`);
}

export function buildNearTermScenarios(params: {
  pointsMap: Map<string, SeriesPointLite[]>;
  calibration: CalibrationReport;
  analogs: AnalogReport;
  riskResult: CompositeRiskResult;
  newsTiltLogit?: number;
  asOfDate?: string;
}): NearTermScenarioReport {
  const { pointsMap, calibration, analogs, riskResult, newsTiltLogit = 0, asOfDate } = params;
  const evalDate = asOfDate ?? calibration.asOfDate;

  const currentSpx = getLatestValue(pointsMap, "yahoo:^GSPC", evalDate);
  const currentQqq = getLatestValue(pointsMap, "yahoo:QQQ", evalDate);
  const qqqBetaInfo = estimateQqqDownsideBeta(pointsMap, evalDate);
  const qqqBeta = qqqBetaInfo.beta;

  const bucket =
    calibration.buckets.find((b) => b.bucketId === calibration.currentBucketId) ??
    calibration.buckets[Math.floor(calibration.buckets.length / 2)]!;

  const getCore3mProb = (thresholdPct: 10 | 20 | 30): number => {
    const cell = bucket?.cells.find((c) => c.horizon === "3m" && c.thresholdPct === thresholdPct);
    return cell?.baseProbPct ?? (thresholdPct === 10 ? 12 : thresholdPct === 20 ? 4 : 1.5);
  };

  const getAnalog3mProb = (thresholdPct: 10 | 20 | 30, fallback: number): number => {
    const valid = analogs.allAnalogs.filter((a) => a.forwardMaxDrawdowns["3M"] !== null);
    if (valid.length < 3) return fallback;
    let totalW = 0;
    let hitW = 0;
    for (const a of valid) {
      const w = Math.max(0.05, a.similarityPct / 100);
      totalW += w;
      if ((a.forwardMaxDrawdowns["3M"] ?? 0) >= thresholdPct) {
        hitW += w;
      }
    }
    return totalW > 0 ? round1((hitW / totalW) * 100) : fallback;
  };

  const core10 = getCore3mProb(10);
  const core20 = getCore3mProb(20);
  const core30 = getCore3mProb(30);

  const analog10 = getAnalog3mProb(10, core10);
  const analog20 = getAnalog3mProb(20, core20);
  const analog30 = getAnalog3mProb(30, core30);

  const blend10 = round1(0.6 * core10 + 0.4 * analog10);
  const blend20 = round1(0.6 * core20 + 0.4 * analog20);
  const blend30 = round1(0.6 * core30 + 0.4 * analog30);

  const tilted30 = clamp(applyLogitTiltPct(blend30, newsTiltLogit), 0.3, 95);
  const tilted20 = Math.max(tilted30 + 0.2, applyLogitTiltPct(blend20, newsTiltLogit));
  const tilted10 = Math.max(tilted20 + 0.5, applyLogitTiltPct(blend10, newsTiltLogit));

  // Allocate strictly in 0.1% integer tenths so C+D+E == P(>=10), D+E == P(>=20), E == P(>=30), sum == 100.0
  const eTenths = clamp(Math.round(tilted30 * 10), 2, 900);
  const deTenths = clamp(Math.round(tilted20 * 10), eTenths + 2, 950);
  const cdeTenths = clamp(Math.round(tilted10 * 10), deTenths + 5, 980);

  const dTenths = deTenths - eTenths;
  const cTenths = cdeTenths - deTenths;
  const remTenths = 1000 - cdeTenths;

  // Split remaining (<10% DD) mass into A (Grind higher) vs B (Choppy range) using analog calm outcomes + risk score tilt
  const benignAnalogs = analogs.allAnalogs.filter(
    (a) => a.forwardMaxDrawdowns["3M"] !== null && (a.forwardMaxDrawdowns["3M"] ?? 100) < 10
  );
  let grindWeight = 0;
  let totalBenignWeight = 0;
  for (const a of benignAnalogs) {
    const w = Math.max(0.05, a.similarityPct / 100);
    totalBenignWeight += w;
    if ((a.forwardReturns["3M"] ?? 0) > 1.0 && (a.forwardMaxDrawdowns["3M"] ?? 99) < 5.0) {
      grindWeight += w;
    }
  }
  const analogGrindShare =
    totalBenignWeight > 0 ? clamp(grindWeight / totalBenignWeight, 0.2, 0.8) : 0.55;
  // Blend analog benign split with risk-score tilt (lower risk favors Grind higher over Choppy range)
  const riskComfort = clamp(1 - riskResult.compositeScore / 10, 0.15, 0.85);
  const grindShare = clamp(0.6 * analogGrindShare + 0.4 * riskComfort, 0.15, 0.85);

  const aTenths = Math.round(remTenths * grindShare);
  const bTenths = remTenths - aTenths;

  const probA = aTenths / 10;
  const probB = bTenths / 10;
  const probC = cTenths / 10;
  const probD = dTenths / 10;
  const probE = eTenths / 10;

  const p10Reconciled = round1(probC + probD + probE);
  const p20Reconciled = round1(probD + probE);
  const p30Reconciled = round1(probE);

  // Live early-warning telemetry
  const vixInfo = getPreferredVix(pointsMap, evalDate);
  const hyInfo = getPreferredHyOas(pointsMap, evalDate);
  const spx50 = getSma(pointsMap, "yahoo:^GSPC", 50, evalDate);
  const spx200 = getSma(pointsMap, "yahoo:^GSPC", 200, evalDate);
  const spxDist50 =
    currentSpx && spx50 && spx50 > 0 ? round2(((currentSpx - spx50) / spx50) * 100) : null;
  const spxDist200 =
    currentSpx && spx200 && spx200 > 0 ? round2(((currentSpx - spx200) / spx200) * 100) : null;
  const vixTerm = getLatestValue(pointsMap, "derived:VIX_TERM_RATIO", evalDate);
  const putCall = getLatestValue(pointsMap, "cboe:PUT_CALL", evalDate);
  const sahm = getLatestValue(pointsMap, "fred:SAHMREALTIME", evalDate);

  const effSamples = Math.max(8, bucket.independentEpisodes + analogs.analogCount);
  const uncertaintyBand = (pPct: number): [number, number] => {
    const p = clamp(pPct / 100, 0.005, 0.995);
    const se = Math.sqrt((p * (1 - p)) / effSamples);
    const margin = Math.max(2.0, round1(1.645 * se * 100));
    return [round1(Math.max(0.1, pPct - margin)), round1(Math.min(99.5, pPct + margin))];
  };

  const upsideMult = round2(Math.max(1.15, qqqBeta * 0.95));
  const spxA: [number, number] = [3, 9];
  const qqqA: [number, number] = [round1(3 * upsideMult), round1(9 * upsideMult)];
  const spxB: [number, number] = [-5, 4];
  const qqqB: [number, number] = [round1(-5 * qqqBeta), round1(4 * upsideMult)];
  const spxC: [number, number] = [-16, -7];
  const qqqC: [number, number] = [round1(-16 * qqqBeta), round1(-7 * qqqBeta)];
  const spxD: [number, number] = [-27, -15];
  const qqqD: [number, number] = [round1(-27 * qqqBeta), round1(-15 * qqqBeta)];
  const spxE: [number, number] = [-42, -26];
  const qqqE: [number, number] = [round1(-42 * qqqBeta), round1(-26 * qqqBeta)];

  const newsLabel =
    Math.abs(newsTiltLogit) < 0.001
      ? "news tilt +0.00 logit"
      : `news tilt ${newsTiltLogit > 0 ? "+" : ""}${newsTiltLogit.toFixed(2)} logit`;

  const scenarios: NearTermScenarioItem[] = [
    {
      id: "A",
      code: "A",
      name: "Grind higher (<5% dip)",
      shortLabel: "Grind higher",
      drawdownBucketLabel: "Max DD < 5% & positive 3M",
      horizonLabel: "1-3 months",
      probabilityPct: probA,
      uncertaintyRangePct: uncertaintyBand(probA),
      spxReturnRangePct: spxA,
      spxPriceRange: scaleRangeToPrices(currentSpx, spxA),
      qqqReturnRangePct: qqqA,
      qqqPriceRange: scaleRangeToPrices(currentQqq, qqqA),
      triggerDescription:
        "Steady growth, contained credit spreads, and low realized volatility allow systematic inflows and buybacks to walk equities higher.",
      unfoldingSigns: [
        "VIX stays anchored below 17 and VIX/VIX3M stays well under 0.92.",
        "HY OAS stays below 350 bps with steady breadth participation (RSP/SPY firm).",
        "S&P 500 holds above its 50-day moving average on minor pullbacks.",
      ],
      signals: [
        makeSignal(
          "a_vix_calm",
          "VIX suppressed",
          vixInfo.seriesId,
          vixInfo.level,
          (v) => v.toFixed(1),
          "<= 16 confirmed / <= 19 partly",
          (v) => (v <= 16 ? "confirmed" : v <= 19 ? "partly_seen" : "not_seen")
        ),
        makeSignal(
          "a_hy_tight",
          "HY OAS contained",
          hyInfo.seriesId,
          hyInfo.level,
          (v) => `${Math.round(v)} bps`,
          "<= 330 bps confirmed / <= 380 partly",
          (v) => (v <= 330 ? "confirmed" : v <= 380 ? "partly_seen" : "not_seen")
        ),
        makeSignal(
          "a_spx_above50",
          "S&P 500 vs 50-DMA",
          "yahoo:^GSPC",
          spxDist50,
          (v) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`,
          ">= +1% confirmed / >= -1% partly",
          (v) => (v >= 1 ? "confirmed" : v >= -1 ? "partly_seen" : "not_seen")
        ),
      ],
      matchingEpisodes: analogs.allAnalogs
        .filter(
          (a) => (a.forwardMaxDrawdowns["3M"] ?? 99) < 5 && (a.forwardReturns["3M"] ?? -99) > 1
        )
        .slice(0, 3)
        .map((a) => `${a.date} (3M +${a.forwardReturns["3M"]?.toFixed(1)}%)`),
      formulaAudit: {
        thresholdLabel: "P(DD < 10%) Grind Share",
        core3mPct: round1(100 - core10),
        analog3mPct: round1(100 - analog10),
        blendedBeforeNewsPct: round1(100 - blend10),
        newsTiltLogit,
        reconciledThresholdPct: probA,
        formulaText: `How we got ${probA}%: Residual below -10% correction (${round1(100 - p10Reconciled)}%) split ${Math.round(grindShare * 100)}% Grind Higher / ${Math.round((1 - grindShare) * 100)}% Choppy Range from calm analog outcomes and current risk level.`,
      },
      tone: "emerald",
    },
    {
      id: "B",
      code: "B",
      name: "Choppy range (5–10% swings)",
      shortLabel: "Choppy range",
      drawdownBucketLabel: "Max DD < 10% (sideways / chop)",
      horizonLabel: "1-3 months",
      probabilityPct: probB,
      uncertaintyRangePct: uncertaintyBand(probB),
      spxReturnRangePct: spxB,
      spxPriceRange: scaleRangeToPrices(currentSpx, spxB),
      qqqReturnRangePct: qqqB,
      qqqPriceRange: scaleRangeToPrices(currentQqq, qqqB),
      triggerDescription:
        "Competing forces — rich valuations and rate uncertainty vs resilient earnings — trap indexes inside a choppy 5–9% trading band.",
      unfoldingSigns: [
        "VIX oscillates between 15 and 22 without persistent backwardation.",
        "Sector rotation replaces broad index trend acceleration.",
        "S&P 500 trades within +/- 4% of its 50-day moving average.",
      ],
      signals: [
        makeSignal(
          "b_vix_range",
          "VIX in chop zone",
          vixInfo.seriesId,
          vixInfo.level,
          (v) => v.toFixed(1),
          "15.5–22 confirmed",
          (v) =>
            v >= 15.5 && v <= 22 ? "confirmed" : v >= 13 && v <= 25 ? "partly_seen" : "not_seen"
        ),
        makeSignal(
          "b_term_struct",
          "VIX / VIX3M term ratio",
          "derived:VIX_TERM_RATIO",
          vixTerm,
          (v) => v.toFixed(2),
          "0.86–0.98 confirmed",
          (v) =>
            v >= 0.86 && v <= 0.98 ? "confirmed" : v >= 0.8 && v < 1.02 ? "partly_seen" : "not_seen"
        ),
        makeSignal(
          "b_near50",
          "S&P 500 proximity to 50-DMA",
          "yahoo:^GSPC",
          spxDist50,
          (v) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`,
          "|dist| <= 3.5% confirmed",
          (v) => (Math.abs(v) <= 3.5 ? "confirmed" : Math.abs(v) <= 6 ? "partly_seen" : "not_seen")
        ),
      ],
      matchingEpisodes: pickMatchingEpisodes(analogs, 5, 10),
      formulaAudit: {
        thresholdLabel: "P(DD < 10%) Range Share",
        core3mPct: round1(100 - core10),
        analog3mPct: round1(100 - analog10),
        blendedBeforeNewsPct: round1(100 - blend10),
        newsTiltLogit,
        reconciledThresholdPct: probB,
        formulaText: `How we got ${probB}%: Remaining ${round1(100 - p10Reconciled)}% sub-10% drawdown mass minus ${probA}% Grind Higher = ${probB}% Choppy Range.`,
      },
      tone: "sky",
    },
    {
      id: "C",
      code: "C",
      name: "Healthy correction (10–20% drop)",
      shortLabel: "Correction (10–20%)",
      drawdownBucketLabel: "10% <= Max DD < 20%",
      horizonLabel: "1-3 months",
      probabilityPct: probC,
      uncertaintyRangePct: uncertaintyBand(probC),
      spxReturnRangePct: spxC,
      spxPriceRange: scaleRangeToPrices(currentSpx, spxC),
      qqqReturnRangePct: qqqC,
      qqqPriceRange: scaleRangeToPrices(currentQqq, qqqC),
      triggerDescription:
        "Crowded positioning unwinds cleanly without breaking corporate credit markets; growth slows or yields spike enough to force multiple digestion.",
      unfoldingSigns: [
        "S&P 500 loses its 50-day moving average as VIX breaks above 20.",
        "Equity put/call ratio jumps > 0.85 while HY OAS stays orderly (< 425 bps).",
        "High-beta QQQ lags SPY by > 2% over 2 weeks.",
      ],
      signals: [
        makeSignal(
          "c_vix_elevated",
          "VIX breaking above 19",
          vixInfo.seriesId,
          vixInfo.level,
          (v) => v.toFixed(1),
          ">= 19 partly / >= 22 confirmed",
          (v) => (v >= 22 ? "confirmed" : v >= 19 ? "partly_seen" : "not_seen")
        ),
        makeSignal(
          "c_spx_below50",
          "S&P 500 below 50-DMA",
          "yahoo:^GSPC",
          spxDist50,
          (v) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`,
          "<= 0% partly / <= -2.5% confirmed",
          (v) => (v <= -2.5 ? "confirmed" : v <= 0 ? "partly_seen" : "not_seen")
        ),
        makeSignal(
          "c_put_call",
          "CBOE Put/Call hedging",
          "cboe:PUT_CALL",
          putCall,
          (v) => v.toFixed(2),
          ">= 0.82 partly / >= 0.95 confirmed",
          (v) => (v >= 0.95 ? "confirmed" : v >= 0.82 ? "partly_seen" : "not_seen")
        ),
      ],
      matchingEpisodes: pickMatchingEpisodes(analogs, 10, 20),
      formulaAudit: {
        thresholdLabel: "P(DD >= 10%) - P(DD >= 20%)",
        core3mPct: round1(core10 - core20),
        analog3mPct: round1(analog10 - analog20),
        blendedBeforeNewsPct: round1(blend10 - blend20),
        newsTiltLogit,
        reconciledThresholdPct: p10Reconciled,
        formulaText: `How we got ${probC}%: P(>=10% in 3M) blends 60% Core (${core10}%) + 40% Analogs (${analog10}%) + ${newsLabel} -> ${p10Reconciled}%; subtracting P(>=20% in 3M) = ${p20Reconciled}% yields ${probC}%.`,
      },
      tone: "amber",
    },
    {
      id: "D",
      code: "D",
      name: "Bear leg (20–30% drop)",
      shortLabel: "Bear leg (20–30%)",
      drawdownBucketLabel: "20% <= Max DD < 30%",
      horizonLabel: "1-3 months",
      probabilityPct: probD,
      uncertaintyRangePct: uncertaintyBand(probD),
      spxReturnRangePct: spxD,
      spxPriceRange: scaleRangeToPrices(currentSpx, spxD),
      qqqReturnRangePct: qqqD,
      qqqPriceRange: scaleRangeToPrices(currentQqq, qqqD),
      triggerDescription:
        "Earnings downgrades or restrictive financing push the market through its 200-DMA, forcing institutional de-grossing and credit spread repricing.",
      unfoldingSigns: [
        "HY OAS breaks above 400 bps and widens persistently week-over-week.",
        "VIX term structure flips into backwardation (VIX / VIX3M >= 1.00).",
        "S&P 500 loses its 200-day moving average with failed bounce attempts.",
      ],
      signals: [
        makeSignal(
          "d_hy_widening",
          "HY OAS stress widening",
          hyInfo.seriesId,
          hyInfo.level,
          (v) => `${Math.round(v)} bps`,
          ">= 375 partly / >= 450 confirmed",
          (v) => (v >= 450 ? "confirmed" : v >= 375 ? "partly_seen" : "not_seen")
        ),
        makeSignal(
          "d_vix_backw",
          "Vol term backwardation",
          "derived:VIX_TERM_RATIO",
          vixTerm,
          (v) => v.toFixed(2),
          ">= 0.98 partly / >= 1.04 confirmed",
          (v) => (v >= 1.04 ? "confirmed" : v >= 0.98 ? "partly_seen" : "not_seen")
        ),
        makeSignal(
          "d_spx_below200",
          "S&P 500 below 200-DMA",
          "yahoo:^GSPC",
          spxDist200,
          (v) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`,
          "<= 1% partly / <= -2% confirmed",
          (v) => (v <= -2 ? "confirmed" : v <= 1 ? "partly_seen" : "not_seen")
        ),
      ],
      matchingEpisodes: pickMatchingEpisodes(analogs, 20, 30),
      formulaAudit: {
        thresholdLabel: "P(DD >= 20%) - P(DD >= 30%)",
        core3mPct: round1(core20 - core30),
        analog3mPct: round1(analog20 - analog30),
        blendedBeforeNewsPct: round1(blend20 - blend30),
        newsTiltLogit,
        reconciledThresholdPct: p20Reconciled,
        formulaText: `How we got ${probD}%: P(>=20% in 3M) blends 60% Core (${core20}%) + 40% Analogs (${analog20}%) + ${newsLabel} -> ${p20Reconciled}%; subtracting P(>=30%) = ${p30Reconciled}% yields ${probD}%.`,
      },
      tone: "orange",
    },
    {
      id: "E",
      code: "E",
      name: "Systemic crash (>=30% drop)",
      shortLabel: "Crash (>=30%)",
      drawdownBucketLabel: "Max DD >= 30%",
      horizonLabel: "1-3 months",
      probabilityPct: probE,
      uncertaintyRangePct: uncertaintyBand(probE),
      spxReturnRangePct: spxE,
      spxPriceRange: scaleRangeToPrices(currentSpx, spxE),
      qqqReturnRangePct: qqqE,
      qqqPriceRange: scaleRangeToPrices(currentQqq, qqqE),
      triggerDescription:
        "Multi-pillar contagion: credit freeze, labor-market Sahm trigger or exogenous shock drives forced liquidations across equities and credit.",
      unfoldingSigns: [
        "HY OAS jumps >= +50 bps in a single week toward crisis levels (> 550 bps).",
        "VIX spikes above 30 while correlations surge across all asset classes.",
        "Sahm Rule triggers (>= 0.50pp) or Composite Risk exceeds 7.0.",
      ],
      signals: [
        makeSignal(
          "e_hy_spike",
          "HY OAS 1W shock",
          hyInfo.seriesId,
          hyInfo.change1w,
          (v) => `${v >= 0 ? "+" : ""}${Math.round(v)} bps`,
          ">= +35 bps partly / >= +75 confirmed",
          (v) => (v >= 75 ? "confirmed" : v >= 35 ? "partly_seen" : "not_seen")
        ),
        makeSignal(
          "e_vix_crisis",
          "VIX panic zone",
          vixInfo.seriesId,
          vixInfo.level,
          (v) => v.toFixed(1),
          ">= 26 partly / >= 34 confirmed",
          (v) => (v >= 34 ? "confirmed" : v >= 26 ? "partly_seen" : "not_seen")
        ),
        makeSignal(
          "e_sahm_trigger",
          "Sahm Rule recession trigger",
          "fred:SAHMREALTIME",
          sahm,
          (v) => `${v.toFixed(2)} pp`,
          ">= 0.35 partly / >= 0.50 confirmed",
          (v) => (v >= 0.5 ? "confirmed" : v >= 0.35 ? "partly_seen" : "not_seen")
        ),
      ],
      matchingEpisodes: pickMatchingEpisodes(analogs, 30, 100),
      formulaAudit: {
        thresholdLabel: "P(DD >= 30%)",
        core3mPct: core30,
        analog3mPct: analog30,
        blendedBeforeNewsPct: blend30,
        newsTiltLogit,
        reconciledThresholdPct: p30Reconciled,
        formulaText: `How we got ${probE}%: 60% Core 3M P(>=30%) (${core30}%) + 40% Analog 3M frequency (${analog30}%) + ${newsLabel} = ${p30Reconciled}% (C+D+E=${p10Reconciled}%, D+E=${p20Reconciled}%).`,
      },
      tone: "rose",
    },
  ];

  return {
    asOfDate: evalDate,
    currentSpx: currentSpx !== null ? round2(currentSpx) : null,
    currentQqq: currentQqq !== null ? round2(currentQqq) : null,
    qqqDownsideBeta: qqqBeta,
    qqqBetaSampleDays: qqqBetaInfo.sampleDays,
    qqqBetaUsedFallback: qqqBetaInfo.usedFallback,
    thresholds: {
      p10Pct: p10Reconciled,
      p20Pct: p20Reconciled,
      p30Pct: p30Reconciled,
      reconciledSumCDE: p10Reconciled,
      reconciledSumDE: p20Reconciled,
      reconciledE: probE,
      core10Pct: core10,
      core20Pct: core20,
      core30Pct: core30,
      analog10Pct: analog10,
      analog20Pct: analog20,
      analog30Pct: analog30,
      newsTiltLogit,
      independentEpisodes: bucket.independentEpisodes,
      analogCount: analogs.analogCount,
    },
    scenarios,
    methodologySummary: `Exclusive 1-3 month distribution anchored 60% to Expanding Core (${bucket.label}) and 40% to ${analogs.analogCount} separated historical analogs. C+D+E = ${p10Reconciled}% matches P(>=10% drop), D+E = ${p20Reconciled}% matches P(>=20%), E = ${p30Reconciled}% matches P(>=30%). QQQ ranges scale using ${qqqBeta}x ${qqqBetaInfo.usedFallback ? "(fallback)" : "(3Y empirical)"} downside beta.`,
  };
}
