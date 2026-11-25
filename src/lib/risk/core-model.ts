import type { RiskDirection } from "@/config/indicators";
import { normalizeIndicatorValue } from "@/lib/risk/scoring";

export interface SeriesPointLite {
  observedAt: string;
  value: number;
}

export interface CoreIndicatorSpec {
  id: string;
  label: string;
  unit: string;
  direction: RiskDirection;
  warning: number;
  danger: number;
  weight: number;
}

export const CORE_INDICATOR_SPECS: CoreIndicatorSpec[] = [
  {
    id: "cape",
    label: "Shiller CAPE Ratio",
    unit: "x",
    direction: "higher_riskier",
    warning: 30,
    danger: 38,
    weight: 0.14,
  },
  {
    id: "baa10y",
    label: "Moody's Baa - 10Y Spread",
    unit: "bps",
    direction: "higher_riskier",
    warning: 230,
    danger: 340,
    weight: 0.13,
  },
  {
    id: "curve_10y2y",
    label: "10Y - 2Y Yield Curve",
    unit: "%",
    direction: "lower_riskier",
    warning: 0.0,
    danger: -0.75,
    weight: 0.12,
  },
  {
    id: "vix",
    label: "VIX Volatility Index (1990+)",
    unit: "pts",
    direction: "higher_riskier",
    warning: 20,
    danger: 32,
    weight: 0.12,
  },
  {
    id: "unrate",
    label: "US Unemployment Rate",
    unit: "%",
    direction: "higher_riskier",
    warning: 4.3,
    danger: 5.2,
    weight: 0.08,
  },
  {
    id: "sahm",
    label: "Sahm Rule Signal",
    unit: "pp",
    direction: "higher_riskier",
    warning: 0.35,
    danger: 0.5,
    weight: 0.1,
  },
  {
    id: "drawdown_ath",
    label: "S&P 500 Drawdown from ATH",
    unit: "%",
    direction: "lower_riskier",
    warning: -5.0,
    danger: -15.0,
    weight: 0.08,
  },
  {
    id: "vs_200d",
    label: "S&P 500 vs 200-Day SMA",
    unit: "%",
    direction: "lower_riskier",
    warning: 0.0,
    danger: -8.0,
    weight: 0.09,
  },
  {
    id: "ret_12m",
    label: "S&P 500 12-Month Return",
    unit: "%",
    direction: "lower_riskier",
    warning: 2.0,
    danger: -12.0,
    weight: 0.05,
  },
  {
    id: "y10_6m_chg",
    label: "10-Year Yield 6-Month Change",
    unit: "% pts",
    direction: "higher_riskier",
    warning: 0.75,
    danger: 1.5,
    weight: 0.04,
  },
  {
    id: "cpi_yoy",
    label: "US CPI Inflation (YoY)",
    unit: "%",
    direction: "higher_riskier",
    warning: 3.2,
    danger: 4.5,
    weight: 0.05,
  },
];

export interface CorePointEvaluation {
  date: string;
  coreScore: number; // 0..10
  activeFeatures: number;
  rawValues: Record<string, number | null>;
  normalizedRisks: Record<string, number | null>;
}

const MS_PER_DAY = 86_400_000;

function filterAtOrBefore(pts: SeriesPointLite[], dateIso: string): SeriesPointLite[] {
  const cutoff = `${dateIso.slice(0, 10)}T23:59:59.999Z`;
  return pts.filter((p) => p.observedAt <= cutoff);
}

/** Binary search last index with observedAt <= cutoffIso. Returns -1 if none. */
function lastIdxAtOrBefore(pts: SeriesPointLite[], cutoffIso: string): number {
  let lo = 0;
  let hi = pts.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid]!.observedAt <= cutoffIso) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

function causalVs200d(spx: SeriesPointLite[]): SeriesPointLite[] {
  const out: SeriesPointLite[] = [];
  let sum = 0;
  for (let i = 0; i < spx.length; i += 1) {
    sum += spx[i]!.value;
    if (i >= 200) sum -= spx[i - 200]!.value;
    if (i >= 199) {
      const sma = sum / 200;
      if (sma > 0) {
        out.push({
          observedAt: spx[i]!.observedAt,
          value: Math.round((spx[i]!.value / sma - 1) * 100 * 1000) / 1000,
        });
      }
    }
  }
  return out;
}

function causalDrawdownAth(spx: SeriesPointLite[]): SeriesPointLite[] {
  let peak = -Infinity;
  return spx.map((pt) => {
    if (pt.value > peak) peak = pt.value;
    return {
      observedAt: pt.observedAt,
      value: peak > 0 ? Math.round((pt.value / peak - 1) * 100 * 1000) / 1000 : 0,
    };
  });
}

