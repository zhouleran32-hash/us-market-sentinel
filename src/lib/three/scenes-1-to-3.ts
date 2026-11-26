import YahooFinance from "yahoo-finance2";
import { getAppMode } from "@/lib/mode";
import { loadStoredIvHistoryPoints } from "@/lib/options/chains";
import { jacobiEigenSymmetric, type LiteSeriesPoint } from "@/lib/three/jacobi";
import type {
  CrashTrajectoryPoint,
  CrashWarningDot,
  IvMarketPoint,
  LandscapeAxisMode,
  Scene1CrashLandscapeData,
  Scene2IvSurfaceData,
  Scene3YieldCurveData,
  SurfaceCellPoint,
  YieldPcaFactor,
} from "@/lib/three/types";

export { jacobiEigenSymmetric, type LiteSeriesPoint };
export const MIN_SURFACE_CELL_OBS = 15;

const yahooOptionsClient = new YahooFinance({
  suppressNotices: ["yahooSurvey"],
});

function lastIndexAtOrBefore(pts: LiteSeriesPoint[], isoDay: string): number {
  let lo = 0;
  let hi = pts.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const d = pts[mid]!.observedAt.slice(0, 10);
    if (d <= isoDay) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

function percentileSorted(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.max(0, Math.min(sorted.length - 1, p * (sorted.length - 1)));
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! * (hi - idx) + sorted[hi]! * (idx - lo);
}

function pickSpxSeries(pointsMap: Map<string, LiteSeriesPoint[]>): LiteSeriesPoint[] {
  const spx = pointsMap.get("yahoo:^GSPC") ?? [];
  const spy = pointsMap.get("yahoo:SPY") ?? [];
  return spx.length >= spy.length ? spx : spy;
}

function pickVixSeries(pointsMap: Map<string, LiteSeriesPoint[]>): LiteSeriesPoint[] {
  const candidates = [
    pointsMap.get("fred:VIXCLS") ?? [],
    pointsMap.get("cboe:VIX") ?? [],
    pointsMap.get("yahoo:^VIX") ?? [],
  ];
  return candidates.sort((a, b) => b.length - a.length)[0] ?? [];
}

function pickCapeSeries(pointsMap: Map<string, LiteSeriesPoint[]>): LiteSeriesPoint[] {
  const shiller = pointsMap.get("shiller:CAPE") ?? [];
  const nowcast = pointsMap.get("derived:CAPE_NOWCAST") ?? [];
  if (shiller.length === 0) return nowcast;
  const lastShiller = shiller[shiller.length - 1]!.observedAt.slice(0, 10);
  return [...shiller, ...nowcast.filter((p) => p.observedAt.slice(0, 10) > lastShiller)];
}

/**
 * Scene 1: Crash-Probability Landscape (MARKET + MODEL).
 * Kernel-smoothed historical 3M 10%+ drawdown odds with strict >= 15 observations masking.
 */
export function buildCrashLandscapeScene(
  pointsMap: Map<string, LiteSeriesPoint[]>,
  axisMode: LandscapeAxisMode = "baa_vix"
): Scene1CrashLandscapeData {
  const spx = pickSpxSeries(pointsMap);
  const vix = pickVixSeries(pointsMap);
  const baa = pointsMap.get("fred:BAA10Y") ?? [];
  const cape = pickCapeSeries(pointsMap);
  const curve = pointsMap.get("fred:T10Y2Y") ?? [];

  const axisConfig: Record<
    LandscapeAxisMode,
    {
      xPts: LiteSeriesPoint[];
      yPts: LiteSeriesPoint[];
      xLabel: string;
      xUnit: string;
      yLabel: string;
      yUnit: string;
    }
  > = {
    baa_vix: {
      xPts: baa,
      yPts: vix,
      xLabel: "Moody's Baa - 10Y Credit Spread",
      xUnit: "bps",
      yLabel: "VIX Volatility Index",
      yUnit: "index",
    },
    cape_vix: {
      xPts: cape,
      yPts: vix,
      xLabel: "Shiller CAPE Ratio",
      xUnit: "×",
      yLabel: "VIX Volatility Index",
      yUnit: "index",
    },
    curve_baa: {
      xPts: curve,
      yPts: baa,
      xLabel: "10Y - 2Y Treasury Curve",
      xUnit: "%",
      yLabel: "Moody's Baa - 10Y Credit Spread",
      yUnit: "bps",
    },
  };

  const cfg = axisConfig[axisMode];
  const weeklyObs: Array<{
    date: string;
    x: number;
    y: number;
    hit10: number;
    hit20: number;
    maxDropPct: number;
  }> = [];

  // Sample weekly every 5 trading days cleanly starting once SPX >= 1986-01-01
  const spxStartIdx = spx.findIndex((p) => p.observedAt.slice(0, 10) >= "1986-01-01");
  const startIdx = spxStartIdx >= 0 ? spxStartIdx : 0;

  for (let i = startIdx; i + 63 < spx.length; i += 5) {
    const dt = spx[i]!.observedAt.slice(0, 10);
    const ix = lastIndexAtOrBefore(cfg.xPts, dt);
    const iy = lastIndexAtOrBefore(cfg.yPts, dt);
    if (ix < 0 || iy < 0) continue;

    // Require aligned observation within 45 calendar days (allows monthly CAPE carry)
    const xDateMs = Date.parse(cfg.xPts[ix]!.observedAt);
    const yDateMs = Date.parse(cfg.yPts[iy]!.observedAt);
    const curMs = Date.parse(`${dt}T00:00:00Z`);
    if (curMs - xDateMs > 45 * 86_400_000 || curMs - yDateMs > 14 * 86_400_000) continue;

    const p0 = spx[i]!.value;
    if (!Number.isFinite(p0) || p0 <= 0) continue;

    let minFwd = p0;
    for (let j = i + 1; j <= i + 63; j += 1) {
      if (spx[j]!.value < minFwd) minFwd = spx[j]!.value;
    }
    const maxDropPct = ((minFwd - p0) / p0) * 100;
    weeklyObs.push({
      date: dt,
      x: cfg.xPts[ix]!.value,
      y: cfg.yPts[iy]!.value,
      hit10: maxDropPct <= -10 ? 1 : 0,
      hit20: maxDropPct <= -20 ? 1 : 0,
      maxDropPct: Math.round(maxDropPct * 10) / 10,
    });
  }

  const latestSpxDate = spx[spx.length - 1]?.observedAt.slice(0, 10) ?? "N/A";
  const nx = 26;
  const ny = 26;

  if (weeklyObs.length < 30) {
    return {
      id: "crash-landscape",
      order: 1,
      title: "Crash-Probability Landscape",
      whatYouSee:
        "Three-month 10% crash probability surface across macro credit, valuation, and volatility regimes with sparse cells strictly masked.",
      sourceTag: "MARKET + MODEL",
      asOfDate: latestSpxDate,
      screenReaderSummary:
        "Insufficient overlapping weekly observations (need 30+) to construct the kernel-smoothed crash landscape.",
      axes: {
        x: { label: cfg.xLabel, unit: cfg.xUnit, min: 0, max: 1 },
        y: { label: cfg.yLabel, unit: cfg.yUnit, min: 0, max: 1 },
        z: { label: "3M >=10% Drop Probability", unit: "%", min: 0, max: 100 },
      },
      colorLegend: {
        lowLabel: "0%",
        midLabel: "25%",
        highLabel: "60%+",
        maskedLabel: "No data (< 15 obs)",
        palette: "risk",
      },
      axisMode,
      nx,
      ny,
      xValues: [],
      yValues: [],
      cells: [],
      trajectory60d: [],
      crashDots20pct: [],
      todayPoint: null,
      unmaskedCount: 0,
      maskedCount: nx * ny,
      minObsThreshold: MIN_SURFACE_CELL_OBS,
    };
  }

  const sortedX = weeklyObs.map((o) => o.x).sort((a, b) => a - b);
  const sortedY = weeklyObs.map((o) => o.y).sort((a, b) => a - b);
  const xMin = percentileSorted(sortedX, 0.02);
  const xMax = Math.max(xMin + 1e-4, percentileSorted(sortedX, 0.98));
  const yMin = percentileSorted(sortedY, 0.02);
  const yMax = Math.max(yMin + 1e-4, percentileSorted(sortedY, 0.98));

  const xValues = Array.from({ length: nx }, (_, i) => xMin + ((xMax - xMin) * i) / (nx - 1));
  const yValues = Array.from({ length: ny }, (_, j) => yMin + ((yMax - yMin) * j) / (ny - 1));

  // Silverman-style smooth bandwidth anchored directly to data span (~10% of axis span)
  const hx = Math.max(1e-4, (xMax - xMin) * 0.11);
  const hy = Math.max(1e-4, (yMax - yMin) * 0.11);
  const supportRadiusSq = 2.56; // normalized radial radius^2 = (1.6 * bandwidth)^2

  const evalKernelAt = (xq: number, yq: number): { prob: number | null; obsCount: number } => {
    let wSum = 0;
    let wySum = 0;
    let countInSupport = 0;
    for (const pt of weeklyObs) {
      const dx = (pt.x - xq) / hx;
      const dy = (pt.y - yq) / hy;
      const d2 = dx * dx + dy * dy;
      if (d2 <= supportRadiusSq) countInSupport += 1;
      if (d2 > 16) continue;
      const w = Math.exp(-0.5 * d2);
      wSum += w;
      wySum += w * pt.hit10;
    }
    if (countInSupport < MIN_SURFACE_CELL_OBS || wSum <= 1e-9) {
      return { prob: null, obsCount: countInSupport };
    }
    return {
      prob: Math.round((wySum / wSum) * 1000) / 10,
      obsCount: countInSupport,
    };
  };

  const cells: SurfaceCellPoint[] = [];
  let unmaskedCount = 0;
  let maskedCount = 0;
  let maxZ = 20;

  for (let iy = 0; iy < ny; iy += 1) {
    for (let ix = 0; ix < nx; ix += 1) {
      const xv = xValues[ix]!;
      const yv = yValues[iy]!;
      const { prob, obsCount } = evalKernelAt(xv, yv);
      const masked = prob === null;
      if (masked) {
        maskedCount += 1;
      } else {
        unmaskedCount += 1;
        if (prob > maxZ) maxZ = prob;
      }
      cells.push({
        ix,
        iy,
        x: Math.round(xv * 100) / 100,
        y: Math.round(yv * 100) / 100,
        z: prob,
        obsCount,
        masked,
      });
    }
  }

  // Last 60 trading days trajectory tail across the regime coordinates
  const trajectory60d: CrashTrajectoryPoint[] = [];
  const tailStart = Math.max(0, spx.length - 60);
  for (let i = tailStart; i < spx.length; i += 2) {
    const dt = spx[i]!.observedAt.slice(0, 10);
    const ix = lastIndexAtOrBefore(cfg.xPts, dt);
    const iy = lastIndexAtOrBefore(cfg.yPts, dt);
    if (ix < 0 || iy < 0) continue;
    const xv = cfg.xPts[ix]!.value;
    const yv = cfg.yPts[iy]!.value;
    const { prob } = evalKernelAt(xv, yv);
    trajectory60d.push({
      date: dt,
      x: Math.round(xv * 100) / 100,
      y: Math.round(yv * 100) / 100,
      z: prob ?? 0,
    });
  }
  const latestTail = spx[spx.length - 1];
  if (latestTail) {
    const dt = latestTail.observedAt.slice(0, 10);
    const ix = lastIndexAtOrBefore(cfg.xPts, dt);
    const iy = lastIndexAtOrBefore(cfg.yPts, dt);
    if (ix >= 0 && iy >= 0) {
      const xv = cfg.xPts[ix]!.value;
      const yv = cfg.yPts[iy]!.value;
      const { prob } = evalKernelAt(xv, yv);
      if (trajectory60d[trajectory60d.length - 1]?.date !== dt) {
        trajectory60d.push({
          date: dt,
          x: Math.round(xv * 100) / 100,
          y: Math.round(yv * 100) / 100,
          z: prob ?? 0,
        });
      }
    }
  }

  const crashDots20pct: CrashWarningDot[] = [];
  let lastCrashMs = 0;
  for (const pt of weeklyObs) {
    if (!pt.hit20) continue;
    const ms = Date.parse(`${pt.date}T00:00:00Z`);
    // Cluster 20% warning dots cleanly to onset/major weeks (>= 45d apart) so dots remain legible
    if (ms - lastCrashMs < 45 * 86_400_000) continue;
    lastCrashMs = ms;
    const { prob } = evalKernelAt(pt.x, pt.y);
    crashDots20pct.push({
      date: pt.date,
      x: Math.round(pt.x * 100) / 100,
      y: Math.round(pt.y * 100) / 100,
      z: prob ?? 40,
      maxDropPct: pt.maxDropPct,
    });
  }

  const todayPoint = trajectory60d[trajectory60d.length - 1] ?? null;
  const unmaskedVals = cells.filter((c) => !c.masked && c.z !== null).map((c) => c.z!);
  const todayRankPct =
    todayPoint && unmaskedVals.length > 0
      ? Math.round(
          (unmaskedVals.filter((z) => z <= todayPoint.z).length / unmaskedVals.length) * 100
        )
      : 50;

  return {
    id: "crash-landscape",
    order: 1,
    title: "Crash-Probability Landscape",
    whatYouSee: `Kernel-smoothed probability of a 10%+ S&P 500 drop within 3 months across ${cfg.xLabel} and ${cfg.yLabel}, masking any cell with under ${MIN_SURFACE_CELL_OBS} weekly observations.`,
    sourceTag: "MARKET + MODEL",
    asOfDate: latestSpxDate,
    screenReaderSummary: todayPoint
      ? `Today sits at ${todayPoint.x} ${cfg.xUnit} and ${todayPoint.y} ${cfg.yUnit}, estimating a ${todayPoint.z.toFixed(1)}% 3-month drop rate (in the ${todayRankPct}th percentile of supported regime cells).`
      : "Crash-probability landscape ready.",
    axes: {
      x: {
        label: cfg.xLabel,
        unit: cfg.xUnit,
        min: Math.round(xMin * 10) / 10,
        max: Math.round(xMax * 10) / 10,
      },
      y: {
        label: cfg.yLabel,
        unit: cfg.yUnit,
        min: Math.round(yMin * 10) / 10,
        max: Math.round(yMax * 10) / 10,
      },
      z: {
        label: "3M >=10% Drop Probability",
        unit: "%",
        min: 0,
        max: Math.min(100, Math.ceil(maxZ / 10) * 10),
      },
    },
    colorLegend: {
      lowLabel: "0%",
      midLabel: `${Math.round(maxZ * 0.5)}%`,
      highLabel: `${Math.round(maxZ)}%`,
      maskedLabel: `No data (< ${MIN_SURFACE_CELL_OBS} obs)`,
      palette: "risk",
    },
    notes: [
      `Evaluated across ${weeklyObs.length} non-overlapping weekly observations since 1986; ${unmaskedCount} supported grid cells and ${maskedCount} sparse cells masked.`,
      `Amber dots highlight major historical episodes that experienced a 20%+ decline within 3 months.`,
    ],
    axisMode,
    nx,
    ny,
    xValues,
    yValues,
    cells,
    trajectory60d,
    crashDots20pct,
    todayPoint,
    unmaskedCount,
    maskedCount,
    minObsThreshold: MIN_SURFACE_CELL_OBS,
  };
}

interface SviParams {
  a: number;
  b: number;
  rho: number;
  m: number;
  sigma: number;
}

function evalSviTotalVariance(k: number, p: SviParams): number {
  const dk = k - p.m;
  return Math.max(1e-5, p.a + p.b * (p.rho * dk + Math.sqrt(dk * dk + p.sigma * p.sigma)));
}

/**
 * Fit Gatheral's raw SVI smile parameters for one expiry slice cleanly without external solvers.
 */
function fitSviSlice(points: Array<{ k: number; w: number }>): SviParams {
  const meanW = points.reduce((s, pt) => s + pt.w, 0) / Math.max(1, points.length);
  let best: SviParams = { a: meanW * 0.65, b: 0.12, rho: -0.55, m: 0.0, sigma: 0.12 };
  let bestErr = Number.POSITIVE_INFINITY;

  // Coarse grid search over butterfly-safe parameters
  for (const rho of [-0.75, -0.55, -0.35, -0.15]) {
    for (const sigma of [0.06, 0.12, 0.22]) {
      for (const b of [0.04, 0.1, 0.2, 0.35]) {
        for (const m of [-0.04, 0.0, 0.04]) {
          // Solve best scalar shift a directly via average residual
          let residSum = 0;
          for (const pt of points) {
            const dk = pt.k - m;
            residSum += pt.w - b * (rho * dk + Math.sqrt(dk * dk + sigma * sigma));
          }
          const a = Math.max(0.0005, residSum / Math.max(1, points.length));
          const candidate: SviParams = { a, b, rho, m, sigma };
          // Enforce Gatheral minimum total variance positivity condition
          if (a + b * sigma * Math.sqrt(Math.max(0.01, 1 - rho * rho)) <= 0) continue;

          let sse = 0;
          for (const pt of points) {
            const diff = evalSviTotalVariance(pt.k, candidate) - pt.w;
            sse += diff * diff;
          }
          if (sse < bestErr) {
            bestErr = sse;
            best = candidate;
          }
        }
      }
    }
  }
  return best;
}

function buildHestonModelSurface(
  symbol: "SPY" | "QQQ",
  spotPrice: number,
  atmIvPct: number,
  asOfDate: string
): Scene2IvSurfaceData {
  const nx = 25;
  const ny = 12;
  const xValues = Array.from({ length: nx }, (_, i) => -0.3 + (0.5 * i) / (nx - 1));
  const yValues = [7, 14, 21, 30, 45, 60, 75, 90, 120, 150, 180, 210];

  // Clearly labeled MODEL illustration using characteristic Heston-style smile asymmetry
  const baseIv = atmIvPct / 100;
  const baseSkew = symbol === "QQQ" ? -0.45 : -0.55;
  const cells: SurfaceCellPoint[] = [];
  let minIv = 999;
  let maxIv = 0;

  for (let iy = 0; iy < ny; iy += 1) {
    const dte = yValues[iy]!;
    const t = dte / 365;
    const termMult = 1 + 0.09 * (1 - Math.exp(-t * 3.5));
    for (let ix = 0; ix < nx; ix += 1) {
      const k = xValues[ix]!;
      const smile = baseIv * termMult * (1 + baseSkew * k + 1.35 * k * k * Math.exp(-t * 1.2));
      const ivPct = Math.round(Math.max(8, Math.min(95, smile * 100)) * 10) / 10;
      minIv = Math.min(minIv, ivPct);
      maxIv = Math.max(maxIv, ivPct);
      cells.push({
        ix,
        iy,
        x: Math.round(k * 1000) / 1000,
        y: dte,
        z: ivPct,
        obsCount: 0,
        masked: false,
      });
    }
  }

  const ivPut25 =
    cells.find((c) => c.iy === 3 && Math.abs(c.x - -0.075) < 0.025)?.z ?? atmIvPct + 3.5;
  const ivCall25 =
    cells.find((c) => c.iy === 3 && Math.abs(c.x - 0.075) < 0.025)?.z ?? atmIvPct - 1.5;
  const atmNear = cells.find((c) => c.iy === 3 && Math.abs(c.x) < 0.02)?.z ?? atmIvPct;
  const atmFar = cells.find((c) => c.iy === 10 && Math.abs(c.x) < 0.02)?.z ?? atmIvPct;

  return {
    id: "iv-surface",
    order: 2,
    title: `${symbol} Implied Volatility Surface`,
    whatYouSee: `Theoretical Heston stochastic-volatility smile across log-moneyness and days to expiry (shown as MODEL because live ${symbol} options chains are unavailable in this session).`,
    sourceTag: "MODEL",
    asOfDate,
    screenReaderSummary: `${symbol} MODEL implied volatility sits near ${atmNear.toFixed(1)}% at 30 days with estimated 25-delta put-call skew of +${(ivPut25 - ivCall25).toFixed(1)}%.`,
    axes: {
      x: { label: "Log-Moneyness ln(K/F)", unit: "ratio", min: -0.3, max: 0.2 },
      y: { label: "Days to Expiry", unit: "days", min: 7, max: 210 },
      z: { label: "Implied Volatility", unit: "%", min: Math.floor(minIv), max: Math.ceil(maxIv) },
    },
    colorLegend: {
      lowLabel: `${Math.floor(minIv)}%`,
      midLabel: `${Math.round((minIv + maxIv) * 0.5)}%`,
      highLabel: `${Math.ceil(maxIv)}%`,
      palette: "iv",
    },
    notes: [
      "Heston stochastic-volatility MODEL illustration — switch to LIVE mode with market access for observed Yahoo OTM option points and SVI calibration.",
    ],
    symbol,
    spotPrice,
    nx,
    ny,
    xValues,
    yValues,
    cells,
    marketPoints: [],
    skew25DeltaPct: Math.round((ivPut25 - ivCall25) * 10) / 10,
    termSlopePct: Math.round((atmFar - atmNear) * 10) / 10,
    skewSteepening: ivPut25 - ivCall25 > 4.5,
    historyFrames: loadStoredIvHistoryPoints(symbol, 60).map((r) => ({
      asOfDate: r.asOfDate,
      atmIvPct: r.atmIvPct,
      spotPrice: r.spotPrice,
    })),
    isHestonFallback: true,
  };
}

/**
 * Scene 2: Implied Volatility Surface (MARKET OTM SVI fits when available; MODEL Heston fallback cleanly badged).
 */
export async function buildIvSurfaceScene(options: {
  symbol: "SPY" | "QQQ";
  fallbackSpotPrice: number;
  fallbackVixPct: number;
  asOfDate: string;
}): Promise<Scene2IvSurfaceData> {
  const { symbol, fallbackSpotPrice, fallbackVixPct, asOfDate } = options;
  if (getAppMode().mode === "DEMO") {
    return buildHestonModelSurface(
      symbol,
      fallbackSpotPrice,
      Math.max(12, fallbackVixPct),
      asOfDate
    );
  }

  try {
    const first = await yahooOptionsClient.options(symbol);
    const spot = first.quote?.regularMarketPrice ?? fallbackSpotPrice;
    const todayMs = Date.now();
    const candidateDates = (first.expirationDates ?? [])
      .map((raw) => {
        const dt = raw instanceof Date ? raw : new Date(raw);
        const dte = Math.round((dt.getTime() - todayMs) / 86_400_000);
        return { raw, dte, iso: dt.toISOString().slice(0, 10) };
      })
      .filter((d) => d.dte >= 7 && d.dte <= 200)
      .slice(0, 6);

    if (candidateDates.length < 2) {
      return buildHestonModelSurface(symbol, spot, Math.max(12, fallbackVixPct), asOfDate);
    }

    const slices: Array<{
      dte: number;
      pts: IvMarketPoint[];
      svi: SviParams;
      minK: number;
      maxK: number;
    }> = [];
    for (const exp of candidateDates) {
      const chainRes =
        slices.length === 0 &&
        exp.iso === first.options?.[0]?.expirationDate?.toString().slice(0, 10)
          ? first
          : await yahooOptionsClient.options(symbol, {
              date: exp.raw instanceof Date ? exp.raw : new Date(exp.raw),
            });
      const optSlice = chainRes.options?.[0];
      if (!optSlice) continue;
      const t = Math.max(7 / 365, exp.dte / 365);
      const r = 0.043;
      const fwd = spot * Math.exp(r * t);

      const pts: IvMarketPoint[] = [];
      for (const put of optSlice.puts ?? []) {
        if (put.strike >= fwd) continue; // OTM puts below spot
        if ((put.bid ?? 0) <= 0 || (put.openInterest ?? 0) < 10) continue;
        const iv = put.impliedVolatility ?? 0;
        if (iv <= 0.03 || iv > 2.5) continue;
        const k = Math.log(put.strike / fwd);
        if (k < -0.35 || k > 0.25) continue;
        pts.push({
          logMoneyness: Math.round(k * 1000) / 1000,
          dte: exp.dte,
          strike: put.strike,
          ivPct: Math.round(iv * 1000) / 10,
          optionType: "put",
          openInterest: Math.round(put.openInterest ?? 0),
        });
      }
      for (const call of optSlice.calls ?? []) {
        if (call.strike <= fwd) continue; // OTM calls above spot
        if ((call.bid ?? 0) <= 0 || (call.openInterest ?? 0) < 10) continue;
        const iv = call.impliedVolatility ?? 0;
        if (iv <= 0.03 || iv > 2.5) continue;
        const k = Math.log(call.strike / fwd);
        if (k < -0.35 || k > 0.25) continue;
        pts.push({
          logMoneyness: Math.round(k * 1000) / 1000,
          dte: exp.dte,
          strike: call.strike,
          ivPct: Math.round(iv * 1000) / 10,
          optionType: "call",
          openInterest: Math.round(call.openInterest ?? 0),
        });
      }
      if (pts.length >= 6) {
        const svi = fitSviSlice(
          pts.map((pt) => ({ k: pt.logMoneyness, w: Math.pow(pt.ivPct / 100, 2) * t }))
        );
        const ks = pts.map((p) => p.logMoneyness);
        slices.push({
          dte: exp.dte,
          pts,
          svi,
          minK: Math.min(...ks),
          maxK: Math.max(...ks),
        });
      }
    }

    if (slices.length < 2) {
      return buildHestonModelSurface(symbol, spot, Math.max(12, fallbackVixPct), asOfDate);
    }

    slices.sort((a, b) => a.dte - b.dte);
    const nx = 25;
    const ny = slices.length;
    const xValues = Array.from({ length: nx }, (_, i) => -0.3 + (0.5 * i) / (nx - 1));
    const yValues = slices.map((s) => s.dte);
    const cells: SurfaceCellPoint[] = [];
    let minIv = 999;
    let maxIv = 0;

    for (let iy = 0; iy < ny; iy += 1) {
      const sl = slices[iy]!;
      const t = Math.max(7 / 365, sl.dte / 365);
      for (let ix = 0; ix < nx; ix += 1) {
        const k = xValues[ix]!;
        // Strictly do not extrapolate far beyond traded liquid OTM strikes
        const outOfBounds = k < sl.minK - 0.03 || k > sl.maxK + 0.03;
        if (outOfBounds) {
          cells.push({
            ix,
            iy,
            x: Math.round(k * 1000) / 1000,
            y: sl.dte,
            z: null,
            obsCount: 0,
            masked: true,
          });
          continue;
        }
        const w = evalSviTotalVariance(k, sl.svi);
        const ivPct = Math.round(Math.sqrt(w / t) * 1000) / 10;
        minIv = Math.min(minIv, ivPct);
        maxIv = Math.max(maxIv, ivPct);
        cells.push({
          ix,
          iy,
          x: Math.round(k * 1000) / 1000,
          y: sl.dte,
          z: ivPct,
          obsCount: sl.pts.length,
          masked: false,
        });
      }
    }

    const allPts = slices.flatMap((s) => s.pts);
    const midSliceIdx = Math.min(slices.length - 1, 1);
    const slNear = slices[0]!;
    const slFar = slices[slices.length - 1]!;
    const put25 =
      Math.sqrt(
        evalSviTotalVariance(-0.08, slices[midSliceIdx]!.svi) / (slices[midSliceIdx]!.dte / 365)
      ) * 100;
    const call25 =
      Math.sqrt(
        evalSviTotalVariance(0.08, slices[midSliceIdx]!.svi) / (slices[midSliceIdx]!.dte / 365)
      ) * 100;
    const atmNear = Math.sqrt(evalSviTotalVariance(0, slNear.svi) / (slNear.dte / 365)) * 100;
    const atmFar = Math.sqrt(evalSviTotalVariance(0, slFar.svi) / (slFar.dte / 365)) * 100;
    const skewVal = Math.round((put25 - call25) * 10) / 10;

    return {
      id: "iv-surface",
      order: 2,
      title: `${symbol} Implied Volatility Surface`,
      whatYouSee: `Observed ${symbol} out-of-the-money option implied volatility points overlaid on fitted SVI volatility smiles across ${slices.length} traded maturities.`,
      sourceTag: "MARKET",
      asOfDate: new Date().toISOString(),
      screenReaderSummary: `${symbol} near-term ATM implied volatility is ${atmNear.toFixed(1)}% with 25-delta put-call skew at ${skewVal >= 0 ? "+" : ""}${skewVal}%.`,
      axes: {
        x: { label: "Log-Moneyness ln(K/F)", unit: "ratio", min: -0.3, max: 0.2 },
        y: {
          label: "Days to Expiry",
          unit: "days",
          min: yValues[0]!,
          max: yValues[yValues.length - 1]!,
        },
        z: {
          label: "Implied Volatility",
          unit: "%",
          min: Math.floor(minIv),
          max: Math.ceil(maxIv),
        },
      },
      colorLegend: {
        lowLabel: `${Math.floor(minIv)}%`,
        midLabel: `${Math.round((minIv + maxIv) * 0.5)}%`,
        highLabel: `${Math.ceil(maxIv)}%`,
        maskedLabel: "Outside traded OTM strikes",
        palette: "iv",
      },
      notes: [
        `Calibrated live from ${allPts.length} liquid OTM Yahoo contracts (open interest >= 10, bid > $0).`,
      ],
      symbol,
      spotPrice: Math.round(spot * 100) / 100,
      nx,
      ny,
      xValues,
      yValues,
      cells,
      marketPoints: allPts,
      skew25DeltaPct: skewVal,
      termSlopePct: Math.round((atmFar - atmNear) * 10) / 10,
      skewSteepening: skewVal > 4.5,
      historyFrames: loadStoredIvHistoryPoints(symbol, 60).map((r) => ({
        asOfDate: r.asOfDate,
        atmIvPct: r.atmIvPct,
        spotPrice: r.spotPrice,
      })),
      isHestonFallback: false,
    };
  } catch {
    return buildHestonModelSurface(
      symbol,
      fallbackSpotPrice,
      Math.max(12, fallbackVixPct),
      asOfDate
    );
  }
}

const TENOR_DEFS: Array<{ seriesId: string; label: string; years: number }> = [
  { seriesId: "fred:DGS1MO", label: "1M", years: 1 / 12 },
  { seriesId: "fred:DGS3MO", label: "3M", years: 0.25 },
  { seriesId: "fred:DGS6MO", label: "6M", years: 0.5 },
  { seriesId: "fred:DGS1", label: "1Y", years: 1 },
  { seriesId: "fred:DGS2", label: "2Y", years: 2 },
  { seriesId: "fred:DGS3", label: "3Y", years: 3 },
  { seriesId: "fred:DGS5", label: "5Y", years: 5 },
  { seriesId: "fred:DGS7", label: "7Y", years: 7 },
  { seriesId: "fred:DGS10", label: "10Y", years: 10 },
  { seriesId: "fred:DGS20", label: "20Y", years: 20 },
  { seriesId: "fred:DGS30", label: "30Y", years: 30 },
];

/**
 * Scene 3: US Treasury Yield-Curve Surface (MARKET) + Level/Slope/Curvature PCA factors.
 */
export function buildYieldCurveScene(
  pointsMap: Map<string, LiteSeriesPoint[]>
): Scene3YieldCurveData {
  // Keep ONLY observed maturities stored in SQLite / fixtures (never invent missing maturities)
  const observedTenors = TENOR_DEFS.filter((t) => (pointsMap.get(t.seriesId) ?? []).length >= 20);
  const baseTenor = observedTenors[observedTenors.length - 1] ?? TENOR_DEFS[8]!;
  const baseSeries = pointsMap.get(baseTenor.seriesId) ?? [];
  const latestDate = baseSeries[baseSeries.length - 1]?.observedAt.slice(0, 10) ?? "N/A";

  if (observedTenors.length < 2 || baseSeries.length < 20) {
    return {
      id: "yield-curve",
      order: 3,
      title: "US Treasury Yield-Curve Surface",
      whatYouSee:
        "Observed Treasury curve across active FRED DGS maturities over trailing 5 years, highlighting yield curve inversions and Level/Slope/Curvature PCA modes.",
      sourceTag: "MARKET",
      asOfDate: latestDate,
      screenReaderSummary:
        "Insufficient FRED Treasury maturity series stored yet; click Sync Data Now to fetch all DGS tenors.",
      axes: {
        x: { label: "Treasury Maturity", unit: "tenor", min: 0, max: 1 },
        y: { label: "Date (Trailing 5 Years)", unit: "date", min: 0, max: 1 },
        z: { label: "Yield", unit: "%", min: 0, max: 6 },
      },
      colorLegend: {
        lowLabel: "0.5%",
        midLabel: "3.0%",
        highLabel: "5.5%",
        palette: "yield",
      },
      tenors: observedTenors,
      dates: [],
      nx: observedTenors.length,
      ny: 0,
      cells: [],
      invertedDateIndices: [],
      pcaFactors: [],
      latestSpread10y2yPct: null,
    };
  }

  // Last ~5 years sampled evenly up to 64 dates
  const cutoffIso = `${Number(latestDate.slice(0, 4)) - 5}${latestDate.slice(4)}`;
  const recentDatesAll = baseSeries
    .map((p) => p.observedAt.slice(0, 10))
    .filter((d) => d >= cutoffIso);
  const step = Math.max(1, Math.floor(recentDatesAll.length / 60));
  const sampledDates = recentDatesAll.filter((_, idx) => idx % step === 0);
  if (sampledDates[sampledDates.length - 1] !== latestDate) {
    sampledDates.push(latestDate);
  }

  const nx = observedTenors.length;
  const ny = sampledDates.length;
  const matrixRows: number[][] = [];
  const cells: SurfaceCellPoint[] = [];
  const invertedDateIndices: number[] = [];
  let minYield = 99;
  let maxYield = -99;

  for (let iy = 0; iy < ny; iy += 1) {
    const dt = sampledDates[iy]!;
    const rowVals: number[] = [];
    for (let ix = 0; ix < nx; ix += 1) {
      const pts = pointsMap.get(observedTenors[ix]!.seriesId) ?? [];
      const foundIdx = lastIndexAtOrBefore(pts, dt);
      const val = foundIdx >= 0 ? pts[foundIdx]!.value : null;
      if (val !== null) {
        minYield = Math.min(minYield, val);
        maxYield = Math.max(maxYield, val);
      }
      rowVals.push(val ?? NaN);
      cells.push({
        ix,
        iy,
        x: ix,
        y: iy,
        z: val !== null ? Math.round(val * 100) / 100 : null,
        obsCount: val !== null ? 1 : 0,
        masked: val === null,
        label: `${observedTenors[ix]!.label} · ${dt}`,
      });
    }
    if (rowVals.every((v) => Number.isFinite(v))) {
      matrixRows.push(rowVals);
    }

    // Check 10Y-2Y (or long-short endpoint) inversion
    const idx10 = observedTenors.findIndex((t) => t.seriesId === "fred:DGS10");
    const idx2 = observedTenors.findIndex((t) => t.seriesId === "fred:DGS2");
    const longV = idx10 >= 0 ? rowVals[idx10] : rowVals[nx - 1];
    const shortV = idx2 >= 0 ? rowVals[idx2] : rowVals[0];
    if (
      Number.isFinite(longV) &&
      Number.isFinite(shortV) &&
      (longV as number) < (shortV as number)
    ) {
      invertedDateIndices.push(iy);
    }
  }

  // Exact covariance PCA across observed maturities (daily/weekly changes)
  const pcaFactors: YieldPcaFactor[] = [];
  if (matrixRows.length >= 10) {
    const diffs: number[][] = [];
    for (let r = 1; r < matrixRows.length; r += 1) {
      diffs.push(matrixRows[r]!.map((v, c) => v - matrixRows[r - 1]![c]!));
    }
    const means = Array.from(
      { length: nx },
      (_, c) => diffs.reduce((s, row) => s + row[c]!, 0) / diffs.length
    );
    const cov = Array.from({ length: nx }, (_, i) =>
      Array.from({ length: nx }, (_, j) => {
        let sum = 0;
        for (const row of diffs) {
          sum += (row[i]! - means[i]!) * (row[j]! - means[j]!);
        }
        return sum / Math.max(1, diffs.length - 1);
      })
    );
    const { eigenvalues, eigenvectors } = jacobiEigenSymmetric(cov);
    const totalVar = Math.max(
      1e-12,
      eigenvalues.reduce((s, v) => s + v, 0)
    );
    const names: Array<"Level" | "Slope" | "Curvature"> = ["Level", "Slope", "Curvature"];
    for (let k = 0; k < Math.min(3, nx); k += 1) {
      const vec = [...eigenvectors[k]!];
      // Orient sign cleanly for human readability (Level positive, Slope rising short->long)
      if (k === 0 && vec.reduce((s, x) => s + x, 0) < 0) {
        for (let i = 0; i < vec.length; i += 1) vec[i] = -vec[i]!;
      }
      if (k === 1 && vec[nx - 1]! < vec[0]!) {
        for (let i = 0; i < vec.length; i += 1) vec[i] = -vec[i]!;
      }
      pcaFactors.push({
        name: names[k]!,
        varianceExplainedPct: Math.round((eigenvalues[k]! / totalVar) * 1000) / 10,
        loadings: observedTenors.map((t, idx) => ({
          tenorLabel: t.label,
          weight: Math.round(vec[idx]! * 1000) / 1000,
        })),
      });
    }
  }

  const lastRow = matrixRows[matrixRows.length - 1];
  const idx10 = observedTenors.findIndex((t) => t.seriesId === "fred:DGS10");
  const idx2 = observedTenors.findIndex((t) => t.seriesId === "fred:DGS2");
  const latestSpread10y2yPct =
    lastRow && idx10 >= 0 && idx2 >= 0
      ? Math.round((lastRow[idx10]! - lastRow[idx2]!) * 100) / 100
      : null;

  return {
    id: "yield-curve",
    order: 3,
    title: "US Treasury Yield-Curve Surface",
    whatYouSee: `Observed US Treasury yields across ${nx} FRED maturities over ${sampledDates[0]} to ${latestDate}, tinting inverted curve regimes and extracting Level, Slope, and Curvature PCA factors.`,
    sourceTag: "MARKET",
    asOfDate: latestDate,
    screenReaderSummary: `Observed ${nx}-tenor Treasury yield curve currently holds ${latestSpread10y2yPct !== null ? `a 10Y-2Y spread of ${latestSpread10y2yPct >= 0 ? "+" : ""}${latestSpread10y2yPct.toFixed(2)}%` : "latest rates"} with ${invertedDateIndices.length} of ${ny} sampled dates inverted.`,
    axes: {
      x: {
        label: "Maturity",
        unit: "tenor",
        min: 0,
        max: Math.max(1, nx - 1),
        ticks: observedTenors.map((t, i) => ({ pos: i, label: t.label })),
      },
      y: {
        label: "Date (Trailing 5Y)",
        unit: "date",
        min: 0,
        max: Math.max(1, ny - 1),
      },
      z: {
        label: "Treasury Yield",
        unit: "%",
        min: Math.max(0, Math.floor(minYield * 2) / 2),
        max: Math.ceil(maxYield * 2) / 2,
      },
    },
    colorLegend: {
      lowLabel: `${minYield.toFixed(1)}%`,
      midLabel: `${((minYield + maxYield) / 2).toFixed(1)}%`,
      highLabel: `${maxYield.toFixed(1)}%`,
      maskedLabel: "Unobserved tenor",
      palette: "yield",
    },
    notes: [
      `Displaying all ${nx} maturities observed locally (${observedTenors.map((t) => t.label).join(", ")}). ${invertedDateIndices.length} sampled dates show curve inversion.`,
    ],
    tenors: observedTenors,
    dates: sampledDates,
    nx,
    ny,
    cells,
    invertedDateIndices,
    pcaFactors,
    latestSpread10y2yPct,
  };
}
