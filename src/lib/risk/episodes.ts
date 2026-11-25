import {
  buildCausalCoreFeatures,
  CORE_INDICATOR_SPECS,
  evaluateCoreAtDate,
  type SeriesPointLite,
} from "@/lib/risk/core-model";

export interface DetectedCrashEpisode {
  id: string;
  label: string;
  sourceBasis: "spx_daily" | "shiller_monthly";
  peakDate: string;
  troughDate: string;
  recoveryDate: string | null;
  peakPrice: number;
  troughPrice: number;
  depthPct: number;
  daysDown: number;
  daysToRecovery: number | null;
  peakVector: Record<string, number | null>;
  troughVector: Record<string, number | null>;
  peakCoreScore: number;
  troughCoreScore: number;
  causeNote: string;
}

export interface PeakIndicatorComparison {
  id: string;
  label: string;
  unit: string;
  direction: "higher_riskier" | "lower_riskier";
  todayValue: number | null;
  peakValue: number | null;
  status: "more_stretched" | "similar" | "less_stretched" | "unavailable";
  deltaText: string;
}

export interface PeakSimilarityComparison {
  episodeId: string;
  episodeLabel: string;
  peakDate: string;
  troughDate: string;
  depthPct: number;
  similarityPct: number;
  coreDiff: number;
  moreStretchedCount: number;
  similarCount: number;
  lessStretchedCount: number;
  indicators: PeakIndicatorComparison[];
}

interface SeedMetadata {
  matchYearRange: [number, number];
  minDepthPct: number;
  label: string;
  causeNote: string;
}

const KEY_EPISODE_SEEDS: SeedMetadata[] = [
  {
    matchYearRange: [1929, 1930],
    minDepthPct: 50,
    label: "1929–32 Great Depression Crash",
    causeNote:
      "Speculative margin-debt bubble unwinding, aggressive Fed tightening, banking failures, and Smoot-Hawley trade contraction.",
  },
  {
    matchYearRange: [1972, 1974],
    minDepthPct: 35,
    label: "1973–74 Oil Embargo & Stagflation",
    causeNote:
      "OPEC oil shock, runaway CPI inflation, Nifty Fifty multiple compression, and aggressive Fed rate hikes.",
  },
  {
    matchYearRange: [1987, 1987],
    minDepthPct: 25,
    label: "1987 Black Monday",
    causeNote:
      "Rising long-term bond yields, valuation stretch, portfolio-insurance forced selling cascade, and dollar weakness.",
  },
  {
    matchYearRange: [2000, 2001],
    minDepthPct: 35,
    label: "2000–02 Dot-Com Bust",
    causeNote:
      "Extreme technology equity valuations (record Shiller CAPE), telecom/capex overinvestment, and corporate accounting scandals.",
  },
  {
    matchYearRange: [2007, 2008],
    minDepthPct: 40,
    label: "2007–09 Global Financial Crisis",
    causeNote:
      "Subprime housing bust, interbank funding freeze, Lehman collapse, and systemic credit spread blowout.",
  },
  {
    matchYearRange: [2011, 2011],
    minDepthPct: 15,
    label: "2011 US Debt Downgrade & Euro Crisis",
    causeNote:
      "US debt-ceiling standoff, S&P downgrade of US Treasuries, and sovereign stress across Greece/Italy/Spain.",
  },
  {
    matchYearRange: [2018, 2018],
    minDepthPct: 15,
    label: "2018 Q4 Fed QT & Trade Selloff",
    causeNote:
      "Simultaneous Fed quantitative tightening plus rate hikes collided with US–China tariff escalation ('autopilot' fears).",
  },
  {
    matchYearRange: [2020, 2020],
    minDepthPct: 25,
    label: "2020 COVID-19 Pandemic Shock",
    causeNote:
      "Sudden global economic lockdown, Treasury & commercial-paper liquidity dash-for-cash, halted by historic Fed/fiscal backstops.",
  },
  {
    matchYearRange: [2022, 2022],
    minDepthPct: 20,
    label: "2022 Inflation & Rate-Shock Bear",
    causeNote:
      "40-year high CPI triggered rapid 425+ bps Fed hikes in one year, compressing long-duration tech & bond valuations.",
  },
  {
    matchYearRange: [2025, 2025],
    minDepthPct: 15,
    label: "2025 Tariff & Growth Scare Selloff",
    causeNote:
      "Broad tariff announcement shock spiked VIX and raised stagflation/margin fears before trade-pause de-escalation.",
  },
];