function causalCalendarPctChange(pts: SeriesPointLite[], daysBack: number): SeriesPointLite[] {
  const out: SeriesPointLite[] = [];
  for (let i = 1; i < pts.length; i += 1) {
    const cur = pts[i]!;
    const targetMs = Date.parse(cur.observedAt) - daysBack * MS_PER_DAY;
    let lo = 0;
    let hi = i - 1;
    let prev: SeriesPointLite | null = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (Date.parse(pts[mid]!.observedAt) <= targetMs) {
        prev = pts[mid]!;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (prev && Math.abs(prev.value) > 1e-9) {
      out.push({
        observedAt: cur.observedAt,
        value: Math.round((cur.value / prev.value - 1) * 100 * 1000) / 1000,
      });
    }
  }
  return out;
}

function causalCalendarDiff(pts: SeriesPointLite[], daysBack: number): SeriesPointLite[] {
  const out: SeriesPointLite[] = [];
  for (let i = 1; i < pts.length; i += 1) {
    const cur = pts[i]!;
    const targetMs = Date.parse(cur.observedAt) - daysBack * MS_PER_DAY;
    let lo = 0;
    let hi = i - 1;
    let prev: SeriesPointLite | null = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (Date.parse(pts[mid]!.observedAt) <= targetMs) {
        prev = pts[mid]!;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (prev) {
      out.push({
        observedAt: cur.observedAt,
        value: Math.round((cur.value - prev.value) * 1000) / 1000,
      });
    }
  }
  return out;
}

/**
 * Merge two aligned series chronologically without look-ahead:
 * uses primary wherever it covers, filling earlier periods (e.g. Shiller CPI/Rate before FRED) from historical fallback.
 */
function stitchHistoricalPrefix(
  historical: SeriesPointLite[],
  modern: SeriesPointLite[]
): SeriesPointLite[] {
  if (modern.length === 0) return historical;
  if (historical.length === 0) return modern;
  const firstModernDate = modern[0]!.observedAt;
  const prefix = historical.filter((p) => p.observedAt < firstModernDate);
  return [...prefix, ...modern];
}

export interface CoreCausalFeatureVectors {
  byId: Record<string, SeriesPointLite[]>;
  spxDaily: SeriesPointLite[];
}

/**
 * Precompute all 11 strictly causal (no-look-ahead) Core feature series.
 * Every point at index i depends exclusively on prices/macro observations <= observedAt[i].
 */
export function buildCausalCoreFeatures(
  pointsMap: Map<string, SeriesPointLite[]>
): CoreCausalFeatureVectors {
  const get = (id: string) => pointsMap.get(id) ?? [];

  const spxDaily = get("yahoo:^GSPC");
  const shillerPrice = get("shiller:SP_PRICE");
  const spxCombined = stitchHistoricalPrefix(shillerPrice, spxDaily);

  const shillerCape = get("shiller:CAPE");
  const capeNowcast = get("derived:CAPE_NOWCAST");
  // Monthly Shiller CAPE + strictly post-Shiller daily CAPE Nowcast points
  const lastShillerYm = shillerCape.at(-1)?.observedAt.slice(0, 7) ?? "";
  const postShillerCape = capeNowcast.filter((p) => p.observedAt.slice(0, 7) > lastShillerYm);
  // Keep 1 point per month for recent post-Shiller months so density stays monthly-consistent
  const monthlyPostCape: SeriesPointLite[] = [];
  let prevYm = "";
  for (const pt of postShillerCape) {
    const ym = pt.observedAt.slice(0, 7);
    if (ym !== prevYm) {
      monthlyPostCape.push(pt);
      prevYm = ym;
    } else {
      monthlyPostCape[monthlyPostCape.length - 1] = pt;
    }
  }

  const vixSeries = stitchHistoricalPrefix(
    get("fred:VIXCLS"),
    get("cboe:VIX").length > 0 ? get("cboe:VIX") : get("yahoo:^VIX")
  );
  // Actually prefer FRED VIXCLS as backbone back to 1990 and append newer dates from cboe:VIX/yahoo:^VIX
  const fredVix = get("fred:VIXCLS");
  const cboeVix = get("cboe:VIX").length > 0 ? get("cboe:VIX") : get("yahoo:^VIX");
  const lastFredVixDate = fredVix.at(-1)?.observedAt ?? "";
  const fullVix =
    fredVix.length > 0
      ? [...fredVix, ...cboeVix.filter((p) => p.observedAt > lastFredVixDate)]
      : vixSeries;

  const curve10y2y = stitchHistoricalPrefix(get("fred:T10Y3M"), get("fred:T10Y2Y"));
  const y10Series = stitchHistoricalPrefix(
    get("shiller:RATE"),
    get("fred:DGS10").length > 0 ? get("fred:DGS10") : get("yahoo:^TNX")
  );
  const cpiRaw = stitchHistoricalPrefix(get("shiller:CPI"), get("fred:CPIAUCSL"));

  return {
    spxDaily,
    byId: {
      cape: [...shillerCape, ...monthlyPostCape],
      baa10y: get("fred:BAA10Y"),
      curve_10y2y: curve10y2y,
      vix: fullVix,
      unrate: get("fred:UNRATE"),
      sahm: get("fred:SAHMREALTIME"),
      drawdown_ath: causalDrawdownAth(spxDaily.length > 0 ? spxDaily : spxCombined),
      vs_200d: causalVs200d(spxDaily.length > 0 ? spxDaily : spxCombined),
      ret_12m: causalCalendarPctChange(spxDaily.length > 0 ? spxDaily : spxCombined, 365),
      y10_6m_chg: causalCalendarDiff(y10Series, 182),
      cpi_yoy: causalCalendarPctChange(cpiRaw, 365),
    },
  };
}

/**
 * Evaluate the Core model strictly at `dateIso` using only historical observations <= `dateIso`
 * (expanding window — zero future information can ever enter percentiles or values).
 */
export function evaluateCoreAtDate(
  vectors: CoreCausalFeatureVectors,
  dateIso: string,
  cadenceByFeature: Record<string, "daily" | "monthly"> = {}
): CorePointEvaluation {
  const cutoff = `${dateIso.slice(0, 10)}T23:59:59.999Z`;
  const rawValues: Record<string, number | null> = {};
  const normalizedRisks: Record<string, number | null> = {};

  let weightSum = 0;
  let weightedRiskSum = 0;
  let activeFeatures = 0;

  for (const spec of CORE_INDICATOR_SPECS) {
    const arr = vectors.byId[spec.id] ?? [];
    const idx = lastIdxAtOrBefore(arr, cutoff);
    if (idx < 0) {
      rawValues[spec.id] = null;
      normalizedRisks[spec.id] = null;
      continue;
    }

    const sliceValues = new Array<number>(idx + 1);
    for (let i = 0; i <= idx; i += 1) {
      sliceValues[i] = arr[i]!.value;
    }
    const currentValue = sliceValues[idx]!;
    const cadence =
      cadenceByFeature[spec.id] ??
      (spec.id === "cape" || spec.id === "unrate" || spec.id === "sahm" || spec.id === "cpi_yoy"
        ? "monthly"
        : "daily");

    const norm = normalizeIndicatorValue({
      historyValues: sliceValues,
      currentValue,
      warning: spec.warning,
      danger: spec.danger,
      direction: spec.direction,
      cadence,
    });

    rawValues[spec.id] = Math.round(currentValue * 1000) / 1000;
    normalizedRisks[spec.id] = norm.rawRisk01;
    weightSum += spec.weight;
    weightedRiskSum += spec.weight * norm.rawRisk01;
    activeFeatures += 1;
  }

  const coreScore =
    weightSum > 0 && activeFeatures >= 4
      ? Math.max(0, Math.min(10, Math.round((weightedRiskSum / weightSum) * 10 * 1000) / 1000))
      : 0;

  return {
    date: dateIso.slice(0, 10),
    coreScore,
    activeFeatures,
    rawValues,
    normalizedRisks,
  };
}

/**
 * Convenience strict wrapper that truncates the input map before constructing Core features.
 * Useful for proving no look-ahead bias in tests and historical episode snapshots.
 */
export function evaluateCorePointInTimeStrict(
  pointsMap: Map<string, SeriesPointLite[]>,
  evalDateIso: string
): CorePointEvaluation {
  const truncated = new Map<string, SeriesPointLite[]>();
  for (const [key, pts] of pointsMap.entries()) {
    const filtered = filterAtOrBefore(pts, evalDateIso);
    if (filtered.length > 0) truncated.set(key, filtered);
  }
  const vectors = buildCausalCoreFeatures(truncated);
  return evaluateCoreAtDate(vectors, evalDateIso);
}

/**
 * Generate expanding Core score sequence over a regular trading-day grid from `startDate` onward.
 */
export function buildExpandingCoreHistory(
  pointsMap: Map<string, SeriesPointLite[]>,
  options?: { startDate?: string; stepTradingDays?: number }
): CorePointEvaluation[] {
  const startDate = options?.startDate ?? "1990-01-05";
  const step = options?.stepTradingDays ?? 5;
  const vectors = buildCausalCoreFeatures(pointsMap);
  const spx = vectors.spxDaily;
  if (spx.length === 0) return [];

  const gridDates: string[] = [];
  for (let i = 0; i < spx.length; i += 1) {
    const d = spx[i]!.observedAt.slice(0, 10);
    if (d < startDate) continue;
    if (gridDates.length === 0 || i % step === 0 || i === spx.length - 1) {
      gridDates.push(d);
    }
  }

  const uniqueDates = Array.from(new Set(gridDates)).sort((a, b) => a.localeCompare(b));
  return uniqueDates.map((d) => evaluateCoreAtDate(vectors, d));
}
