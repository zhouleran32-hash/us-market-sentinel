import type { RiskIndicatorConfig } from "@/config/indicators";
import type { ManualValuationInputs } from "@/lib/ingestion/store";
import type { NormalizedPoint } from "@/lib/providers/types";

export interface SeriesPointLite {
  observedAt: string;
  value: number;
}

export interface ComputedIndicatorSeries {
  config: RiskIndicatorConfig;
  usedSeriesId: string;
  usedSourceNote?: string;
  points: SeriesPointLite[];
}

const MS_PER_DAY = 86_400_000;

function filterBeforeDate(points: SeriesPointLite[], asOfDate?: string): SeriesPointLite[] {
  if (!asOfDate) return points;
  const cutoffIso = `${asOfDate.slice(0, 10)}T23:59:59.999Z`;
  return points.filter((p) => p.observedAt <= cutoffIso);
}

/**
 * Find the latest point strictly on or before targetTimeMs, using binary search.
 */
function findAtOrBefore(
  points: SeriesPointLite[],
  targetTimeMs: number,
  maxSearchIdx: number
): SeriesPointLite | null {
  let lo = 0;
  let hi = maxSearchIdx;
  let best: SeriesPointLite | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = Date.parse(points[mid]!.observedAt);
    if (t <= targetTimeMs) {
      best = points[mid]!;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

function calendarDiffSeries(
  points: SeriesPointLite[],
  daysBack: number,
  asPercent: boolean
): SeriesPointLite[] {
  if (points.length < 2) return [];
  const out: SeriesPointLite[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const cur = points[i]!;
    const targetMs = Date.parse(cur.observedAt) - daysBack * MS_PER_DAY;
    const prev = findAtOrBefore(points, targetMs, i - 1);
    if (!prev) continue;
    if (asPercent) {
      if (Math.abs(prev.value) < 1e-9) continue;
      out.push({
        observedAt: cur.observedAt,
        value: Math.round((cur.value / prev.value - 1) * 100 * 1000) / 1000,
      });
    } else {
      out.push({
        observedAt: cur.observedAt,
        value: Math.round((cur.value - prev.value) * 1000) / 1000,
      });
    }
  }
  return out;
}

function rollingSma(points: SeriesPointLite[], window: number): SeriesPointLite[] {
  if (points.length < window) return [];
  const out: SeriesPointLite[] = [];
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    sum += points[i]!.value;
    if (i >= window) sum -= points[i - window]!.value;
    if (i >= window - 1) {
      out.push({ observedAt: points[i]!.observedAt, value: sum / window });
    }
  }
  return out;
}

function computeVsSmaPct(points: SeriesPointLite[], window: number): SeriesPointLite[] {
  if (points.length < window) return [];
  const out: SeriesPointLite[] = [];
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const val = points[i]!.value;
    sum += val;
    if (i >= window) sum -= points[i - window]!.value;
    if (i >= window - 1) {
      const sma = sum / window;
      if (sma > 0) {
        out.push({
          observedAt: points[i]!.observedAt,
          value: Math.round((val / sma - 1) * 100 * 1000) / 1000,
        });
      }
    }
  }
  return out;
}

function computeCross50vs200(points: SeriesPointLite[]): SeriesPointLite[] {
  if (points.length < 200) return [];
  const sma50Map = new Map(rollingSma(points, 50).map((p) => [p.observedAt, p.value]));
  const sma200 = rollingSma(points, 200);
  const out: SeriesPointLite[] = [];
  for (const pt of sma200) {
    const s50 = sma50Map.get(pt.observedAt);
    if (s50 === undefined || pt.value <= 0) continue;
    out.push({
      observedAt: pt.observedAt,
      value: Math.round((s50 / pt.value - 1) * 100 * 1000) / 1000,
    });
  }
  return out;
}

function computeDrawdownFromPeak(points: SeriesPointLite[]): SeriesPointLite[] {
  let peak = -Infinity;
  return points.map((p) => {
    if (p.value > peak) peak = p.value;
    const dd = peak > 0 ? (p.value / peak - 1) * 100 : 0;
    return {
      observedAt: p.observedAt,
      value: Math.round(dd * 1000) / 1000,
    };
  });
}

function computeRsi14(points: SeriesPointLite[]): SeriesPointLite[] {
  const period = 14;
  if (points.length <= period) return [];
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i += 1) {
    const diff = points[i]!.value - points[i - 1]!.value;
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  const out: SeriesPointLite[] = [];
  const pushRsi = (observedAt: string) => {
    const rsi = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    out.push({ observedAt, value: Math.round(rsi * 100) / 100 });
  };
  pushRsi(points[period]!.observedAt);

  for (let i = period + 1; i < points.length; i += 1) {
    const diff = points[i]!.value - points[i - 1]!.value;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    pushRsi(points[i]!.observedAt);
  }
  return out;
}

