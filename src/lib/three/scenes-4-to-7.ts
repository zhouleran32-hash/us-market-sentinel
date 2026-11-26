import type { AnalogReport } from "@/lib/risk/analogs";
import type { Phase4ScenariosBundle } from "@/lib/scenarios/types";
import { jacobiEigenSymmetric, type LiteSeriesPoint } from "@/lib/three/jacobi";
import { buildOptionSurfaceScene } from "@/lib/three/option-surface";
import type {
  CouplingFrame,
  PhaseSpacePoint,
  Scene4PathCloudData,
  Scene5CouplingBarsData,
  Scene6PhaseSpaceData,
  SurfaceCellPoint,
} from "@/lib/three/types";

export { buildOptionSurfaceScene };

const SPDR_SECTORS: Array<{ seriesId: string; ticker: string; label: string }> = [
  { seriesId: "yahoo:XLK", ticker: "XLK", label: "Technology" },
  { seriesId: "yahoo:XLF", ticker: "XLF", label: "Financials" },
  { seriesId: "yahoo:XLE", ticker: "XLE", label: "Energy" },
  { seriesId: "yahoo:XLV", ticker: "XLV", label: "Health Care" },
  { seriesId: "yahoo:XLY", ticker: "XLY", label: "Consumer Disc." },
  { seriesId: "yahoo:XLP", ticker: "XLP", label: "Consumer Staples" },
  { seriesId: "yahoo:XLI", ticker: "XLI", label: "Industrials" },
  { seriesId: "yahoo:XLB", ticker: "XLB", label: "Materials" },
  { seriesId: "yahoo:XLU", ticker: "XLU", label: "Utilities" },
  { seriesId: "yahoo:XLRE", ticker: "XLRE", label: "Real Estate" },
  { seriesId: "yahoo:XLC", ticker: "XLC", label: "Communications" },
];

/**
 * Scene 4: Forward Path Probability Cloud (MODEL).
 * Computes return probability density p(t, r) across future horizons and Scenario A..E regions.
 */
