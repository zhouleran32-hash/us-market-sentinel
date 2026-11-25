import type { SeriesPointLite } from "@/lib/risk/core-model";

export function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

export function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function logit(probFraction: number): number {
  const p = clamp(probFraction, 0.001, 0.999);
  return Math.log(p / (1 - p));
}

export function invLogit(z: number): number {
  if (z > 20) return 0.9999;
  if (z < -20) return 0.0001;
  return 1 / (1 + Math.exp(-z));
}

/**
 * Applies a bounded log-odds tilt (+/- deltaLogit) to a probability expressed in [0, 100].
 */
export function applyLogitTiltPct(probPct: number, deltaLogit: number, maxTilt = 0.4): number {
  const boundedTilt = clamp(deltaLogit, -maxTilt, maxTilt);
  if (Math.abs(boundedTilt) < 1e-6) return probPct;
  return round1(invLogit(logit(probPct / 100) + boundedTilt) * 100);
}

/**
 * Allocates raw non-negative percentages via largest-remainder rounding at 0.1pp resolution
 * so the returned numbers are guaranteed to sum to exact 100.0 (or `targetSum`).
 */
export function allocatePercentagesToSum(rawValues: number[], targetSum = 100): number[] {
  const n = rawValues.length;
  if (n === 0) return [];
  const clean = rawValues.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const total = clean.reduce((acc, v) => acc + v, 0);
  if (total <= 0) {
    const even = Math.floor((targetSum * 10) / n) / 10;
    const res = new Array<number>(n).fill(even);
    let remTenths = Math.round(targetSum * 10) - res.reduce((a, b) => a + Math.round(b * 10), 0);
    for (let i = 0; i < n && remTenths > 0; i += 1) {
      res[i] = round1(res[i]! + 0.1);
      remTenths -= 1;
    }
    return res;
  }

  const targetTenths = Math.round(targetSum * 10);
  const scaledTenths = clean.map((v) => (v / total) * targetTenths);
  const floors = scaledTenths.map((v) => Math.floor(v));
  const remainders = scaledTenths.map((v, idx) => ({ idx, rem: v - floors[idx]! }));
  const sumFloors = floors.reduce((a, b) => a + b, 0);
  let leftover = targetTenths - sumFloors;

  remainders.sort((a, b) => b.rem - a.rem);
  for (let i = 0; i < remainders.length && leftover > 0; i += 1) {
    const targetIdx = remainders[i]!.idx;
    floors[targetIdx] = (floors[targetIdx] ?? 0) + 1;
    leftover -= 1;
  }

  return floors.map((tenths) => tenths / 10);
}

export function quantileSorted(sorted: number[], q: number, decimals = 2): number | null {
  if (sorted.length === 0) return null;
  const pos = clamp(q, 0, 1) * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(sorted.length - 1, Math.ceil(pos));
  const frac = pos - lo;
  const factor = Math.pow(10, decimals);
  return Math.round((sorted[lo]! * (1 - frac) + sorted[hi]! * frac) * factor) / factor;
}

export function weightedQuantile(
  samples: Array<{ value: number; weight: number }>,
  q: number,
  decimals = 2
): number | null {
  const valid = samples
    .filter((s) => Number.isFinite(s.value) && Number.isFinite(s.weight) && s.weight > 0)
    .sort((a, b) => a.value - b.value);
  const factor = Math.pow(10, decimals);
  const roundDec = (v: number) => Math.round(v * factor) / factor;
  if (valid.length === 0) return null;
  if (valid.length === 1) return roundDec(valid[0]!.value);

  const totalWeight = valid.reduce((acc, item) => acc + item.weight, 0);
  if (totalWeight <= 0) return null;

  const target = clamp(q, 0, 1) * totalWeight;
  let cum = 0;
  for (let i = 0; i < valid.length; i += 1) {
    const item = valid[i]!;
    const prevCum = cum;
    cum += item.weight;
    if (cum >= target) {
      if (i === 0) return roundDec(item.value);
      const prev = valid[i - 1]!;
      const span = Math.max(1e-9, item.weight);
      const frac = clamp((target - prevCum) / span, 0, 1);
      return roundDec(prev.value * (1 - frac) + item.value * frac);
    }
  }

  return roundDec(valid[valid.length - 1]!.value);
}

export function getSortedSeries(
  pointsMap: Map<string, SeriesPointLite[]>,
  seriesId: string,
  asOfDate?: string
): SeriesPointLite[] {
  const raw = pointsMap.get(seriesId) ?? [];
  if (!asOfDate) return raw;
  return raw.filter((pt) => pt.observedAt.slice(0, 10) <= asOfDate);
}

export function getLatestPoint(
  pointsMap: Map<string, SeriesPointLite[]>,
  seriesId: string,
  asOfDate?: string
): SeriesPointLite | null {
  const pts = getSortedSeries(pointsMap, seriesId, asOfDate);
  return pts.length > 0 ? pts[pts.length - 1]! : null;
}

export function getLatestValue(
  pointsMap: Map<string, SeriesPointLite[]>,
  seriesId: string,
  asOfDate?: string
): number | null {
  return getLatestPoint(pointsMap, seriesId, asOfDate)?.value ?? null;
}