function computeConsecDownDays(points: SeriesPointLite[]): SeriesPointLite[] {
  if (points.length < 2) return [];
  let streak = 0;
  const out: SeriesPointLite[] = [{ observedAt: points[0]!.observedAt, value: 0 }];
  for (let i = 1; i < points.length; i += 1) {
    if (points[i]!.value < points[i - 1]!.value) {
      streak += 1;
    } else {
      streak = 0;
    }
    out.push({ observedAt: points[i]!.observedAt, value: streak });
  }
  return out;
}

function alignLatestPrior(
  primary: SeriesPointLite[],
  secondary: SeriesPointLite[],
  combine: (a: number, b: number) => number | null
): SeriesPointLite[] {
  if (primary.length === 0 || secondary.length === 0) return [];
  const out: SeriesPointLite[] = [];
  let secIdx = 0;
  for (const pt of primary) {
    const t = Date.parse(pt.observedAt);
    while (secIdx + 1 < secondary.length && Date.parse(secondary[secIdx + 1]!.observedAt) <= t) {
      secIdx += 1;
    }
    if (Date.parse(secondary[secIdx]!.observedAt) <= t) {
      const combined = combine(pt.value, secondary[secIdx]!.value);
      if (combined !== null && Number.isFinite(combined)) {
        out.push({ observedAt: pt.observedAt, value: Math.round(combined * 1000) / 1000 });
      }
    }
  }
  return out;
}

function computeRealizedVol20MinusVix(
  spx: SeriesPointLite[],
  vix: SeriesPointLite[]
): SeriesPointLite[] {
  if (spx.length < 22 || vix.length === 0) return [];
  const logRets: Array<{ observedAt: string; ret: number }> = [];
  for (let i = 1; i < spx.length; i += 1) {
    const prev = spx[i - 1]!.value;
    const cur = spx[i]!.value;
    if (prev > 0 && cur > 0) {
      logRets.push({ observedAt: spx[i]!.observedAt, ret: Math.log(cur / prev) });
    }
  }
  if (logRets.length < 20) return [];

  const rvSeries: SeriesPointLite[] = [];
  for (let i = 19; i < logRets.length; i += 1) {
    const slice = logRets.slice(i - 19, i + 1);
    const mean = slice.reduce((acc, r) => acc + r.ret, 0) / 20;
    const variance = slice.reduce((acc, r) => acc + (r.ret - mean) ** 2, 0) / 19;
    const rvAnnualPct = Math.sqrt(variance * 252) * 100;
    rvSeries.push({ observedAt: logRets[i]!.observedAt, value: rvAnnualPct });
  }

  return alignLatestPrior(rvSeries, vix, (rv, v) => rv - v);
}

function computePayrolls3mAvgGain(points: SeriesPointLite[]): SeriesPointLite[] {
  if (points.length < 4) return [];
  const out: SeriesPointLite[] = [];
  // Detect monthly vs daily spacing so both FRED monthly PAYEMS and daily fixtures work
  const avgSpanDays =
    (Date.parse(points.at(-1)!.observedAt) - Date.parse(points[0]!.observedAt)) /
    MS_PER_DAY /
    Math.max(1, points.length - 1);

  if (avgSpanDays > 15) {
    for (let i = 3; i < points.length; i += 1) {
      out.push({
        observedAt: points[i]!.observedAt,
        value: Math.round(((points[i]!.value - points[i - 3]!.value) / 3) * 10) / 10,
      });
    }
    return out;
  }

  for (let i = 1; i < points.length; i += 1) {
    const prev = findAtOrBefore(points, Date.parse(points[i]!.observedAt) - 91 * MS_PER_DAY, i - 1);
    if (!prev) continue;
    out.push({
      observedAt: points[i]!.observedAt,
      value: Math.round(((points[i]!.value - prev.value) / 3) * 10) / 10,
    });
  }
  return out;
}