export function buildPathCloudScene(params: {
  pointsMap: Map<string, LiteSeriesPoint[]>;
  scenarios: Phase4ScenariosBundle;
  analogs: AnalogReport;
  pathSource?: "montecarlo" | "analogs";
}): Scene4PathCloudData {
  const { pointsMap, scenarios, analogs, pathSource = "montecarlo" } = params;
  const spx = pointsMap.get("yahoo:^GSPC") ?? pointsMap.get("yahoo:SPY") ?? [];
  const currentSpx = spx[spx.length - 1]?.value ?? 6000;
  const asOfDate = scenarios.asOfDate;

  const days = [5, 10, 20, 40, 60, 90, 125, 160, 190, 220, 252];
  const ny = 29;
  const minRet = -42;
  const maxRet = 36;
  const returnBinsPct = Array.from(
    { length: ny },
    (_, j) => Math.round((minRet + ((maxRet - minRet) * j) / (ny - 1)) * 10) / 10
  );

  // Build return samples (in %) per horizon step cleanly
  const spxByDate = new Map<string, number>();
  spx.forEach((p, idx) => spxByDate.set(p.observedAt.slice(0, 10), idx));

  const cells: SurfaceCellPoint[] = [];
  const quantilePaths: Array<{ day: number; p10: number; p50: number; p90: number }> = [];
  let maxDensity = 1;

  for (let ix = 0; ix < days.length; ix += 1) {
    const td = days[ix]!;
    let samples: Array<{ retPct: number; weight: number }> = [];

    if (pathSource === "analogs") {
      for (const a of analogs.allAnalogs) {
        const idx0 = spxByDate.get(a.date);
        if (idx0 === undefined || idx0 + td >= spx.length) continue;
        const p0 = spx[idx0]!.value;
        const pt = spx[idx0 + td]!.value;
        if (p0 <= 0) continue;
        samples.push({
          retPct: ((pt - p0) / p0) * 100,
          weight: Math.max(0.05, a.similarityPct / 100),
        });
      }
    }

    // In Monte Carlo mode (or if analog sample sparse), derive exact cross-sectional distribution from Phase 4 Fan steps
    const fanSource =
      pathSource === "montecarlo" ? scenarios.fanAndMc.monteCarloFan : scenarios.fanAndMc.analogFan;
    const closestStep =
      fanSource.reduce((prev, cur) =>
        Math.abs(cur.stepTd - td) < Math.abs(prev.stepTd - td) ? cur : prev
      ) ?? fanSource[0];

    if (samples.length < 8 && closestStep && currentSpx > 0) {
      const r5 = ((closestStep.spxP5 - currentSpx) / currentSpx) * 100;
      const r25 = ((closestStep.spxP25 - currentSpx) / currentSpx) * 100;
      const r50 = ((closestStep.spxP50 - currentSpx) / currentSpx) * 100;
      const r75 = ((closestStep.spxP75 - currentSpx) / currentSpx) * 100;
      const r95 = ((closestStep.spxP95 - currentSpx) / currentSpx) * 100;
      // Asymmetric split-normal mixture honoring left fat tail from Fan quantiles
      const leftSigma = Math.max(1.5, (r50 - r5) / 1.645);
      const rightSigma = Math.max(1.5, (r95 - r50) / 1.645);
      samples = [];
      for (let z = -3; z <= 3; z += 0.15) {
        const retPct = z < 0 ? r50 + z * leftSigma : r50 + z * rightSigma;
        const w = Math.exp(-0.5 * z * z);
        samples.push({ retPct, weight: w });
      }
      quantilePaths.push({
        day: td,
        p10: Math.round((r5 + r25) * 0.5 * 10) / 10,
        p50: Math.round(r50 * 10) / 10,
        p90: Math.round((r75 + r95) * 0.5 * 10) / 10,
      });
    } else {
      const sorted = [...samples].sort((a, b) => a.retPct - b.retPct);
      const totalW = sorted.reduce((s, x) => s + x.weight, 0);
      const getWQuant = (q: number) => {
        let acc = 0;
        for (const item of sorted) {
          acc += item.weight / Math.max(1e-9, totalW);
          if (acc >= q) return item.retPct;
        }
        return sorted[sorted.length - 1]?.retPct ?? 0;
      };
      quantilePaths.push({
        day: td,
        p10: Math.round(getWQuant(0.1) * 10) / 10,
        p50: Math.round(getWQuant(0.5) * 10) / 10,
        p90: Math.round(getWQuant(0.9) * 10) / 10,
      });
    }

    const bw = Math.max(2.2, 1.8 * Math.sqrt(td / 21));
    const totalW = samples.reduce((s, x) => s + x.weight, 0);

    for (let iy = 0; iy < ny; iy += 1) {
      const yRet = returnBinsPct[iy]!;
      let kde = 0;
      for (const s of samples) {
        const u = (yRet - s.retPct) / bw;
        if (Math.abs(u) <= 4.5) {
          kde += s.weight * Math.exp(-0.5 * u * u);
        }
      }
      const densityScaled = Math.round((kde / Math.max(1e-9, totalW * bw)) * 100 * 100) / 100;
      if (densityScaled > maxDensity) maxDensity = densityScaled;
      cells.push({
        ix,
        iy,
        x: td,
        y: yRet,
        z: densityScaled,
        obsCount: samples.length,
        masked: false,
      });
    }
  }

  const mid60 = quantilePaths.find((q) => q.day === 60) ?? quantilePaths[0];
  return {
    id: "path-cloud",
    order: 4,
    title: "Forward Path Probability Cloud",
    whatYouSee: `Kernel probability density evolving across 5 to 252 trading days ahead (${pathSource === "montecarlo" ? "two-regime Monte Carlo" : "historical analog"} distribution) showing −10%, −20%, and −30% touch planes and Scenario A–E zones.`,
    sourceTag: "MODEL",
    asOfDate,
    screenReaderSummary: mid60
      ? `At 60 trading days ahead (${pathSource} view), median projected S&P 500 path is ${mid60.p50 >= 0 ? "+" : ""}${mid60.p50}% with 10th to 90th percentile span ${mid60.p10}% to +${mid60.p90}%.`
      : "Forward path density cloud ready.",
    axes: {
      x: { label: "Trading Days Ahead", unit: "days", min: 5, max: 252 },
      y: { label: "S&P 500 Return", unit: "%", min: minRet, max: maxRet },
      z: {
        label: "Probability Density Index",
        unit: "density",
        min: 0,
        max: Math.ceil(maxDensity),
      },
    },
    colorLegend: {
      lowLabel: "Scenario E / −30%+",
      midLabel: "Scenario B/C (0% to −15%)",
      highLabel: "Scenario A (+10%+)",
      palette: "diverging",
    },
    notes: [
      "Fokker-Planck view: forward return probability density p(t, r) spreads via ∂p/∂t = −∂(μ·p)/∂r + ½·∂²(σ²·p)/∂r² and skews left during elevated risk regimes.",
    ],
    pathSource,
    days,
    returnBinsPct,
    nx: days.length,
    ny,
    cells,
    touchPlanesPct: [-10, -20, -30],
    quantilePaths,
    scenarioBands: [
      { label: "A · Bull / Calm", color: "#10b981", minRet: 4, maxRet: 40 },
      { label: "B · Pullback", color: "#38bdf8", minRet: -10, maxRet: 4 },
      { label: "C · Correction", color: "#f59e0b", minRet: -20, maxRet: -10 },
      { label: "D/E · Crash / Severe", color: "#ef4444", minRet: -45, maxRet: -20 },
    ],
  };
}