export function getTrailingChange(
  pointsMap: Map<string, SeriesPointLite[]>,
  seriesId: string,
  lookbackDays: number,
  mode: "diff" | "pct" | "yoy",
  asOfDate?: string
): number | null {
  const pts = getSortedSeries(pointsMap, seriesId, asOfDate);
  if (pts.length < 2) return null;
  const latest = pts[pts.length - 1]!;
  const targetMs = Date.parse(latest.observedAt) - lookbackDays * 86_400_000;

  let prior: SeriesPointLite | null = null;
  for (let i = pts.length - 2; i >= 0; i -= 1) {
    if (Date.parse(pts[i]!.observedAt) <= targetMs) {
      prior = pts[i]!;
      break;
    }
  }
  if (!prior) return null;

  if (mode === "diff") {
    return round2(latest.value - prior.value);
  }
  if (prior.value === 0) return null;
  return round2(((latest.value - prior.value) / Math.abs(prior.value)) * 100);
}

export function getSma(
  pointsMap: Map<string, SeriesPointLite[]>,
  seriesId: string,
  bars: number,
  asOfDate?: string
): number | null {
  const pts = getSortedSeries(pointsMap, seriesId, asOfDate);
  if (pts.length < Math.min(20, bars)) return null;
  const slice = pts.slice(-bars);
  const sum = slice.reduce((acc, pt) => acc + pt.value, 0);
  return round2(sum / slice.length);
}

export function get52WeekHighLow(
  pointsMap: Map<string, SeriesPointLite[]>,
  seriesId: string,
  days = 365,
  asOfDate?: string
): { high: number | null; low: number | null } {
  const pts = getSortedSeries(pointsMap, seriesId, asOfDate);
  if (pts.length === 0) return { high: null, low: null };
  const latestMs = Date.parse(pts[pts.length - 1]!.observedAt);
  const cutoff = latestMs - days * 86_400_000;
  let high = -Infinity;
  let low = Infinity;
  for (let i = pts.length - 1; i >= 0; i -= 1) {
    if (Date.parse(pts[i]!.observedAt) < cutoff) break;
    if (pts[i]!.value > high) high = pts[i]!.value;
    if (pts[i]!.value < low) low = pts[i]!.value;
  }
  return {
    high: Number.isFinite(high) ? round2(high) : null,
    low: Number.isFinite(low) ? round2(low) : null,
  };
}

export function getAllTimeHigh(
  pointsMap: Map<string, SeriesPointLite[]>,
  seriesId: string,
  asOfDate?: string
): number | null {
  const pts = getSortedSeries(pointsMap, seriesId, asOfDate);
  if (pts.length === 0) return null;
  let ath = -Infinity;
  for (const pt of pts) {
    if (pt.value > ath) ath = pt.value;
  }
  return Number.isFinite(ath) ? round2(ath) : null;
}

/**
 * Estimates QQQ downside beta relative to S&P 500 (^GSPC or SPY fallback)
 * over the trailing 3 years on days when the S&P 500 declined.
 * Falls back cleanly to 1.30 if fewer than 60 down-day return pairs are available.
 */
export function estimateQqqDownsideBeta(
  pointsMap: Map<string, SeriesPointLite[]>,
  asOfDate?: string
): { beta: number; sampleDays: number; usedFallback: boolean } {
  const spx = getSortedSeries(pointsMap, "yahoo:^GSPC", asOfDate);
  const qqq = getSortedSeries(pointsMap, "yahoo:QQQ", asOfDate);
  const market = spx.length >= 90 ? spx : getSortedSeries(pointsMap, "yahoo:SPY", asOfDate);

  if (market.length < 90 || qqq.length < 90) {
    return { beta: 1.3, sampleDays: 0, usedFallback: true };
  }

  const cutoffMs = Date.parse(market[market.length - 1]!.observedAt) - 3 * 365 * 86_400_000;
  const spxByDay = new Map<string, number>();
  for (const pt of market) {
    if (Date.parse(pt.observedAt) >= cutoffMs) {
      spxByDay.set(pt.observedAt.slice(0, 10), pt.value);
    }
  }

  const aligned: Array<{ date: string; spx: number; qqq: number }> = [];
  for (const pt of qqq) {
    if (Date.parse(pt.observedAt) < cutoffMs) continue;
    const d = pt.observedAt.slice(0, 10);
    const mVal = spxByDay.get(d);
    if (mVal !== undefined && mVal > 0 && pt.value > 0) {
      aligned.push({ date: d, spx: mVal, qqq: pt.value });
    }
  }

  const downPairs: Array<{ rm: number; rq: number }> = [];
  for (let i = 1; i < aligned.length; i += 1) {
    const prev = aligned[i - 1]!;
    const curr = aligned[i]!;
    const rm = curr.spx / prev.spx - 1;
    const rq = curr.qqq / prev.qqq - 1;
    if (rm < 0 && Number.isFinite(rm) && Number.isFinite(rq)) {
      downPairs.push({ rm, rq });
    }
  }

  if (downPairs.length < 60) {
    return { beta: 1.3, sampleDays: downPairs.length, usedFallback: true };
  }

  const meanM = downPairs.reduce((a, b) => a + b.rm, 0) / downPairs.length;
  const meanQ = downPairs.reduce((a, b) => a + b.rq, 0) / downPairs.length;

  let cov = 0;
  let varM = 0;
  for (const p of downPairs) {
    const dm = p.rm - meanM;
    const dq = p.rq - meanQ;
    cov += dm * dq;
    varM += dm * dm;
  }

  if (varM <= 1e-10) {
    return { beta: 1.3, sampleDays: downPairs.length, usedFallback: true };
  }

  const rawBeta = cov / varM;
  return {
    beta: round2(clamp(rawBeta, 0.9, 2.2)),
    sampleDays: downPairs.length,
    usedFallback: false,
  };
}