export function computeIndicatorSeries(
  config: RiskIndicatorConfig,
  pointsMap: Map<string, Array<{ observedAt: string; value: number }> | NormalizedPoint[]>,
  options?: {
    manualValuation?: ManualValuationInputs;
    asOfDate?: string;
  }
): ComputedIndicatorSeries {
  const getRaw = (id?: string): SeriesPointLite[] => {
    if (!id) return [];
    const arr = pointsMap.get(id) ?? [];
    const lite = arr.map((p) => ({ observedAt: p.observedAt, value: p.value }));
    return filterBeforeDate(lite, options?.asOfDate);
  };

  let primary = getRaw(config.sourceSeries);
  let usedSeriesId = config.sourceSeries;
  if (primary.length === 0 && config.fallbackSeries) {
    primary = getRaw(config.fallbackSeries);
    usedSeriesId = config.fallbackSeries;
  }

  // For CAPE Nowcast, merge equal-cadence monthly Shiller CAPE history (35y+) with the latest daily nowcast
  // so percentiles reflect multi-decade valuation extremes rather than just the past ~1 year of daily points.
  if (config.id === "cape_nowcast" && usedSeriesId === "derived:CAPE_NOWCAST") {
    const monthlyHist = getRaw("shiller:CAPE");
    const latestNowcast = primary.at(-1);
    if (monthlyHist.length > 0 && latestNowcast) {
      const merged = monthlyHist.filter(
        (p) => p.observedAt.slice(0, 7) < latestNowcast.observedAt.slice(0, 7)
      );
      merged.push(latestNowcast);
      return {
        config,
        usedSeriesId,
        usedSourceNote: "Shiller CAPE (1881+ hist) + Daily Nowcast",
        points: merged,
      };
    }
  }

  if (config.transform === "valuation_pe_proxy") {
    const base = [...primary];
    const manualPe = options?.manualValuation?.forwardPe;
    const manualDate = options?.manualValuation?.forwardPeAsOf;
    if (
      manualPe &&
      manualPe > 0 &&
      (!options?.asOfDate || !manualDate || manualDate <= options.asOfDate.slice(0, 10))
    ) {
      const obsIso = `${manualDate ?? new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;
      const filtered = base.filter((p) => p.observedAt !== obsIso);
      filtered.push({ observedAt: obsIso, value: manualPe });
      filtered.sort((a, b) => a.observedAt.localeCompare(b.observedAt));
      return {
        config,
        usedSeriesId: "manual:FORWARD_PE",
        usedSourceNote: "Manual Forward P/E",
        points: filtered,
      };
    }
    return {
      config,
      usedSeriesId,
      usedSourceNote: "SPY Trailing P/E proxy",
      points: base,
    };
  }

  let transformed: SeriesPointLite[] = [];
  switch (config.transform) {
    case "level":
      transformed = primary;
      break;
    case "change_5d":
      transformed = calendarDiffSeries(primary, 7, false);
      break;
    case "change_21d_pct":
      transformed = calendarDiffSeries(primary, 30, true);
      break;
    case "change_63d":
      transformed = calendarDiffSeries(primary, 91, false);
      break;
    case "change_63d_pct":
    case "change_13w_pct":
      transformed = calendarDiffSeries(primary, 91, true);
      break;
    case "change_252d_pct":
      transformed = calendarDiffSeries(primary, 365, true);
      break;
    case "monthly_yoy_pct":
      transformed = calendarDiffSeries(primary, 365, true);
      break;
    case "monthly_diff_3m_avg":
      transformed = computePayrolls3mAvgGain(primary);
      break;
    case "vs_sma50_pct":
      transformed = computeVsSmaPct(primary, 50);
      break;
    case "vs_sma200_pct":
      transformed = computeVsSmaPct(primary, 200);
      break;
    case "cross_50_200_pct":
      transformed = computeCross50vs200(primary);
      break;
    case "drawdown_ath_pct":
      transformed = computeDrawdownFromPeak(primary);
      break;
    case "rsi14":
      transformed = computeRsi14(primary);
      break;
    case "consec_down_days":
      transformed = computeConsecDownDays(primary);
      break;
    case "dff_minus_2y": {
      const sec = getRaw(config.secondarySeries);
      transformed = alignLatestPrior(primary, sec, (dff, d2) => dff - d2);
      break;
    }
    case "rv20_minus_vix": {
      const vix =
        getRaw(config.secondarySeries).length > 0
          ? getRaw(config.secondarySeries)
          : getRaw("yahoo:^VIX");
      transformed = computeRealizedVol20MinusVix(primary, vix);
      break;
    }
    case "ratio_chg_63d_pct": {
      const sec = getRaw(config.secondarySeries);
      const ratio = alignLatestPrior(primary, sec, (a, b) => (b > 0 ? a / b : null));
      transformed = calendarDiffSeries(ratio, 91, true);
      break;
    }
  }

  return {
    config,
    usedSeriesId,
    points: transformed,
  };
}