/**
 * Scene 5: 11x11 SPDR Sector Market Coupling Bars (MARKET).
 * Animated over 60-day rolling windows across up to 3 years of observed ETF returns.
 */
export function buildCouplingBarsScene(
  pointsMap: Map<string, LiteSeriesPoint[]>
): Scene5CouplingBarsData {
  const present = SPDR_SECTORS.filter((s) => (pointsMap.get(s.seriesId) ?? []).length >= 70);
  const refPts = present[0] ? (pointsMap.get(present[0].seriesId) ?? []) : [];
  const asOfDate = refPts[refPts.length - 1]?.observedAt.slice(0, 10) ?? "N/A";

  if (present.length < 4 || refPts.length < 70) {
    return {
      id: "market-coupling",
      order: 5,
      title: "Market Coupling Correlation Bars",
      whatYouSee:
        "Animated 60-day rolling correlation matrix across US equity sector ETFs showing synchronization spikes alongside Marchenko-Pastur eigenvalues.",
      sourceTag: "MARKET",
      asOfDate,
      screenReaderSummary:
        "Insufficient sector ETF history (< 70 daily points) for rolling correlation bars.",
      axes: {
        x: { label: "Sector Row", unit: "ticker", min: 0, max: 1 },
        y: { label: "Sector Column", unit: "ticker", min: 0, max: 1 },
        z: { label: "Pairwise Correlation", unit: "ratio", min: -1, max: 1 },
      },
      colorLegend: {
        lowLabel: "−1.0 (Negative)",
        midLabel: "0.0 (Uncorrelated)",
        highLabel: "+1.0 (Coupled)",
        palette: "diverging",
      },
      sectors: present.map((s) => ({ ticker: s.ticker, label: s.label })),
      frames: [],
      eigenSpectrum: [],
    };
  }

  // Intersect dates on primary sector ETF over last ~3 years (756 days max)
  const rawDates = refPts
    .slice(-Math.min(refPts.length, 760))
    .map((p) => p.observedAt.slice(0, 10));
  const seriesBySector = present.map((sec) => {
    const map = new Map<string, number>();
    for (const pt of pointsMap.get(sec.seriesId) ?? []) {
      map.set(pt.observedAt.slice(0, 10), pt.value);
    }
    return map;
  });

  // Build aligned daily log-return rows
  const alignedDates: string[] = [];
  const retRows: number[][] = [];
  for (let i = 1; i < rawDates.length; i += 1) {
    const dPrev = rawDates[i - 1]!;
    const dCur = rawDates[i]!;
    const rVec: number[] = [];
    let valid = true;
    for (let s = 0; s < present.length; s += 1) {
      const p0 = seriesBySector[s]!.get(dPrev);
      const p1 = seriesBySector[s]!.get(dCur);
      if (!p0 || !p1 || p0 <= 0 || p1 <= 0) {
        valid = false;
        break;
      }
      rVec.push(Math.log(p1 / p0));
    }
    if (valid) {
      alignedDates.push(dCur);
      retRows.push(rVec);
    }
  }

  const windowLen = Math.min(60, Math.max(25, Math.floor(retRows.length * 0.4)));
  const frames: CouplingFrame[] = [];
  const step = Math.max(10, Math.floor((retRows.length - windowLen) / 24));
  const indices: number[] = [];
  for (let i = windowLen - 1; i < retRows.length; i += step) {
    indices.push(i);
  }
  if (retRows.length > 0 && indices[indices.length - 1] !== retRows.length - 1) {
    indices.push(retRows.length - 1);
  }

  const nSec = present.length;
  const kTop = Math.max(1, Math.round(nSec / 5));
  let latestSpectrum: Array<{ rank: number; eigenvalue: number; mpUpper: number }> = [];

  for (const endIdx of indices) {
    const sub = retRows.slice(endIdx - windowLen + 1, endIdx + 1);
    const means = Array.from(
      { length: nSec },
      (_, c) => sub.reduce((s, r) => s + r[c]!, 0) / sub.length
    );
    const stds = Array.from({ length: nSec }, (_, c) => {
      const v =
        sub.reduce((s, r) => s + Math.pow(r[c]! - means[c]!, 2), 0) / Math.max(1, sub.length - 1);
      return Math.sqrt(Math.max(1e-12, v));
    });
    const corr = Array.from({ length: nSec }, (_, i) =>
      Array.from({ length: nSec }, (_, j) => {
        if (i === j) return 1;
        let cov = 0;
        for (const r of sub) {
          cov += (r[i]! - means[i]!) * (r[j]! - means[j]!);
        }
        cov /= Math.max(1, sub.length - 1);
        return Math.round(Math.max(-1, Math.min(1, cov / (stds[i]! * stds[j]!))) * 1000) / 1000;
      })
    );

    const { eigenvalues } = jacobiEigenSymmetric(corr);
    const totalEig = Math.max(
      1e-9,
      eigenvalues.reduce((s, x) => s + x, 0)
    );
    const arPct =
      Math.round((eigenvalues.slice(0, kTop).reduce((s, x) => s + x, 0) / totalEig) * 1000) / 10;
    const mpUpper = Math.round(Math.pow(1 + Math.sqrt(nSec / sub.length), 2) * 100) / 100;

    frames.push({
      asOfDate: alignedDates[endIdx]!,
      absorptionRatioPct: arPct,
      mpUpperBound: mpUpper,
      matrix: corr,
    });

    if (endIdx === indices[indices.length - 1]) {
      latestSpectrum = eigenvalues.map((val, rIdx) => ({
        rank: rIdx + 1,
        eigenvalue: Math.round(val * 100) / 100,
        mpUpper,
      }));
    }
  }

  const lastFrame = frames[frames.length - 1];
  return {
    id: "market-coupling",
    order: 5,
    title: "Market Coupling Correlation Bars",
    whatYouSee: `Observed ${nSec}×${nSec} sector ETF return correlations over rolling ${windowLen}-day windows across ${frames.length} time steps alongside the Absorption Ratio.`,
    sourceTag: "MARKET",
    asOfDate: lastFrame?.asOfDate ?? asOfDate,
    screenReaderSummary: lastFrame
      ? `Latest ${windowLen}-day sector Absorption Ratio stands at ${lastFrame.absorptionRatioPct.toFixed(1)}% across ${nSec} sectors (Marchenko-Pastur cutoff ${lastFrame.mpUpperBound.toFixed(2)}).`
      : "Sector coupling landscape ready.",
    axes: {
      x: {
        label: "Sector ETF",
        unit: "ticker",
        min: 0,
        max: Math.max(1, nSec - 1),
        ticks: present.map((p, i) => ({ pos: i, label: p.ticker })),
      },
      y: {
        label: "Sector ETF",
        unit: "ticker",
        min: 0,
        max: Math.max(1, nSec - 1),
        ticks: present.map((p, i) => ({ pos: i, label: p.ticker })),
      },
      z: { label: "Pearson Correlation", unit: "ratio", min: -1, max: 1 },
    },
    colorLegend: {
      lowLabel: "−0.2",
      midLabel: "+0.4",
      highLabel: "+1.0",
      palette: "diverging",
    },
    sectors: present.map((s) => ({ ticker: s.ticker, label: s.label })),
    frames,
    eigenSpectrum: latestSpectrum,
  };
}