function matchEpisodeMetadata(
  peakDate: string,
  troughDate: string,
  depthPct: number
): { label: string; causeNote: string } {
  const peakYear = Number(peakDate.slice(0, 4));
  const absDepth = Math.abs(depthPct);

  for (const seed of KEY_EPISODE_SEEDS) {
    if (
      peakYear >= seed.matchYearRange[0] &&
      peakYear <= seed.matchYearRange[1] &&
      absDepth >= seed.minDepthPct
    ) {
      return { label: seed.label, causeNote: seed.causeNote };
    }
  }

  const troughYear = troughDate.slice(0, 4);
  const yearLabel =
    peakDate.slice(0, 4) === troughYear
      ? peakDate.slice(0, 4)
      : `${peakDate.slice(0, 4)}–${troughYear.slice(2)}`;
  const kind = absDepth >= 20 ? "Bear Market" : "Correction";
  return {
    label: `${yearLabel} ${kind} (${depthPct.toFixed(1)}%)`,
    causeNote: `Automatically detected S&P 500 peak-to-trough decline of ${Math.abs(depthPct).toFixed(1)}% from ${peakDate} to ${troughDate}. Add custom notes here.`,
  };
}

function diffDays(startDate: string, endDate: string): number {
  return Math.max(0, Math.round((Date.parse(endDate) - Date.parse(startDate)) / 86_400_000));
}

