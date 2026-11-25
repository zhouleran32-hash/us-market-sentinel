import { DEFAULT_MEDIUM_TERM_WEIGHTS } from "@/config/scenarios";
import type { CalibrationReport } from "@/lib/risk/calibration";
import type { SeriesPointLite } from "@/lib/risk/core-model";
import type { CompositeRiskResult } from "@/lib/risk/scoring";
import type {
  EarlyWarningStatus,
  MediumTermDriverMatch,
  MediumTermScenarioItem,
  MediumTermScenarioReport,
  MediumTermWeightMap,
} from "@/lib/scenarios/types";
import {
  allocatePercentagesToSum,
  clamp,
  estimateQqqDownsideBeta,
  getLatestValue,
  getSma,
  getTrailingChange,
  round1,
  round2,
} from "@/lib/scenarios/utils";

function scoreLinear(
  val: number | null,
  lowZero: number,
  highOne: number,
  fallback = 0.35
): number {
  if (val === null || !Number.isFinite(val)) return fallback;
  if (highOne === lowZero) return fallback;
  return round2(clamp((val - lowZero) / (highOne - lowZero), 0, 1));
}

function statusFromMatch(score: number): EarlyWarningStatus {
  if (score >= 0.65) return "confirmed";
  if (score >= 0.35) return "partly_seen";
  return "not_seen";
}

function makeDriver(
  id: string,
  label: string,
  weight: number,
  matchScore: number,
  currentReading: string,
  triggerRule: string,
  seriesId: string
): MediumTermDriverMatch {
  return {
    id,
    label,
    weight,
    matchScore,
    status: statusFromMatch(matchScore),
    currentReading,
    triggerRule,
    seriesId,
  };
}

export function mergeMediumTermWeights(
  overrides?: Partial<MediumTermWeightMap> | null
): MediumTermWeightMap {
  return {
    soft_landing: {
      ...DEFAULT_MEDIUM_TERM_WEIGHTS.soft_landing,
      ...(overrides?.soft_landing ?? {}),
    },
    rate_shock: {
      ...DEFAULT_MEDIUM_TERM_WEIGHTS.rate_shock,
      ...(overrides?.rate_shock ?? {}),
    },
    sector_credit_unwind: {
      ...DEFAULT_MEDIUM_TERM_WEIGHTS.sector_credit_unwind,
      ...(overrides?.sector_credit_unwind ?? {}),
    },
    stagflation_grind: {
      ...DEFAULT_MEDIUM_TERM_WEIGHTS.stagflation_grind,
      ...(overrides?.stagflation_grind ?? {}),
    },
    policy_pivot_rally: {
      ...DEFAULT_MEDIUM_TERM_WEIGHTS.policy_pivot_rally,
      ...(overrides?.policy_pivot_rally ?? {}),
    },
  };
}