/**
 * Scene 6: S&P 500 Market Phase Space since 1990 (MARKET).
 * Coordinates: x = 20d realized volatility (%), y = 20d return (%), z = ATH drawdown (%).
 */
export function buildPhaseSpaceScene(params: {
  pointsMap: Map<string, LiteSeriesPoint[]>;
  analogs: AnalogReport;
  crashEpisodes: Array<{ label: string; peakDate: string; troughDate: string }>;
}): Scene6PhaseSpaceData {
  const { pointsMap, analogs, crashEpisodes } = params;
  const spx = pointsMap.get("yahoo:^GSPC") ?? pointsMap.get("yahoo:SPY") ?? [];
  const latestDate = spx[spx.length - 1]?.observedAt.slice(0, 10) ?? "N/A";

  const startIdx = Math.max(
    25,
    spx.findIndex((p) => p.observedAt.slice(0, 10) >= "1990-01-02")
  );
  const points: PhaseSpacePoint[] = [];

  // Track running causal all-time high cleanly from index 0
  let ath = 0;
  for (let i = 0; i < startIdx && i < spx.length; i += 1) {
    if (spx[i]!.value > ath) ath = spx[i]!.value;
  }

  let maxVol = 40;
  let minRet = -25;
  let maxRet = 20;
  let minDd = -50;

  const allTrajectoryByDate = new Map<string, PhaseSpacePoint>();

  for (let i = startIdx; i < spx.length; i += 1) {
    const px = spx[i]!.value;
    if (px > ath) ath = px;
    const dt = spx[i]!.observedAt.slice(0, 10);
    const ddPct = ath > 0 ? ((px - ath) / ath) * 100 : 0;
    const prev20 = spx[Math.max(0, i - 20)]!.value;
    const ret20Pct = prev20 > 0 ? ((px - prev20) / prev20) * 100 : 0;

    // 20-day daily realized volatility annualized
    let sumSq = 0;
    let sumR = 0;
    let cnt = 0;
    for (let k = Math.max(1, i - 19); k <= i; k += 1) {
      const r = Math.log(Math.max(1e-6, spx[k]!.value) / Math.max(1e-6, spx[k - 1]!.value));
      sumR += r;
      sumSq += r * r;
      cnt += 1;
    }
    const meanR = sumR / Math.max(1, cnt);
    const varDaily = Math.max(
      0,
      sumSq / Math.max(1, cnt - 1) - (cnt > 1 ? (cnt * meanR * meanR) / (cnt - 1) : 0)
    );
    const rvolAnnPct = Math.sqrt(varDaily * 252) * 100;

    const ep = crashEpisodes.find((e) => dt >= e.peakDate && dt <= e.troughDate);
    const pt: PhaseSpacePoint = {
      date: dt,
      year: Number(dt.slice(0, 4)),
      realizedVol20dPct: Math.round(rvolAnnPct * 10) / 10,
      return20dPct: Math.round(ret20Pct * 10) / 10,
      drawdownPct: Math.round(ddPct * 10) / 10,
      isCrashEpisode: Boolean(ep),
      episodeLabel: ep?.label,
    };
    allTrajectoryByDate.set(dt, pt);

    // Keep weekly spacing across older years plus EVERY 2-day tail on last 60 days for crisp tail curve
    const isTail = i >= spx.length - 60;
    if (isTail ? i % 2 === 0 || i === spx.length - 1 : i % 5 === 0) {
      points.push(pt);
      maxVol = Math.max(maxVol, pt.realizedVol20dPct);
      minRet = Math.min(minRet, pt.return20dPct);
      maxRet = Math.max(maxRet, pt.return20dPct);
      minDd = Math.min(minDd, pt.drawdownPct);
    }
  }

  // Ghost trails centered on the top 2 historical analog dates (+/- 30 days)
  const analogGhostTrails: Array<{ label: string; points: PhaseSpacePoint[] }> = [];
  for (const a of analogs.allAnalogs.slice(0, 2)) {
    const centerIdx = spx.findIndex((p) => p.observedAt.slice(0, 10) >= a.date);
    if (centerIdx < 20) continue;
    const ghostPts: PhaseSpacePoint[] = [];
    for (
      let j = Math.max(0, centerIdx - 30);
      j <= Math.min(spx.length - 1, centerIdx + 30);
      j += 3
    ) {
      const pFound = allTrajectoryByDate.get(spx[j]!.observedAt.slice(0, 10));
      if (pFound) ghostPts.push(pFound);
    }
    if (ghostPts.length >= 4) {
      analogGhostTrails.push({
        label: `Analog ${a.date} (${a.similarityPct.toFixed(0)}% match)`,
        points: ghostPts,
      });
    }
  }

  const lastPt = points[points.length - 1];
  return {
    id: "phase-space",
    order: 6,
    title: "Market State Phase Space (1990–Present)",
    whatYouSee:
      "Observed S&P 500 market trajectory across 20-day volatility, 20-day momentum, and drawdown from peak, highlighting crash episodes and historical analog ghost trails.",
    sourceTag: "MARKET",
    asOfDate: latestDate,
    screenReaderSummary: lastPt
      ? `Today sits at ${lastPt.realizedVol20dPct}% realized volatility, ${lastPt.return20dPct >= 0 ? "+" : ""}${lastPt.return20dPct}% 20-day return, and ${lastPt.drawdownPct}% from peak.`
      : "Phase space ready.",
    axes: {
      x: {
        label: "20-Day Realized Volatility",
        unit: "%",
        min: 0,
        max: Math.ceil(maxVol / 10) * 10,
      },
      y: {
        label: "20-Day Return",
        unit: "%",
        min: Math.floor(minRet / 5) * 5,
        max: Math.ceil(maxRet / 5) * 5,
      },
      z: { label: "Drawdown from ATH", unit: "%", min: Math.floor(minDd / 10) * 10, max: 0 },
    },
    colorLegend: {
      lowLabel: "1990s",
      midLabel: "2010s",
      highLabel: "2020s + Today",
      palette: "year",
    },
    notes: [
      `Plotted across ${points.length} observed weekly & recent 60-day states since 1990. Red highlights mark >= 15% drawdown regimes.`,
    ],
    points,
    analogGhostTrails,
  };
}