function scanDrawdownEpisodes(
  pts: SeriesPointLite[],
  options: {
    minDepthPct: number;
    maxStartDate?: string;
    sourceBasis: "spx_daily" | "shiller_monthly";
    recoveryLookupSeries?: SeriesPointLite[];
  }
): Array<{
  peakDate: string;
  troughDate: string;
  recoveryDate: string | null;
  peakPrice: number;
  troughPrice: number;
  depthPct: number;
}> {
  if (pts.length < 2) return [];
  const fullSeries = options.recoveryLookupSeries ?? pts;

  let peakP = -Infinity;
  let peakD = "";
  let inEp = false;
  let epPeakP = 0;
  let epPeakD = "";
  let tP = Infinity;
  let tD = "";
  let lastPeakAfterT = -Infinity;
  let lastPeakDateAfterT = "";

  const out: Array<{
    peakDate: string;
    troughDate: string;
    recoveryDate: string | null;
    peakPrice: number;
    troughPrice: number;
    depthPct: number;
  }> = [];

  for (let i = 0; i < pts.length; i += 1) {
    const pt = pts[i]!;
    const d = pt.observedAt.slice(0, 10);

    if (!inEp) {
      if (pt.value >= peakP) {
        peakP = pt.value;
        peakD = d;
      }
      const ddPct = (pt.value / peakP - 1) * 100;
      if (ddPct <= -options.minDepthPct) {
        if (options.maxStartDate && peakD > options.maxStartDate) {
          continue;
        }
        inEp = true;
        epPeakP = peakP;
        epPeakD = peakD;
        tP = pt.value;
        tD = d;
        lastPeakAfterT = pt.value;
        lastPeakDateAfterT = d;
      }
    } else if (pt.value >= epPeakP) {
      out.push({
        peakDate: epPeakD,
        troughDate: tD,
        recoveryDate: d,
        peakPrice: Math.round(epPeakP * 100) / 100,
        troughPrice: Math.round(tP * 100) / 100,
        depthPct: Math.round((tP / epPeakP - 1) * 100 * 100) / 100,
      });
      inEp = false;
      peakP = pt.value;
      peakD = d;
    } else if (pt.value <= tP) {
      tP = pt.value;
      tD = d;
      lastPeakAfterT = pt.value;
      lastPeakDateAfterT = d;
    } else {
      if (pt.value > lastPeakAfterT) {
        lastPeakAfterT = pt.value;
        lastPeakDateAfterT = d;
      }
      const reboundPct = (lastPeakAfterT / tP - 1) * 100;
      const dropFromRebound = (pt.value / lastPeakAfterT - 1) * 100;
      // Separate major secondary cycles inside secular bear markets (e.g. 2011 inside 2007–13 recovery)
      if (reboundPct >= 30 && dropFromRebound <= -options.minDepthPct) {
        const fullRec = fullSeries.find(
          (x) => x.observedAt.slice(0, 10) > tD && x.value >= epPeakP
        );
        out.push({
          peakDate: epPeakD,
          troughDate: tD,
          recoveryDate: fullRec ? fullRec.observedAt.slice(0, 10) : null,
          peakPrice: Math.round(epPeakP * 100) / 100,
          troughPrice: Math.round(tP * 100) / 100,
          depthPct: Math.round((tP / epPeakP - 1) * 100 * 100) / 100,
        });
        if (!options.maxStartDate || lastPeakDateAfterT <= options.maxStartDate) {
          epPeakP = lastPeakAfterT;
          epPeakD = lastPeakDateAfterT;
          tP = pt.value;
          tD = d;
        } else {
          inEp = false;
          peakP = lastPeakAfterT;
          peakD = lastPeakDateAfterT;
        }
      }
    }
  }

  if (inEp) {
    const fullRec = fullSeries.find((x) => x.observedAt.slice(0, 10) > tD && x.value >= epPeakP);
    out.push({
      peakDate: epPeakD,
      troughDate: tD,
      recoveryDate: fullRec ? fullRec.observedAt.slice(0, 10) : null,
      peakPrice: Math.round(epPeakP * 100) / 100,
      troughPrice: Math.round(tP * 100) / 100,
      depthPct: Math.round((tP / epPeakP - 1) * 100 * 100) / 100,
    });
  }

  return out;
}

/**
 * Automatically detect every >=15% S&P 500 drawdown since 1950 plus major pre-1950 Shiller bears (>=25%, e.g. 1929),
 * computing strictly point-in-time indicator snapshots at peak and trough from real data.
 */
export function detectHistoricalCrashEpisodes(
  pointsMap: Map<string, SeriesPointLite[]>
): DetectedCrashEpisode[] {
  const spxDaily = pointsMap.get("yahoo:^GSPC") ?? [];
  const shillerAll = pointsMap.get("shiller:SP_PRICE") ?? [];
  const pre1950Shiller = shillerAll.filter((p) => p.observedAt < "1950-01-01");
  const vectors = buildCausalCoreFeatures(pointsMap);

  const shillerRaw = scanDrawdownEpisodes(pre1950Shiller, {
    minDepthPct: 25,
    maxStartDate: "1949-12-31",
    sourceBasis: "shiller_monthly",
    recoveryLookupSeries: shillerAll,
  });

  const spxRaw = scanDrawdownEpisodes(spxDaily, {
    minDepthPct: 15,
    sourceBasis: "spx_daily",
  });

  const combine = [
    ...shillerRaw.map((r) => ({ ...r, sourceBasis: "shiller_monthly" as const })),
    ...spxRaw.map((r) => ({ ...r, sourceBasis: "spx_daily" as const })),
  ];

  const enriched: DetectedCrashEpisode[] = combine.map((ep) => {
    const idPrefix = ep.sourceBasis === "shiller_monthly" ? "shiller" : "spx";
    const id = `${idPrefix}-${ep.peakDate}`;
    const peakEval = evaluateCoreAtDate(vectors, ep.peakDate);
    const troughEval = evaluateCoreAtDate(vectors, ep.troughDate);
    const meta = matchEpisodeMetadata(ep.peakDate, ep.troughDate, ep.depthPct);

    return {
      id,
      label: meta.label,
      sourceBasis: ep.sourceBasis,
      peakDate: ep.peakDate,
      troughDate: ep.troughDate,
      recoveryDate: ep.recoveryDate,
      peakPrice: ep.peakPrice,
      troughPrice: ep.troughPrice,
      depthPct: ep.depthPct,
      daysDown: diffDays(ep.peakDate, ep.troughDate),
      daysToRecovery: ep.recoveryDate ? diffDays(ep.peakDate, ep.recoveryDate) : null,
      peakVector: peakEval.rawValues,
      troughVector: troughEval.rawValues,
      peakCoreScore: peakEval.coreScore,
      troughCoreScore: troughEval.coreScore,
      causeNote: meta.causeNote,
    };
  });

  return enriched.sort((a, b) => b.peakDate.localeCompare(a.peakDate));
}