export function buildMediumTermScenarios(params: {
  pointsMap: Map<string, SeriesPointLite[]>;
  calibration: CalibrationReport;
  riskResult: CompositeRiskResult;
  weightOverrides?: Partial<MediumTermWeightMap> | null;
  asOfDate?: string;
}): MediumTermScenarioReport {
  const { pointsMap, calibration, riskResult, weightOverrides, asOfDate } = params;
  const evalDate = asOfDate ?? calibration.asOfDate;
  const weights = mergeMediumTermWeights(weightOverrides);
  const { beta: qqqBeta } = estimateQqqDownsideBeta(pointsMap, evalDate);

  const bucket =
    calibration.buckets.find((b) => b.bucketId === calibration.currentBucketId) ??
    calibration.buckets[Math.floor(calibration.buckets.length / 2)]!;
  const core12m20Prob =
    bucket?.cells.find((c) => c.horizon === "12m" && c.thresholdPct === 20)?.baseProbPct ?? 18;

  // Live macro & market inputs
  const hyOas =
    getLatestValue(pointsMap, "fred:BAMLH0A0HYM2", evalDate) ??
    (() => {
      const baa = getLatestValue(pointsMap, "fred:BAA10Y", evalDate);
      return baa !== null ? baa * 1.65 : null;
    })();
  const hyChange1m =
    getTrailingChange(pointsMap, "fred:BAMLH0A0HYM2", 30, "diff", evalDate) ??
    getTrailingChange(pointsMap, "fred:BAA10Y", 30, "diff", evalDate);
  const vix =
    getLatestValue(pointsMap, "cboe:VIX", evalDate) ??
    getLatestValue(pointsMap, "fred:VIXCLS", evalDate);
  const sahm = getLatestValue(pointsMap, "fred:SAHMREALTIME", evalDate);
  const unrate = getLatestValue(pointsMap, "fred:UNRATE", evalDate);
  const unrate6m = getTrailingChange(pointsMap, "fred:UNRATE", 180, "diff", evalDate);
  const spx = getLatestValue(pointsMap, "yahoo:^GSPC", evalDate);
  const spx200 = getSma(pointsMap, "yahoo:^GSPC", 200, evalDate);
  const spxDist200 = spx && spx200 && spx200 > 0 ? round2(((spx - spx200) / spx200) * 100) : null;

  const dgs10 = getLatestValue(pointsMap, "fred:DGS10", evalDate);
  const dgs10Change3m = getTrailingChange(pointsMap, "fred:DGS10", 90, "diff", evalDate);
  const dgs2 = getLatestValue(pointsMap, "fred:DGS2", evalDate);
  const dff = getLatestValue(pointsMap, "fred:DFF", evalDate);
  const fedCutPricingBps = dff !== null && dgs2 !== null ? round1((dff - dgs2) * 100) : null;
  const real10y = getLatestValue(pointsMap, "fred:DFII10", evalDate);
  const real10yChange3m = getTrailingChange(pointsMap, "fred:DFII10", 90, "diff", evalDate);
  const cpiYoy = getTrailingChange(pointsMap, "fred:CPIAUCSL", 365, "yoy", evalDate);
  const breakeven10y = getLatestValue(pointsMap, "fred:T10YIE", evalDate);
  const curve10y2y = getLatestValue(pointsMap, "fred:T10Y2Y", evalDate);

  const cape =
    getLatestValue(pointsMap, "derived:CAPE_NOWCAST", evalDate) ??
    getLatestValue(pointsMap, "shiller:CAPE", evalDate);
  const top10Weight = getLatestValue(pointsMap, "ssga:SPY_TOP10_WEIGHT", evalDate);
  const qqqVs200d = getLatestValue(pointsMap, "derived:QQQ_VS_200D", evalDate);
  const oil3mPct =
    getTrailingChange(pointsMap, "yahoo:CL=F", 90, "pct", evalDate) ??
    getTrailingChange(pointsMap, "fred:DCOILWTICO", 90, "pct", evalDate);

  const definitions: Array<{
    id: MediumTermScenarioItem["id"];
    name: string;
    historicalArchetype: string;
    spxReturnRangePct: [number, number];
    maxDrawdownRangePct: [number, number];
    triggerDescription: string;
    unfoldingSigns: string[];
    higherLowerTriggers: { pushHigher: string; pushLower: string };
    tone: MediumTermScenarioItem["tone"];
    basePriorTilt: number;
    drivers: MediumTermDriverMatch[];
  }> = [
    {
      id: "soft_landing",
      name: "Soft-landing resumption",
      historicalArchetype: "1995 & 2024 disinflation cycle",
      spxReturnRangePct: [6, 16],
      maxDrawdownRangePct: [4, 10],
      triggerDescription:
        "Inflation cools near target without labor-market fracture; corporate margins hold and gradual rate normalization sustains constructive risk appetite.",
      unfoldingSigns: [
        "HY OAS remains < 350 bps and VIX stays mostly in 12–18.",
        "Sahm Rule stays well below the 0.50 recession line with stable payrolls.",
        "S&P 500 sustains constructive breadth above its 200-DMA.",
      ],
      higherLowerTriggers: {
        pushHigher: "CPI/PCE drifting toward 2.0–2.4% while unemployment remains <= 4.3%.",
        pushLower: "Sudden jump in jobless claims or HY OAS widening past 400 bps.",
      },
      tone: "emerald",
      basePriorTilt: clamp((30 - core12m20Prob) / 100, -0.15, 0.2),
      drivers: [
        makeDriver(
          "benign_credit",
          "HY OAS contained (<360 bps)",
          weights.soft_landing.benign_credit ?? 1,
          scoreLinear(hyOas, 460, 290, 0.55),
          hyOas !== null ? `${Math.round(hyOas)} bps` : "N/A",
          "< 330 bps strong / > 450 weak",
          "fred:BAMLH0A0HYM2"
        ),
        makeDriver(
          "benign_vol",
          "Low realized volatility (VIX)",
          weights.soft_landing.benign_vol ?? 0.9,
          scoreLinear(vix, 26, 13, 0.55),
          vix !== null ? vix.toFixed(1) : "N/A",
          "< 16 strong / > 24 weak",
          "cboe:VIX"
        ),
        makeDriver(
          "no_recession_trigger",
          "Sahm Rule well below 0.50",
          weights.soft_landing.no_recession_trigger ?? 1.1,
          scoreLinear(sahm, 0.55, 0.12, 0.55),
          sahm !== null ? `${sahm.toFixed(2)} pp` : "N/A",
          "< 0.25 healthy / >= 0.50 danger",
          "fred:SAHMREALTIME"
        ),
        makeDriver(
          "positive_trend",
          "S&P 500 trend above 200-DMA",
          weights.soft_landing.positive_trend ?? 0.9,
          scoreLinear(spxDist200, -5, 12, 0.55),
          spxDist200 !== null ? `${spxDist200 >= 0 ? "+" : ""}${spxDist200.toFixed(1)}%` : "N/A",
          "> +4% constructive",
          "yahoo:^GSPC"
        ),
      ],
    },
    {
      id: "rate_shock",
      name: "Rate-shock bear (2022-style)",
      historicalArchetype: "2022 inflation-tightening compression",
      spxReturnRangePct: [-22, -6],
      maxDrawdownRangePct: [14, 26],
      triggerDescription:
        "Re-accelerating prices or heavy Treasury supply push 10Y nominal and real yields up sharply, compressing long-duration equity and mega-cap multiples.",
      unfoldingSigns: [
        "10Y nominal yield rises >= +45 bps over 3 months as DFII10 climbs above 2.1%.",
        "2-year yield moves above Effective Fed Funds as cuts get priced out.",
        "Duration-heavy QQQ underperforms equal-weight SPY.",
      ],
      higherLowerTriggers: {
        pushHigher: "10Y Treasury breaks > 4.75% or CPI YoY re-accelerates > 3.3%.",
        pushLower: "Core inflation surprises lower and 10Y drops back under 4.0%.",
      },
      tone: "amber",
      basePriorTilt: clamp((core12m20Prob - 15) / 140, -0.1, 0.18),
      drivers: [
        makeDriver(
          "rising_10y_yield",
          "10Y yield 3M climb (+bps)",
          weights.rate_shock.rising_10y_yield ?? 1.2,
          scoreLinear(dgs10Change3m, -0.25, 0.65, 0.3),
          dgs10 !== null && dgs10Change3m !== null
            ? `${dgs10.toFixed(2)}% (${dgs10Change3m >= 0 ? "+" : ""}${Math.round(dgs10Change3m * 100)} bps)`
            : dgs10 !== null
              ? `${dgs10.toFixed(2)}%`
              : "N/A",
          "3M climb >= +40 bps elevates risk",
          "fred:DGS10"
        ),
        makeDriver(
          "sticky_inflation",
          "CPI YoY stickiness",
          weights.rate_shock.sticky_inflation ?? 1.0,
          scoreLinear(cpiYoy, 2.0, 4.2, 0.35),
          cpiYoy !== null ? `${cpiYoy.toFixed(2)}%` : "N/A",
          "> 3.0% persistent",
          "fred:CPIAUCSL"
        ),
        makeDriver(
          "tight_real_yield",
          "10Y Real Yield restrictive",
          weights.rate_shock.tight_real_yield ?? 1.0,
          scoreLinear(real10y, 1.0, 2.45, 0.4),
          real10y !== null ? `${real10y.toFixed(2)}%` : "N/A",
          "> 2.0% compresses high P/E multiples",
          "fred:DFII10"
        ),
        makeDriver(
          "hawkish_fed_gap",
          "Cuts priced out (FF - 2Y narrow/neg)",
          weights.rate_shock.hawkish_fed_gap ?? 0.8,
          scoreLinear(fedCutPricingBps !== null ? -fedCutPricingBps : null, -90, 20, 0.3),
          fedCutPricingBps !== null ? `${fedCutPricingBps} bps gap` : "N/A",
          "2Y >= Fed Funds signals hike/hold risk",
          "fred:DGS2"
        ),
      ],
    },
    {
      id: "sector_credit_unwind",
      name: "Sector bust & credit unwind (2000-style)",
      historicalArchetype: "2000–2002 valuation & capex unwind",
      spxReturnRangePct: [-28, -9],
      maxDrawdownRangePct: [18, 34],
      triggerDescription:
        "Extreme valuation concentration meets narrowing profitability or capex indigestion, cracking leveraged borrowers and unwinding mega-cap leadership.",
      unfoldingSigns: [
        "CAPE remains > 33 with top-10 S&P concentration >= 30%.",
        "HY OAS widens meaningfully over 1M as leveraged credit reprices.",
        "Equal-weight RSP diverges or growth capex guidance disappoints.",
      ],
      higherLowerTriggers: {
        pushHigher: "CAPE > 36 combined with HY OAS +60 bps 1M widening.",
        pushLower: "Broadening earnings across cyclicals + narrowing top-10 index weight.",
      },
      tone: "orange",
      basePriorTilt: clamp((core12m20Prob - 14) / 110, -0.1, 0.22),
      drivers: [
        makeDriver(
          "stretched_cape",
          "Shiller CAPE valuation stretch",
          weights.sector_credit_unwind.stretched_cape ?? 1.1,
          scoreLinear(cape, 22, 38, 0.5),
          cape !== null ? `${cape.toFixed(1)}x` : "N/A",
          "> 32x expensive / > 36x extreme",
          "derived:CAPE_NOWCAST"
        ),
        makeDriver(
          "narrow_top10_breadth",
          "Top-10 S&P concentration",
          weights.sector_credit_unwind.narrow_top10_breadth ?? 1.0,
          scoreLinear(top10Weight, 22, 36, 0.5),
          top10Weight !== null ? `${top10Weight.toFixed(1)}%` : "N/A",
          "> 30% concentrated",
          "ssga:SPY_TOP10_WEIGHT"
        ),
        makeDriver(
          "hy_credit_widening",
          "Credit spread level/widening",
          weights.sector_credit_unwind.hy_credit_widening ?? 1.2,
          round2(
            clamp(
              0.6 * scoreLinear(hyOas, 300, 520, 0.25) + 0.4 * scoreLinear(hyChange1m, 0, 80, 0.25),
              0,
              1
            )
          ),
          hyOas !== null
            ? `${Math.round(hyOas)} bps (${hyChange1m !== null ? `${hyChange1m >= 0 ? "+" : ""}${Math.round(hyChange1m)} 1M` : "—"})`
            : "N/A",
          "OAS > 400 bps or +50 bps/1M",
          "fred:BAMLH0A0HYM2"
        ),
        makeDriver(
          "qqq_overextension",
          "QQQ stretch vs 200-DMA",
          weights.sector_credit_unwind.qqq_overextension ?? 0.8,
          scoreLinear(qqqVs200d, 0, 18, 0.45),
          qqqVs200d !== null ? `${qqqVs200d >= 0 ? "+" : ""}${qqqVs200d.toFixed(1)}%` : "N/A",
          "> +12% signals crowded momentum",
          "derived:QQQ_VS_200D"
        ),
      ],
    },
    {
      id: "stagflation_grind",
      name: "Stagflation grind (1970s-style)",
      historicalArchetype: "1973–74 energy & inflation squeeze",
      spxReturnRangePct: [-18, 1],
      maxDrawdownRangePct: [14, 28],
      triggerDescription:
        "Rising energy/commodity prices sustain inflation above comfort even as hiring slows, tying the Fed's hands and squeezing real corporate margins.",
      unfoldingSigns: [
        "Crude oil surges >= +20% over 3 months while breakevens stay firm.",
        "Unemployment drifts upward (+0.3pp+ over 6M) alongside CPI >= 3%.",
        "Yield curve remains flat or re-inverts as front-end policy stays trapped.",
      ],
      higherLowerTriggers: {
        pushHigher: "WTI > $88/bbl combined with unemployment rising toward 4.6%+.",
        pushLower: "Oil trending flat/down with soft commodity disinflation.",
      },
      tone: "rose",
      basePriorTilt: clamp((core12m20Prob - 16) / 140, -0.1, 0.16),
      drivers: [
        makeDriver(
          "oil_supply_shock",
          "3M Crude oil spike (%)",
          weights.stagflation_grind.oil_supply_shock ?? 1.1,
          scoreLinear(oil3mPct, -5, 30, 0.25),
          oil3mPct !== null ? `${oil3mPct >= 0 ? "+" : ""}${oil3mPct.toFixed(1)}%` : "N/A",
          ">= +15% 3M energy shock",
          "yahoo:CL=F"
        ),
        makeDriver(
          "elevated_cpi_yoy",
          "CPI & 10Y breakeven inflation",
          weights.stagflation_grind.elevated_cpi_yoy ?? 1.1,
          round2(
            0.5 * scoreLinear(cpiYoy, 2.2, 4.5, 0.35) +
              0.5 * scoreLinear(breakeven10y, 2.1, 2.8, 0.35)
          ),
          cpiYoy !== null
            ? `CPI ${cpiYoy.toFixed(1)}% / BE ${breakeven10y?.toFixed(2) ?? "—"}%`
            : "N/A",
          "CPI > 3.2% + BE > 2.5%",
          "fred:T10YIE"
        ),
        makeDriver(
          "labor_cooling",
          "Unemployment drift (6M change)",
          weights.stagflation_grind.labor_cooling ?? 1.0,
          round2(
            0.5 * scoreLinear(unrate, 3.8, 5.2, 0.35) + 0.5 * scoreLinear(unrate6m, 0.0, 0.6, 0.35)
          ),
          unrate !== null
            ? `${unrate.toFixed(1)}% (${unrate6m !== null ? `${unrate6m >= 0 ? "+" : ""}${unrate6m.toFixed(1)}pp` : "—"})`
            : "N/A",
          "UNRATE > 4.4% or +0.3pp 6M",
          "fred:UNRATE"
        ),
        makeDriver(
          "inverted_or_flat_curve",
          "10Y-2Y curve inversion/flatness",
          weights.stagflation_grind.inverted_or_flat_curve ?? 0.8,
          scoreLinear(curve10y2y !== null ? -curve10y2y : null, -0.8, 0.6, 0.4),
          curve10y2y !== null ? `${Math.round(curve10y2y * 100)} bps` : "N/A",
          "<= 15 bps tight policy constraint",
          "fred:T10Y2Y"
        ),
      ],
    },
    {
      id: "policy_pivot_rally",
      name: "Policy-pivot relief rally",
      historicalArchetype: "2019 mid-cycle cut & breadth expansion",
      spxReturnRangePct: [10, 22],
      maxDrawdownRangePct: [5, 12],
      triggerDescription:
        "Modest growth cooling allows central-bank easing before credit breaks; falling real yields unlock lagging cyclicals, small caps, and housing.",
      unfoldingSigns: [
        "2-year yields trade >= 30 bps below Fed Funds, pricing durable cuts.",
        "Real 10Y yields soften over 3 months without spiking HY spreads.",
        "Credit markets stay orderly (< 380 bps OAS) during policy transition.",
      ],
      higherLowerTriggers: {
        pushHigher: "FF - 2Y gap widens > +45 bps with orderly HY OAS < 360 bps.",
        pushLower: "Sticky CPI delays cuts or unemployment spikes violently (> 0.5pp Sahm).",
      },
      tone: "sky",
      basePriorTilt: clamp((25 - riskResult.compositeScore * 2.2) / 100, -0.15, 0.15),
      drivers: [
        makeDriver(
          "fed_easing_priced",
          "Front-end pricing cuts (FF - 2Y)",
          weights.policy_pivot_rally.fed_easing_priced ?? 1.1,
          scoreLinear(fedCutPricingBps, -10, 85, 0.45),
          fedCutPricingBps !== null ? `+${fedCutPricingBps} bps cuts priced` : "N/A",
          ">= +35 bps cuts priced",
          "fred:DFF"
        ),
        makeDriver(
          "growth_cooling_not_breaking",
          "Cooling without Sahm break",
          weights.policy_pivot_rally.growth_cooling_not_breaking ?? 0.9,
          sahm !== null ? round2(clamp(1 - Math.abs(sahm - 0.25) / 0.35, 0.15, 1)) : 0.45,
          sahm !== null ? `Sahm ${sahm.toFixed(2)} pp` : "N/A",
          "0.15–0.35 sweet spot (soft cooling)",
          "fred:SAHMREALTIME"
        ),
        makeDriver(
          "falling_real_yields",
          "Real 10Y yield easing (3M)",
          weights.policy_pivot_rally.falling_real_yields ?? 1.0,
          scoreLinear(real10yChange3m !== null ? -real10yChange3m : null, -0.25, 0.45, 0.4),
          real10yChange3m !== null
            ? `${real10yChange3m >= 0 ? "+" : ""}${Math.round(real10yChange3m * 100)} bps`
            : "N/A",
          "Negative 3M real yield change helps",
          "fred:DFII10"
        ),
        makeDriver(
          "contained_credit_stress",
          "Orderly credit (< 390 bps OAS)",
          weights.policy_pivot_rally.contained_credit_stress ?? 0.9,
          scoreLinear(hyOas, 480, 290, 0.5),
          hyOas !== null ? `${Math.round(hyOas)} bps` : "N/A",
          "Must remain below stress threshold",
          "fred:BAMLH0A0HYM2"
        ),
      ],
    },
  ];

  const temperature = 0.52;
  const rawLogits = definitions.map((def) => {
    const sumW = def.drivers.reduce((a, d) => a + Math.max(0, d.weight), 0);
    const weightedMatch =
      sumW > 0
        ? def.drivers.reduce((a, d) => a + Math.max(0, d.weight) * d.matchScore, 0) / sumW
        : 0.5;
    const rawScore = round2(clamp(weightedMatch + def.basePriorTilt, 0, 1.3));
    return {
      def,
      weightedMatch: round2(weightedMatch),
      expScore: Math.exp(rawScore / temperature),
    };
  });

  const expSum = rawLogits.reduce((a, r) => a + r.expScore, 0);
  const exactPcts = rawLogits.map((r) => (r.expScore / Math.max(1e-9, expSum)) * 100);
  const allocated = allocatePercentagesToSum(exactPcts, 100);

  const scenarios: MediumTermScenarioItem[] = rawLogits.map((item, idx) => {
    const prob = allocated[idx]!;
    const bandWidth = Math.max(4, round1(prob * 0.35));
    const qqqLow =
      item.def.spxReturnRangePct[0] < 0
        ? round1(item.def.spxReturnRangePct[0] * qqqBeta)
        : round1(item.def.spxReturnRangePct[0] * Math.max(1.15, qqqBeta * 0.95));
    const qqqHigh =
      item.def.spxReturnRangePct[1] < 0
        ? round1(item.def.spxReturnRangePct[1] * qqqBeta)
        : round1(item.def.spxReturnRangePct[1] * Math.max(1.15, qqqBeta * 0.95));

    return {
      id: item.def.id,
      name: item.def.name,
      historicalArchetype: item.def.historicalArchetype,
      horizonLabel: "6-12 months",
      probabilityPct: prob,
      uncertaintyRangePct: [
        round1(Math.max(1, prob - bandWidth)),
        round1(Math.min(85, prob + bandWidth)),
      ],
      rawDriverScore: item.weightedMatch,
      spxReturnRangePct: item.def.spxReturnRangePct,
      qqqReturnRangePct: [qqqLow, qqqHigh],
      maxDrawdownRangePct: item.def.maxDrawdownRangePct,
      triggerDescription: item.def.triggerDescription,
      unfoldingSigns: item.def.unfoldingSigns,
      higherLowerTriggers: item.def.higherLowerTriggers,
      drivers: item.def.drivers,
      tone: item.def.tone,
    };
  });

  return {
    asOfDate: evalDate,
    softmaxTemperature: temperature,
    core12m20PctProb: core12m20Prob,
    scenarios,
    weights,
  };
}