/**
 * Compare today's Core vector side-by-side against a historical crash peak ("Are conditions similar?").
 */
export function compareTodayToEpisodePeak(
  episode: DetectedCrashEpisode,
  pointsMap: Map<string, SeriesPointLite[]>
): PeakSimilarityComparison {
  const vectors = buildCausalCoreFeatures(pointsMap);
  const latestDate =
    vectors.spxDaily.at(-1)?.observedAt.slice(0, 10) ?? new Date().toISOString().slice(0, 10);
  const todayEval = evaluateCoreAtDate(vectors, latestDate);

  let moreStretchedCount = 0;
  let similarCount = 0;
  let lessStretchedCount = 0;
  let absSimSum = 0;
  let simWeightSum = 0;

  const indicators: PeakIndicatorComparison[] = CORE_INDICATOR_SPECS.map((spec) => {
    const todayVal = todayEval.rawValues[spec.id] ?? null;
    const peakVal = episode.peakVector[spec.id] ?? null;

    if (todayVal === null || peakVal === null) {
      return {
        id: spec.id,
        label: spec.label,
        unit: spec.unit,
        direction: spec.direction,
        todayValue: todayVal,
        peakValue: peakVal,
        status: "unavailable",
        deltaText: "Not recorded at peak",
      };
    }

    const span = Math.max(0.25, Math.abs(spec.danger - spec.warning));
    const orientedDiff =
      spec.direction === "higher_riskier" ? todayVal - peakVal : peakVal - todayVal;
    const normalizedGap = orientedDiff / span;

    let status: PeakIndicatorComparison["status"];
    if (Math.abs(normalizedGap) <= 0.25) {
      status = "similar";
      similarCount += 1;
    } else if (normalizedGap > 0.25) {
      status = "more_stretched";
      moreStretchedCount += 1;
    } else {
      status = "less_stretched";
      lessStretchedCount += 1;
    }

    const featureSim = Math.exp(-0.5 * Math.min(9, normalizedGap * normalizedGap));
    absSimSum += spec.weight * featureSim;
    simWeightSum += spec.weight;

    const rawDelta = todayVal - peakVal;
    const sign = rawDelta >= 0 ? "+" : "";
    return {
      id: spec.id,
      label: spec.label,
      unit: spec.unit,
      direction: spec.direction,
      todayValue: todayVal,
      peakValue: peakVal,
      status,
      deltaText: `${sign}${rawDelta.toFixed(2)} ${spec.unit}`,
    };
  });

  const similarityPct =
    simWeightSum > 0 ? Math.round((absSimSum / simWeightSum) * 100 * 10) / 10 : 0;

  return {
    episodeId: episode.id,
    episodeLabel: episode.label,
    peakDate: episode.peakDate,
    troughDate: episode.troughDate,
    depthPct: episode.depthPct,
    similarityPct,
    coreDiff: Math.round((todayEval.coreScore - episode.peakCoreScore) * 100) / 100,
    moreStretchedCount,
    similarCount,
    lessStretchedCount,
    indicators,
  };
}
